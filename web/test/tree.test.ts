import type { Task } from '@planner/shared'
import { describe, expect, it } from 'vitest'
import { buildTree, indent, move, newPlacement, outdent, subtree } from '../src/domain/tree'

const t = (id: string, parentId: string | null, sortKey: string, p: Partial<Task> = {}): Task => ({
  type: 'task', id, updatedAt: 0, deviceId: 'd', deleted: false, title: id, notes: '',
  parentId, done: false, completedAt: null, sortKey, tags: [], createdAt: 0, ...p,
})

const all = () => true
const base = [
  t('a', null, 'a0'),
  t('a1', 'a', 'a0'),
  t('a2', 'a', 'a1', { done: true }),
  t('b', null, 'a1'),
  t('c', null, 'a2'),
  t('gone', null, 'a3', { deleted: true }),
]

describe('tree', () => {
  it('flattens depth-first with progress, folding and visibility', () => {
    const tr = buildTree(base, { folded: new Set(), isVisible: all })
    expect(tr.rows.map((r) => `${r.task.id}:${r.depth}`)).toEqual(['a:0', 'a1:1', 'a2:1', 'b:0', 'c:0'])
    expect(tr.rows[0]).toMatchObject({ childCount: 2, doneCount: 1 })
    expect(buildTree(base, { folded: new Set(['a']), isVisible: all }).rows.map((r) => r.task.id)).toEqual(['a', 'b', 'c'])
    expect(buildTree(base, { folded: new Set(), isVisible: (x) => !x.done }).rows).toHaveLength(4)
  })

  it('re-homes orphans and cycles at the root', () => {
    const tr = buildTree(
      [t('x', 'missing', 'a0'), t('p', 'q', 'a1'), t('q', 'p', 'a2')],
      { folded: new Set(), isVisible: all },
    )
    expect(tr.rows.map((r) => r.task.id).sort()).toEqual(['p', 'q', 'x'])
  })

  it('indents, outdents and moves', () => {
    const tr = buildTree(base, { folded: new Set(), isVisible: all })
    expect(indent(tr, 'a')).toBe(null)
    const ind = indent(tr, 'b')!
    expect(ind.parentId).toBe('a')
    expect(ind.sortKey > 'a1').toBe(true)

    const out = outdent(tr, 'a1')!
    expect(out.parentId).toBe(null)
    expect(out.sortKey > 'a0' && out.sortKey < 'a1').toBe(true)
    expect(outdent(tr, 'a')).toBe(null)

    const down = move(tr, 'a', 1)!
    expect(down.sortKey > 'a1' && down.sortKey < 'a2').toBe(true)
    expect(move(tr, 'a', 5)!.sortKey > 'a2').toBe(true)
    expect(move(tr, 'a', -1)).toBe(null)
  })

  it('places new tasks', () => {
    const tr = buildTree(base, { folded: new Set(), isVisible: all })
    expect(newPlacement(tr, 'a', true, true)).toMatchObject({ parentId: 'a' })
    expect(newPlacement(tr, 'a', true, true).sortKey < 'a0').toBe(true)
    const p = newPlacement(tr, 'a', true, false)
    expect(p.parentId).toBe(null)
    expect(p.sortKey > 'a0' && p.sortKey < 'a1').toBe(true)
    expect(newPlacement(tr, 'b', false, false).sortKey < 'a1').toBe(true)
    expect(newPlacement(tr, null, true, false).sortKey > 'a2').toBe(true)
    expect(subtree(tr, 'a').sort()).toEqual(['a', 'a1', 'a2'])
  })
})
