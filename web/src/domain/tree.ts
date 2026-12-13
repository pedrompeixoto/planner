// The todo list as a tree (spec/data-model.md "Task"). Pure functions over task arrays.

import { compareKeys, keyBetween, type Task } from '@planner/shared'

export interface Row {
  task: Task
  depth: number
  /** live children count (archived ones included) */
  childCount: number
  doneCount: number
  folded: boolean
}

export interface Tree {
  /** visible rows, depth-first */
  rows: Row[]
  /** live children by parent id ('' = root), sorted */
  children: Map<string, Task[]>
  byId: Map<string, Task>
  /** effective parent ('' for roots, including orphans and cycle members) */
  parentOf: Map<string, string>
}

const bySortKey = (a: Task, b: Task) => compareKeys(a.sortKey, b.sortKey) || compareKeys(a.id, b.id)

export function buildTree(
  tasks: Iterable<Task>,
  opts: { folded: ReadonlySet<string>; isVisible: (t: Task) => boolean },
): Tree {
  const byId = new Map<string, Task>()
  for (const t of tasks) if (!t.deleted) byId.set(t.id, t)
  const children = new Map<string, Task[]>()
  const parentOf = new Map<string, string>()
  const add = (p: string, t: Task) => {
    let l = children.get(p)
    if (!l) children.set(p, (l = []))
    l.push(t)
    parentOf.set(t.id, p)
  }
  for (const t of byId.values()) add(t.parentId && byId.has(t.parentId) ? t.parentId : '', t)

  // tasks in a parent cycle (concurrent moves on two devices) are never reached from
  // the root: re-home them at the root
  const reached = new Set<string>()
  const stack = [...(children.get('') ?? [])]
  while (stack.length) {
    const t = stack.pop()!
    reached.add(t.id)
    for (const c of children.get(t.id) ?? []) stack.push(c)
  }
  if (reached.size < byId.size) {
    for (const t of byId.values()) {
      if (reached.has(t.id)) continue
      const p = parentOf.get(t.id)!
      children.set(p, children.get(p)!.filter((x) => x !== t))
      add('', t)
      const s = [t]
      while (s.length) {
        const x = s.pop()!
        reached.add(x.id)
        for (const c of children.get(x.id) ?? []) if (!reached.has(c.id)) s.push(c)
      }
    }
  }
  for (const l of children.values()) l.sort(bySortKey)

  const rows: Row[] = []
  const walk = (p: string, depth: number) => {
    for (const t of children.get(p) ?? []) {
      if (!opts.isVisible(t)) continue
      const kids = children.get(t.id) ?? []
      let done = 0
      for (const k of kids) if (k.done) done++
      const folded = kids.length > 0 && opts.folded.has(t.id)
      rows.push({ task: t, depth, childCount: kids.length, doneCount: done, folded })
      if (!folded) walk(t.id, depth + 1)
    }
  }
  walk('', 0)
  return { rows, children, byId, parentOf }
}

export const siblingsOf = (tree: Tree, id: string) => tree.children.get(tree.parentOf.get(id) ?? '') ?? []

/** Ids of a task and all its descendants. */
export function subtree(tree: Tree, id: string): string[] {
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    const x = stack.pop()!
    out.push(x)
    for (const c of tree.children.get(x) ?? []) stack.push(c.id)
  }
  return out
}

export function isAncestor(tree: Tree, ancestor: string, id: string): boolean {
  for (let p = tree.parentOf.get(id); p; p = tree.parentOf.get(p)) if (p === ancestor) return true
  return false
}

const lastKey = (l: Task[]) => (l.length ? l[l.length - 1]!.sortKey : null)

/** sortKey for placing a task at `index` among `parent`'s children (ignoring `moving`). */
export function keyAt(tree: Tree, parent: string, index: number, moving?: string): string {
  const sib = (tree.children.get(parent) ?? []).filter((t) => t.id !== moving)
  const i = Math.max(0, Math.min(index, sib.length))
  const before = i > 0 ? sib[i - 1]!.sortKey : null
  const after = i < sib.length ? sib[i]!.sortKey : null
  return safeBetween(before, after)
}

/** keyBetween that tolerates equal keys (two devices inserting at the same spot). */
export function safeBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) return keyBetween(a, null)
  return keyBetween(a, b)
}

export type Placement = { parentId: string | null; sortKey: string }

/** `>`: become the last child of the previous sibling. */
export function indent(tree: Tree, id: string): Placement | null {
  const sib = siblingsOf(tree, id)
  const i = sib.findIndex((t) => t.id === id)
  if (i <= 0) return null
  const prev = sib[i - 1]!
  return { parentId: prev.id, sortKey: safeBetween(lastKey(tree.children.get(prev.id) ?? []), null) }
}

/** `<`: become the next sibling of the parent. */
export function outdent(tree: Tree, id: string): Placement | null {
  const parent = tree.parentOf.get(id)
  if (!parent) return null
  const grand = tree.parentOf.get(parent) ?? ''
  const sib = tree.children.get(grand) ?? []
  const i = sib.findIndex((t) => t.id === parent)
  return { parentId: grand || null, sortKey: keyAt(tree, grand, i + 1, id) }
}

/** `J`/`K`: move `by` places among siblings (positive = down). */
export function move(tree: Tree, id: string, by: number): Placement | null {
  const sib = siblingsOf(tree, id)
  const i = sib.findIndex((t) => t.id === id)
  const j = Math.max(0, Math.min(sib.length - 1, i + by))
  if (i < 0 || j === i) return null
  const parent = tree.parentOf.get(id) ?? ''
  return { parentId: parent || null, sortKey: keyAt(tree, parent, j, id) }
}

/** Where a new task goes for `o` (below) / `O` (above) relative to `id` (null = empty list). */
export function newPlacement(tree: Tree, id: string | null, below: boolean, expanded: boolean): Placement {
  if (id === null) return { parentId: null, sortKey: safeBetween(lastKey(tree.children.get('') ?? []), null) }
  if (below && expanded && (tree.children.get(id)?.length ?? 0) > 0) {
    // the line visually below an open goal is its first child
    return { parentId: id, sortKey: keyAt(tree, id, 0) }
  }
  const parent = tree.parentOf.get(id) ?? ''
  const sib = tree.children.get(parent) ?? []
  const i = sib.findIndex((t) => t.id === id)
  return { parentId: parent || null, sortKey: keyAt(tree, parent, below ? i + 1 : i) }
}
