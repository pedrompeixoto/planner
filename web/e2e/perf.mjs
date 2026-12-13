// Seeds 5,000 tasks + 600 agenda items and measures key handling time.
// Target (PLAN.md): a keypress shows its result in the same frame (< 16 ms).
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://localhost:5199'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto(url)
await page.waitForSelector('.app')

await page.evaluate(() => {
  const { store } = window.__planner
  const drafts = []
  let parent = null
  for (let i = 0; i < 5000; i++) {
    const id = `t${String(i).padStart(5, '0')}`
    if (i % 25 === 0) parent = null
    drafts.push({ type: 'task', id, deleted: false, title: `Task number ${i}`, notes: '', parentId: i % 25 === 0 ? null : parent,
      done: i % 7 === 0 && i % 25 !== 0, completedAt: null, sortKey: 'a' + String(i).padStart(5, '0'), tags: [], createdAt: 0 })
    if (i % 25 === 0) parent = id
  }
  const day = new Date()
  for (let i = 0; i < 600; i++) {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 300 + i)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    drafts.push({ type: 'agenda', id: `a${i}`, deleted: false, date, start: i % 2 ? '10:00' : null, end: i % 2 ? '11:00' : null,
      title: `Agenda ${i}`, notes: '', done: i < 290, completedOn: null, rollover: true, taskId: null, sortKey: 'a0', repeat: null })
  }
  store.writeLocal(drafts)
})

async function measure(screen, keySeq, n = 30) {
  await page.keyboard.press(screen)
  await page.waitForTimeout(200)
  return page.evaluate(
    async ({ keySeq, n }) => {
      // work = synchronous key handling (store write, memos, DOM updates);
      // frame = until the next frame has run (style + layout included)
      const work = []
      const frame = []
      for (let i = 0; i < n; i++) {
        const key = keySeq[i % keySeq.length]
        await new Promise((r) => requestAnimationFrame(() => r()))
        const t0 = performance.now()
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
        work.push(performance.now() - t0)
        document.body.offsetHeight // force style + layout now
        frame.push(performance.now() - t0)
      }
      const stat = (xs) => {
        xs.sort((a, b) => a - b)
        return `median ${xs[Math.floor(xs.length / 2)].toFixed(2)} ms, max ${xs[xs.length - 1].toFixed(2)} ms`
      }
      return `work ${stat(work)} · with layout ${stat(frame)}`
    },
    { keySeq, n },
  )
}

console.log('todo j/k (5,000 tasks)        ', await measure('2', ['j', 'j', 'k']))
console.log('todo x toggle (tree rebuild)  ', await measure('2', ['x']))
console.log('todo J move                   ', await measure('2', ['J', 'K']))
console.log('agenda h/l (600 items)        ', await measure('3', ['l', 'h']))
console.log('today x toggle                ', await measure('1', ['x']))
const ready = new Promise((r) => page.on('console', (m) => m.text().startsWith('planner: ready') && r(m.text())))
await page.reload()
console.log('reload with 5,600 records     ', await ready)
await browser.close()
