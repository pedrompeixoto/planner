// Two browser profiles syncing through a local worker (`wrangler dev`).
// Usage: CHROME_PATH=… node e2e/sync.mjs [webUrl] [workerUrl] [token]
import { chromium } from 'playwright-core'

const [web = 'http://localhost:5199', worker = 'http://127.0.0.1:8799', token = 'dev-token-123'] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
  if (!ok) failed++
}

/** Re-syncs `page` until `read()` satisfies `ok` (up to ~3 s): a sync that was already in
 *  flight when `:sync` ran may not have pulled the other device's latest change yet. */
async function eventually(page, read, ok) {
  let v = await read()
  for (let i = 0; i < 10 && !ok(v); i++) {
    await syncNow(page)
    await page.waitForTimeout(300)
    v = await read()
  }
  return v
}

async function device() {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(web)
  await page.waitForSelector('.app')
  return { page, errors }
}

async function configure(page) {
  await page.keyboard.press(':')
  await page.keyboard.type('settings')
  await page.keyboard.press('Enter')
  await page.fill('input[placeholder^="https://"]', worker)
  await page.fill('input[type=password]', token)
  await page.click('button[type=submit]')
  await page.waitForFunction(() => document.querySelector('.status .sync')?.title?.startsWith('Synced'), null, { timeout: 10000 })
}

const syncNow = async (page) => {
  await page.keyboard.press(':')
  await page.keyboard.type('sync')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.status-msg')?.textContent?.includes('Synced'), null, { timeout: 10000 })
}

const a = await device()
const b = await device()

// device A works offline first, then connects
await a.page.keyboard.press('2')
for (const t of ['Write report', 'Call bank']) {
  await a.page.keyboard.press('o')
  await a.page.keyboard.type(t)
  await a.page.keyboard.press('Enter')
}
await configure(a.page)
await configure(b.page)
await a.page.keyboard.press('2')
await b.page.keyboard.press('2')
await b.page.waitForTimeout(200)
const titles = (p) => p.$$eval('.trow .title', (els) => els.map((e) => e.textContent))
check('B received A’s offline tasks', (await titles(b.page)).join('|') === 'Write report|Call bank', (await titles(b.page)).join('|'))

// concurrent edits: B renames, A completes; both survive (different records) or LWW (same record)
await b.page.keyboard.press('g')
await b.page.keyboard.press('g')
await b.page.keyboard.press('c')
await b.page.keyboard.press('c')
await b.page.keyboard.type('Write Q4 report')
await b.page.keyboard.press('Enter')
await a.page.keyboard.press('G')
await a.page.keyboard.press('x')
await syncNow(b.page)
await syncNow(a.page)
await syncNow(b.page)
const aTitles = await eventually(a.page, () => titles(a.page), (t) => t[0] === 'Write Q4 report')
check('A sees B’s rename', aTitles[0] === 'Write Q4 report', aTitles.join('|'))
const doneTitles = (p) => p.$$eval('.trow.done .title', (els) => els.map((e) => e.textContent))
const bDone = await eventually(b.page, () => doneTitles(b.page), (d) => d.join() === 'Call bank')
check('B sees A’s completion', bDone.join() === 'Call bank', bDone.join())

// delete on A reaches B
await a.page.keyboard.press('g')
await a.page.keyboard.press('g')
await a.page.keyboard.press('d')
await a.page.keyboard.press('d')
await a.page.keyboard.press('y') // deletes ask first
await syncNow(a.page)
await syncNow(b.page)
const afterDelete = await eventually(b.page, () => titles(b.page), (t) => t.join('|') === 'Call bank')
check('delete syncs', afterDelete.join('|') === 'Call bank', afterDelete.join('|'))

// the debounced automatic sync (2 s after a write) works without :sync
await b.page.keyboard.press('o')
await b.page.keyboard.type('Auto synced')
await b.page.keyboard.press('Enter')
await b.page.waitForTimeout(3500)
await syncNow(a.page)
await a.page.waitForTimeout(200)
check('debounced sync', (await titles(a.page)).includes('Auto synced'), (await titles(a.page)).join('|'))

// shopping list: "milk" added on both devices converges on one item; ticking it in the cart syncs
const shopRows = (p) => p.$$eval('.srow', (els) => els.map((e) => (e.classList.contains('done') ? '✓' : '') + e.querySelector('.title').textContent))
for (const [p, text] of [[a.page, '2 milk #dairy'], [b.page, 'milk']]) {
  await p.keyboard.press('5')
  await p.keyboard.press('o')
  await p.keyboard.type(text)
  await p.keyboard.press('Enter')
  await p.keyboard.press('Escape')
}
await syncNow(a.page)
await syncNow(b.page)
await syncNow(a.page)
const bShop = await eventually(b.page, () => shopRows(b.page), (r) => r.join() === 'Milk')
check('one Milk on both devices', bShop.join() === 'Milk' && (await shopRows(a.page)).join() === 'Milk', bShop.join())
await b.page.keyboard.press('x')
await syncNow(b.page)
const aShop = await eventually(a.page, () => shopRows(a.page), (r) => r.join() === '✓Milk')
check('cart syncs', aShop.join() === '✓Milk', aShop.join())

// recipes and the meal plan: A plans, B sees it with the same shopping list, B's change comes back
await a.page.keyboard.press('7')
await a.page.keyboard.press('o')
await a.page.keyboard.type('Lasagne')
await a.page.keyboard.press('Enter')
await a.page.waitForSelector('.panel textarea')
await a.page.fill('.panel textarea >> nth=0', '250 g pasta')
await a.page.keyboard.press('Escape')
await a.page.keyboard.press('6')
for (const k of ['g', 'n', 'Enter']) await a.page.keyboard.press(k)
await syncNow(a.page)
await b.page.keyboard.press('6')
const cooked = (p) => p.$$eval('.meal-cell .title', (els) => els.map((e) => e.textContent).join())
const aPlan = await cooked(a.page)
const bPlan = await eventually(b.page, () => cooked(b.page), (r) => r === aPlan)
check('the plan syncs', bPlan === aPlan && aPlan.includes('Lasagne'))
const pasta = async (p) => {
  await p.keyboard.press('5')
  return p.$eval('.srow:has(.title:text-is("Pasta")) .shop-qty', (e) => e.textContent).catch(() => p.textContent('.srow:has(.title:text-is("Pasta")) .shop-qty', { timeout: 2000 }))
}
check('so does its shopping', (await pasta(b.page)) === '750 g')
// B buys the pasta: A has it at home, and off its list
await b.page.click('.srow:has(.title:text-is("Pasta")) .check')
await b.page.keyboard.press('C')
await syncNow(b.page)
await a.page.keyboard.press('8')
const aHome = await eventually(a.page, () => shopRows(a.page), (r) => r.join() === 'Pasta')
check('what B buys is at home on A', aHome.join() === 'Pasta', aHome.join())
// A says it cooked 3 doses of the first one ahead of time: B sees the leftovers
await a.page.keyboard.press('6')
await a.page.locator('.meal-cell:has(.title:text-is("Lasagne"))').first().click()
await a.page.waitForSelector('.doses-field')
await a.page.fill('.doses-field input', '3')
await a.page.keyboard.press('Tab')
await a.page.click('.meal-panel .check-label input')
await a.page.keyboard.press('Escape')
await syncNow(a.page)
await b.page.keyboard.press('8')
const bLeft = await eventually(b.page, () => b.page.$$eval('.left-row .shop-qty', (els) => els.map((e) => e.textContent).join()), (r) => r.includes('3 doses'))
check('leftovers sync', bLeft.includes('3 doses'), bLeft)
await b.page.keyboard.press('7')
for (const k of ['d', 'd', 'y']) await b.page.keyboard.press(k)
await syncNow(b.page)
await a.page.keyboard.press('6')
const lasagnes = (r) => r.split(',').filter((t) => t === 'Lasagne').length
const emptied = await eventually(a.page, () => cooked(a.page), (r) => lasagnes(r) === 1)
check('deleting the recipe on B empties A’s plan, except the cooked one', lasagnes(emptied) === 1, emptied)

check('no page errors', !a.errors.length && !b.errors.length, [...a.errors, ...b.errors].join(' | '))
await browser.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
