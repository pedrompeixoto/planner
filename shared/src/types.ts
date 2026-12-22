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
  /** you put it on the list; what the planned meals need is worked out, not stored (shop.ts) */
  onList: boolean
  /** ticked in the store */
  inCart: boolean
  cartedAt: number | null
  /** +1 each time it leaves the list from the cart */
  timesBought: number
  /** last time it was put on the list; order within an aisle */
  addedAt: number
  createdAt: number
  /** at home: "1 kg", "" = some, no amount; null or absent = none */
  stock?: string | null
  /** how it's sold: "1 kg", "6"; what the meals need is rounded up to it */
  pack?: string
  /** how much went in the cart */
  buying?: string | null
  /** what its other units are worth, so that "2 + 500 g" adds up */
  sizes?: Sizes | null
  /** merged into this item (its id): recipes and typed text with this name mean that one */
  sameAs?: string | null
}

/** "1 can ≈ 400 g, 1 ≈ 100 g, bought in cans" */
export interface Sizes {
  /** what it's bought in: "g", "ml", "" (pieces), "can" */
  unit: string
  base: 'g' | 'ml'
  /** how many `base` one of each other unit is ("" = a piece), or an amount in words: "a bunch" */
  each: Record<string, number>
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
  /** leftovers = an earlier cooked meal again (`from`); out = not cooking (eating out, delivery) */
  kind: 'cook' | 'leftovers' | 'out'
  /** kind cook only */
  recipeId: string | null
  /** the recipe's name when it was picked, shown if the recipe is gone */
  title: string
  /** kind out: "Pizza" */
  note: string
  /** you picked the recipe yourself: Regenerate keeps it */
  chosen: boolean
  /** ticked as cooked: its ingredients are out of what's at home, and it needs nothing more */
  cooked: boolean
  /** what it took, by shopping item, to give back when it's unticked */
  used: Record<string, string>
  /** kind cook: how many doses; null or absent = automatic: 1, or 2 once leftovers are planned from it */
  doses?: number | null
  /** kind leftovers: id of the cooked meal; null or absent (older records) = the nearest one before */
  from?: string | null
  /** kind cook: you said its leftovers are finished */
  finished?: boolean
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
