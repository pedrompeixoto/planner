// Seeds a local sync worker with made-up demo data for the README screenshots.
//   cd sync-worker && npx wrangler dev        (then, in another shell)
//   node docs/seed-demo.mjs [http://127.0.0.1:8787] [dev-token]
// Dates are relative to today, so the screenshots always look current.

const [url = 'http://127.0.0.1:8787', token = 'dev-token'] = process.argv.slice(2)
const now = Date.now()
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = (n) => iso(new Date(now + n * 86_400_000))
const today = day(0)
// Monday of this week, for weekday habit logs
const dow = (new Date(now).getDay() + 6) % 7
const thisWeek = (k) => day(k - dow)

const base = { updatedAt: now, deviceId: 'demo-seed', deleted: false }
const task = (id, title, parentId, sortKey, o = {}) => ({
  ...base, type: 'task', id, title, notes: '', parentId, done: false, completedAt: null, sortKey, tags: [], createdAt: now, ...o,
})
const entry = (id, date, title, o = {}) => ({
  ...base, type: 'agenda', id, date, start: null, end: null, title, notes: '', done: false, completedOn: null,
  rollover: true, taskId: null, sortKey: 'a0', repeat: null, ...o,
})
const habit = (id, title, target, period, sortKey) => ({ ...base, type: 'habit', id, title, target, period, archived: false, sortKey, createdAt: now })
const log = (habitId, date) => ({ ...base, type: 'habitLog', id: `${habitId}:${date}`, habitId, date, note: '' })
const weekdays = { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5], monthMode: 'dayOfMonth', until: null, count: null }

const changes = [
  task('t1', 'Home renovation', null, 'a0'),
  task('t1a', 'Get quotes from painters', 't1', 'a0', { done: true, completedAt: now }),
  task('t1b', 'Pick kitchen tiles', 't1', 'a1', { notes: 'Matte, warm grey — ask about the café colours' }),
  task('t1c', 'Order paint samples', 't1', 'a2'),
  task('t2', 'Plan trip to Porto', null, 'a1'),
  task('t2a', 'Book train', 't2', 'a0'),
  task('t2b', 'Find a place near Ribeira', 't2', 'a1'),
  task('t2c', 'List of restaurants', 't2', 'a2'),
  task('t3', 'Call the bank about the new card', null, 'a2'),
  task('t4', 'Read “The Overstory”', null, 'a3'),
  task('t5', 'Renew passport', null, 'a4', { done: true, completedAt: now }),

  entry('e1', day(-14), 'Standup', { start: '09:30', end: '09:45', repeat: weekdays }),
  entry('e2', today, 'Design review', { start: '11:00', end: '12:00' }),
  entry('e3', today, 'Lunch with Ana', { start: '13:00', end: '14:00' }),
  entry('e4', today, 'Gym', { start: '18:00', end: '19:00' }),
  entry('e5', today, 'Send the invoice'),
  entry('e6', today, 'Pick up dry cleaning', { done: true, completedOn: today }),
  entry('e7', day(-2), 'Water the plants'),
  entry('e8', day(1), 'Dentist', { start: '15:00', end: '16:00' }),
  entry('e9', day(3), 'Concert', { start: '21:00', end: '23:00' }),

  habit('h1', 'Gym', 3, 'week', 'a0'),
  habit('h2', 'Read', 10, 'month', 'a1'),
  habit('h3', 'Meditate', 5, 'week', 'a2'),
  ...[0, 2].filter((k) => k <= dow).map((k) => log('h1', thisWeek(k))),
  ...[-6, -4, -3, -1, 0].map((k) => log('h2', day(k))),
  ...[0, 1, 2, 3].filter((k) => k <= dow).map((k) => log('h3', thisWeek(k))),
  log('h3', day(-1)),
]

const r = await fetch(`${url}/sync`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ deviceId: 'demo-seed', cursor: 0, changes }),
})
const j = await r.json()
console.log(r.ok ? `seeded ${changes.length} records (cursor ${j.cursor})` : `failed: ${JSON.stringify(j)}`)
