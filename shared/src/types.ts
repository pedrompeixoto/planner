// Record types — see spec/data-model.md. Web and Android implement these exactly.

export const RECORD_TYPES = [
  'task',
  'agenda',
  'occurrence',
  'habit',
  'habitLog',
  'reminder',
  'setting',
  'shopItem',
  'recipe',
  'meal',
] as const

export type RecordType = (typeof RECORD_TYPES)[number]

/** YYYY-MM-DD, local, no time zone. */
export type LocalDate = string
/** HH:MM, 24h. */
export type LocalTime = string

export interface Envelope {
  type: RecordType
  id: string
  /** epoch ms, client clock corrected by the server offset */
  updatedAt: number
  /** device that made the last change */
  deviceId: string
  /** tombstone; clients never hard-delete */
  deleted: boolean
}

export interface Task extends Envelope {
  type: 'task'
  title: string
  notes: string
  parentId: string | null
  done: boolean
  completedAt: number | null
  sortKey: string
  tags: string[]
  createdAt: number
}

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface Repeat {
  freq: Freq
  /** every N days/weeks/…; 1 = every */
  interval: number
  /** weekly only: 1 = Mon … 7 = Sun */
  weekdays: number[]
  monthMode: 'dayOfMonth' | 'nthWeekday'
  /** last possible date, inclusive */
  until: LocalDate | null
  /** stop after N occurrences (exclusive with until) */
  count: number | null
}

export interface AgendaItem extends Envelope {
  type: 'agenda'
  date: LocalDate
  start: LocalTime | null
  end: LocalTime | null
  title: string
  notes: string
  done: boolean
  completedOn: LocalDate | null
  rollover: boolean
  taskId: string | null
  sortKey: string
  repeat: Repeat | null
}

export interface Occurrence extends Envelope {
  type: 'occurrence'
  /** `${seriesId}:${originalDate}` */
  id: string
  seriesId: string
  originalDate: LocalDate
  cancelled: boolean
  done: boolean
  completedOn: LocalDate | null
  date: LocalDate | null
  start: LocalTime | null
  end: LocalTime | null
  title: string | null
  notes: string | null
}

export interface Habit extends Envelope {
  type: 'habit'
  title: string
  target: number
  period: 'week' | 'month'
  archived: boolean
  sortKey: string
  createdAt: number
}

export interface HabitLog extends Envelope {
  type: 'habitLog'
  /** `${habitId}:${date}` */
  id: string
  habitId: string
  date: LocalDate
  note: string
}

export type ReminderDevice = 'android' | 'web'

export interface Reminder extends Envelope {
  type: 'reminder'
  itemId: string
  offsetMinutes: number | null
  atTime: LocalTime | null
  devices: ReminderDevice[]
}

export interface Setting extends Envelope {
  type: 'setting'
  id: string
  value: unknown
}

/** One thing you buy. The id is the normalised name (`shop:milk`), see shop.ts. */
export interface ShopItem extends Envelope {
  type: 'shopItem'
  id: string
  title: string
  /** free text: "", "2", "500 g" */
  quantity: string
  /** "" = Other */
  aisle: string
  note: string
  /** false = known item, not to buy now (feeds suggestions) */
  onList: boolean
  /** ticked in the store; only meaningful while onList */
  inCart: boolean
  cartedAt: number | null
  /** +1 each time it leaves the list from the cart */
  timesBought: number
  /** last time it was put on the list; order within an aisle */
  addedAt: number
  createdAt: number
  /** what the meal plan wants of it and isn't bought yet, by meal id (absent = nothing) */
  needs?: Record<string, ShopNeed>
  /** you put it on the list yourself, so `quantity` counts too; false = there only for `needs` (absent = true) */
  own?: boolean
}

export interface ShopNeed {
  /** amount for one dose: "", "2", "500 g" */
  quantity: string
  doses: number
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner'

export interface Recipe extends Envelope {
  type: 'recipe'
  title: string
  /** the meals it suits */
  slots: MealSlot[]
  /** for one dose, one per line, typed like shopping items: "500g flour #baking" */
  ingredients: string
  steps: string
  createdAt: number
}

/** One meal of the plan; none (or a tombstone) = still empty. See meals.ts. */
export interface Meal extends Envelope {
  type: 'meal'
  /** `meal:${date}:${slot}` */
  id: string
  date: LocalDate
  slot: MealSlot
  /** leftovers = the last cooked meal again; out = not cooking (eating out, delivery) */
  kind: 'cook' | 'leftovers' | 'out'
  /** kind cook only */
  recipeId: string | null
  /** the recipe's name when it was picked, shown if the recipe is gone */
  title: string
  /** kind out: "Pizza" */
  note: string
  /** you picked the recipe yourself: Regenerate keeps it */
  chosen: boolean
  /** what this meal has put on the shopping list so far */
  listed: { recipeId: string; doses: number } | null
}

export type AnyRecord = Task | AgendaItem | Occurrence | Habit | HabitLog | Reminder | Setting | ShopItem | Recipe | Meal

export interface RecordByType {
  task: Task
  agenda: AgendaItem
  occurrence: Occurrence
  habit: Habit
  habitLog: HabitLog
  reminder: Reminder
  setting: Setting
  shopItem: ShopItem
  recipe: Recipe
  meal: Meal
}

export interface SyncRequest {
  deviceId: string
  cursor: number
  changes: AnyRecord[]
}

export interface SyncResponse {
  cursor: number
  changes: AnyRecord[]
  more: boolean
  serverTime: number
}

export const occurrenceId = (seriesId: string, originalDate: LocalDate) => `${seriesId}:${originalDate}`
export const habitLogId = (habitId: string, date: LocalDate) => `${habitId}:${date}`
