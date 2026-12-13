package app.planner.core

// Port of web/src/domain/tree.ts: the todo list as a tree.

data class Row(val task: Task, val depth: Int, val childCount: Int, val doneCount: Int, val folded: Boolean)

class Tree(
    val rows: List<Row>,
    val children: Map<String, List<Task>>,
    val byId: Map<String, Task>,
    val parentOf: Map<String, String>,
) {
    fun siblingsOf(id: String) = children[parentOf[id] ?: ""].orEmpty()

    fun subtree(id: String): List<String> {
        val out = ArrayList<String>()
        val stack = ArrayDeque(listOf(id))
        while (stack.isNotEmpty()) {
            val x = stack.removeLast()
            out.add(x)
            children[x]?.forEach { stack.addLast(it.id) }
        }
        return out
    }

    fun isAncestor(ancestor: String, id: String): Boolean {
        var p = parentOf[id]
        while (!p.isNullOrEmpty()) {
            if (p == ancestor) return true
            p = parentOf[p]
        }
        return false
    }

    fun keyAt(parent: String, index: Int, moving: String? = null): String {
        val sib = children[parent].orEmpty().filter { it.id != moving }
        val i = index.coerceIn(0, sib.size)
        return SortKey.safeBetween(if (i > 0) sib[i - 1].sortKey else null, if (i < sib.size) sib[i].sortKey else null)
    }

    data class Placement(val parentId: String?, val sortKey: String)

    fun indent(id: String): Placement? {
        val sib = siblingsOf(id)
        val i = sib.indexOfFirst { it.id == id }
        if (i <= 0) return null
        val prev = sib[i - 1]
        return Placement(prev.id, SortKey.safeBetween(children[prev.id]?.lastOrNull()?.sortKey, null))
    }

    fun outdent(id: String): Placement? {
        val parent = parentOf[id]
        if (parent.isNullOrEmpty()) return null
        val grand = parentOf[parent] ?: ""
        val i = children[grand].orEmpty().indexOfFirst { it.id == parent }
        return Placement(grand.ifEmpty { null }, keyAt(grand, i + 1, id))
    }

    fun move(id: String, by: Int): Placement? {
        val sib = siblingsOf(id)
        val i = sib.indexOfFirst { it.id == id }
        val j = (i + by).coerceIn(0, sib.size - 1)
        if (i < 0 || j == i) return null
        val parent = parentOf[id] ?: ""
        return Placement(parent.ifEmpty { null }, keyAt(parent, j, id))
    }

    fun newPlacement(id: String?, below: Boolean, expanded: Boolean): Placement {
        if (id == null) return Placement(null, SortKey.safeBetween(children[""]?.lastOrNull()?.sortKey, null))
        if (below && expanded && !children[id].isNullOrEmpty()) return Placement(id, keyAt(id, 0))
        val parent = parentOf[id] ?: ""
        val i = children[parent].orEmpty().indexOfFirst { it.id == id }
        return Placement(parent.ifEmpty { null }, keyAt(parent, if (below) i + 1 else i))
    }

    companion object {
        private val bySortKey = compareBy<Task>({ it.sortKey }, { it.id })

        fun build(tasks: Iterable<Task>, folded: Set<String>, isVisible: (Task) -> Boolean): Tree {
            val byId = LinkedHashMap<String, Task>()
            for (t in tasks) if (!t.deleted) byId[t.id] = t
            val children = HashMap<String, MutableList<Task>>()
            val parentOf = HashMap<String, String>()
            fun add(p: String, t: Task) {
                children.getOrPut(p) { ArrayList() }.add(t)
                parentOf[t.id] = p
            }
            for (t in byId.values) add(if (t.parentId != null && byId.containsKey(t.parentId)) t.parentId else "", t)
            val reached = HashSet<String>()
            val stack = ArrayDeque(children[""].orEmpty())
            while (stack.isNotEmpty()) {
                val t = stack.removeLast()
                reached.add(t.id)
                children[t.id]?.forEach { stack.addLast(it) }
            }
            if (reached.size < byId.size) {
                for (t in byId.values) {
                    if (t.id in reached) continue
                    children[parentOf[t.id]!!]!!.remove(t)
                    add("", t)
                    val s = ArrayDeque(listOf(t))
                    while (s.isNotEmpty()) {
                        val x = s.removeLast()
                        reached.add(x.id)
                        children[x.id]?.forEach { if (it.id !in reached) s.addLast(it) }
                    }
                }
            }
            for (l in children.values) l.sortWith(bySortKey)
            val rows = ArrayList<Row>()
            fun walk(p: String, depth: Int) {
                for (t in children[p].orEmpty()) {
                    if (!isVisible(t)) continue
                    val kids = children[t.id].orEmpty()
                    val isFolded = kids.isNotEmpty() && t.id in folded
                    rows.add(Row(t, depth, kids.size, kids.count { it.done }, isFolded))
                    if (!isFolded) walk(t.id, depth + 1)
                }
            }
            walk("", 0)
            return Tree(rows, children, byId, parentOf)
        }
    }
}
