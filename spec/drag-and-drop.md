# Drag and drop

Applies to both clients. Web uses the mouse (and touch if the browser has it);
Android uses long-press then drag.

## Todo list

| Gesture | Result | Record change |
|---|---|---|
| Drag up/down between items | Reorder | `sortKey` of the dragged task only |
| Drag onto the middle of an item | Make it a child of that item (it becomes a goal) | `parentId`, `sortKey` |
| Drag left/right while dragging | Change nesting level (one level per 24 px; can't nest deeper than the item above + 1) | `parentId`, `sortKey` |
| Drop on a folded goal | Becomes its last child; the goal stays folded | `parentId`, `sortKey` |

- A goal is dragged with its whole subtree.
- An item can't be dropped inside its own subtree.
- Done tasks can be dragged like any other.

## Agenda

| Gesture | Result | Record change |
|---|---|---|
| Drag a timed entry up/down the hour grid | Move it; length stays the same | `start`, `end` |
| Drag the bottom edge of a timed entry | Change its end time | `end` |
| Drag a day task into the hour grid | Becomes a timed entry (1 h by default) | `start`, `end` |
| Drag a timed entry into the day task list | Becomes a day task | `start = end = null` |
| Drag day tasks up/down | Reorder | `sortKey` |
| Week view: drag an entry to another day | Move to that day, same time | `date` |
| Drag past the left/right edge of the day view | Moves to the previous/next day after a 600 ms hover | `date` |
| Press and drag on empty grid (long press on Android) | Draws a new entry's box; on release, quick add opens prefilled with its times | new item on save |
| Click / tap on empty grid | Same, an hour from that half hour | new item on save |

- Times snap to **15 minutes**. Holding `Shift` on web snaps to 5 minutes.
- While dragging, a ghost shows the new time (`14:15–15:15`) in the accent color.
- A drawn or clicked box stays on the grid while its entry is typed, following the times and
  title in the field; it goes when the entry is added or the field closes.
- Drawing and resizing stay within the grid's hours, and what follows the pointer stays in
  the visible part of the grid.
- Reminders move with the entry automatically (fire times are computed from the item).
- Moving a carried-over or overdue task to a day sets its `date` to that day.
- Dropping an occurrence of a recurring event asks for the scope (this / following / all,
  see data-model.md). "This event" only writes an `Occurrence` override.

## Common behavior

- **One write per drop.** Nothing is saved while dragging; on drop, one record
  (or one subtree for a moved goal) is updated, persisted and queued for sync.
- **Undo:** every drop is a single undo step (`u` on web, snackbar "Undo" on Android).
- **Cancel:** `Esc` on web, or dropping back on the start position.
- **Auto-scroll** when dragging (or drawing a box) near the top or bottom edge of a list or the
  hour grid, faster the closer to the edge. On Android it is time-based and eases in, so a
  finger crossing into the edge doesn't jump.

## Performance rules

**Web**
- Pointer Events (`pointerdown/move/up` + `setPointerCapture`), not the HTML5 drag-and-drop API,
  which is clunky, can't be styled and doesn't do touch.
- The dragged item moves with `transform: translate3d()` only, updated once per
  `requestAnimationFrame`. No layout reads during the drag; item positions are measured once at drag start.
- The store isn't touched until drop, so Solid re-renders nothing while dragging except the ghost.
- Own small module (~200 lines) instead of a library, so we control every frame.

**Android**
- Todo list: own long-press drag on the `LazyColumn` (same target rules as the web: onto /
  between, sideways for the level), dragged block moved with `graphicsLayer` translation only.
  Chosen over `sh.calvin.reorderable` because nesting needs the same hit-testing as the web anyway.
- Hour grid: custom `Modifier.pointerInput` with `detectDragGesturesAfterLongPress`;
  move the item with `Modifier.offset { }` (layout-phase only, no recomposition per frame).
- Haptic tick on pickup and every time the snapped time changes.
- Not on Android yet: the week view and dragging past the screen edge to change day.
  Change the date in the entry's sheet (or "Tomorrow"); swipe the day pager to look around.
- Swipe a todo right to complete it, left to delete it: a dialog asks first (`Delete "Pick tiles"?`, with the subtask count when there are any); the row springs back and leaves only on Delete. Undo stays. Settings → "Ask before deleting" off deletes at once.

## Keyboard equivalents (web)

Every drag has a key, so drag and drop is never the only way.

| Drag | Key |
|---|---|
| Reorder | `J` / `K` |
| Nest / un-nest | `>` / `<` (Todo) |
| Move timed entry 15 min later/earlier | `J` / `K` (Agenda, on a timed entry) |
| Make entry 15 min longer/shorter | `>` / `<` (Agenda, on a timed entry) |
| Move to previous/next day | `[` / `]` |
| Make a day task timed / untimed | `:at 14:00` / `:at none` |
