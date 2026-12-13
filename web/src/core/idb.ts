import type { AnyRecord } from '@planner/shared'
import Dexie, { type EntityTable } from 'dexie'

export interface OutboxRow {
  key: string
}
export interface MetaRow {
  k: string
  v: unknown
}

export class PlannerDB extends Dexie {
  records!: EntityTable<AnyRecord, 'id'>
  outbox!: EntityTable<OutboxRow, 'key'>
  meta!: EntityTable<MetaRow, 'k'>

  constructor(name = 'planner') {
    super(name)
    this.version(1).stores({
      records: '[type+id]',
      outbox: '&key',
      meta: '&k',
    })
  }
}
