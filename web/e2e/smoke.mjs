// Browser smoke test: drives the app with the keyboard and mouse and checks results.
// Usage: CHROME_PATH=/path/to/chrome node e2e/smoke.mjs [url]
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://localhost:5199'
const shots = process.env.SHOTS ?? ''
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['notifications'] })
await context.addInitScript(() => {
  // record notifications instead of showing them
  window.__shown = []
  const N = function (title, opts) {
    window.__shown.push({ title, ...opts })
    return { close() {} }
  }
  N.permission = 'granted'
  N.requestPermission = async () => 'granted'
  window.Notification = N
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
  if (!ok) failed++
}
const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/${name}.png` }))
const keys = async (...ks) => {
  for (const k of ks) await page.keyboard.press(k)
}
const type = async (s) => page.keyboard.type(s)
const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()))

await page.goto(url)
await page.waitForSelector('.app')

// ---- Todo -------------------------------------------------------------------------
await keys('2')
check('todo screen', (await page.textContent('.screen-head h1')) === 'Todo')
await keys('o')
await type('Plan trip')
await keys('Enter')
await keys('o')
await type('Book flights')
await keys('Enter')
await keys('o')
await type('Book hotel')
await keys('Escape')
check('three tasks added', (await texts('.trow .title')).join('|') === 'Plan trip|Book flights|Book hotel')
await keys('k', '>', 'j', '>')
let rows = await page.$$eval('.trow', (els) => els.map((e) => e.style.paddingLeft))
check('indent makes children', rows.join() === '12px,36px,36px', rows.join())
await keys('x')
check('goal progress 1/2', (await page.textContent('.progress'))?.includes('1/2'))
await keys('g', 'g', 'z', 'a')
check('fold hides children', (await page.$$('.trow')).length === 1)
await keys('z', 'R', 'j', 'c', 'c')
await type('Book cheap flights')
await keys('Enter')
check('cc replaces title', (await texts('.trow .title'))[1] === 'Book cheap flights')
await keys('u')
check('undo restores title', (await texts('.trow .title'))[1] === 'Book flights')
await keys('Control+r')
check('redo', (await texts('.trow .title'))[1] === 'Book cheap flights')
await keys('G', 'K')
check('K moves up', (await texts('.trow .title')).join('|') === 'Plan trip|Book hotel|Book cheap flights')
await keys('/')
await type('cheap')
await keys('Enter')
check('search moves cursor', (await page.textContent('.trow.cursor .title')) === 'Book cheap flights')
await shot('todo')

// mouse: drag "Book cheap flights" to the root level, below everything
const last = await page.$('.trow:nth-child(3)')
const box = await last.boundingBox()
await page.mouse.move(box.x + 150, box.y + box.height / 2)
await page.mouse.down()
await page.mouse.move(box.x + 120, box.y + box.height / 2 + 4, { steps: 3 })
await page.mouse.move(box.x + 100, box.y + box.height * 0.9, { steps: 5 })
await page.waitForTimeout(50)
await page.mouse.up()
rows = await page.$$eval('.trow', (els) => els.map((e) => e.style.paddingLeft))
check('drag left outdents', rows.join() === '12px,36px,12px', rows.join())

// ---- Agenda -------------------------------------------------------------------------
await keys('3')
check('agenda screen', !!(await page.$('.day-panes')))
await keys('o')
await type('Dentist !nr')
await keys('Enter')
await keys('o')
await page.keyboard.press('ControlOrMeta+a')
await type('14-15:30 Review @-15')
await keys('Enter')
await keys('o')
await page.keyboard.press('ControlOrMeta+a')
await type('9:00 Standup *daily')
await keys('Enter')
check('timed entries in grid', (await texts('.block .block-title')).sort().join('|') === 'Review|Standup')
check('day task in list', (await texts('.day-tasks .irow .title')).join('|') === 'Dentist')
await shot('agenda-day')

// J on a timed entry moves it 15 min; Standup is a series → scope prompt
await page.click('.block:has-text("Review")')
await keys('J')
check('J moves 15 min', (await page.textContent('.block.cursor .time'))?.startsWith('14:15'))
await page.click('.block:has-text("Standup")')
await keys('J')
check('scope prompt for series', !!(await page.$('.scope-prompt')))
await keys('t')
check('this-event override', (await page.textContent('.block:has-text("Standup") .time'))?.startsWith('09:15'))
await keys('l')
check('next day keeps series time', (await page.textContent('.block:has-text("Standup") .time'))?.startsWith('09:00'))
await keys('h')

// drag Review 1h later
const rv = await page.$('.block:has-text("Review")')
const rb = await rv.boundingBox()
await page.mouse.move(rb.x + 20, rb.y + 20)
await page.mouse.down()
await page.mouse.move(rb.x + 20, rb.y + 40, { steps: 3 })
await page.mouse.move(rb.x + 20, rb.y + 20 + 48, { steps: 6 })
await page.waitForTimeout(50)
await page.mouse.up()
check('drag moves entry 1h', (await page.textContent('.block:has-text("Review") .time'))?.startsWith('15:15'))

// `/` on the Agenda continues into other days; `N` searches back
const ahead = new Date(Date.now() + 40 * 86_400_000)
const aheadIso = `${ahead.getFullYear()}-${String(ahead.getMonth() + 1).padStart(2, '0')}-${String(ahead.getDate()).padStart(2, '0')}`
await keys(':')
await type(`goto ${aheadIso}`)
await keys('Enter')
await keys('o')
await page.keyboard.press('ControlOrMeta+a')
await type('Café with Ana')
await keys('Enter', 'Escape')
await keys('t')
const todayTitle = await page.textContent('.screen-head h1')
await keys('/')
await type('cafe ana')
await keys('Enter')
const aheadTitle = await page.textContent('.screen-head h1')
check('/ finds an entry 40 days ahead', aheadTitle !== todayTitle && (await page.textContent('.irow.cursor .title')) === 'Café with Ana', aheadTitle)
await keys('t')
await keys('/')
await type('Review')
await keys('Enter')
check('/ stays on the day when it matches', (await page.textContent('.screen-head h1')) === todayTitle)
await keys(':')
await type(`goto ${aheadIso}`)
await keys('Enter')
await keys('N')
check('N searches back to today', (await page.textContent('.screen-head h1')) === todayTitle && (await page.textContent('.block.cursor .block-title')) === 'Review')
await keys('/')
await type('nothing like this')
await keys('Enter')
check('not found says how far', (await page.textContent('.status-msg'))?.includes('±1 year'), await page.textContent('.status-msg'))
await keys('t')

// every delete asks: only y confirms
const dentist = () => page.$('.day-tasks .irow:has-text("Dentist")')
await page.click('.day-tasks .irow:has-text("Dentist")')
await keys('d', 'd')
check('dd asks first', (await page.textContent('.status-msg'))?.includes('Delete "Dentist"?'), await page.textContent('.status-msg'))
await keys('n')
check('n keeps it', !!(await dentist()))
await keys('d', 'd')
await keys('Enter')
check('Enter keeps it too', !!(await dentist()))
await keys('d', 'd', 'y')
check('y deletes', !(await dentist()))
await keys('u')
check('u brings it back', !!(await dentist()))
await page.click('.block:has-text("Standup")')
await keys('d', 'd')
check('repeating: scope prompt is the question', (await page.textContent('.scope-prompt'))?.includes('Delete repeating "Standup"'))
await keys('Escape')
check('Esc keeps the series', !!(await page.$('.block:has-text("Standup")')))
await keys(':')
await type('set noconfirm')
await keys('Enter')
await page.click('.day-tasks .irow:has-text("Dentist")')
await keys('d', 'd')
check('noconfirm deletes at once', !(await dentist()))
await keys('u')
await keys(':')
await type('set confirm')
await keys('Enter')

// click on an empty grid slot starts an entry there
{
  const grid = await page.$('.grid')
  const gb = await grid.boundingBox()
  const firstHour = parseInt((await page.textContent('.hour-label')) ?? '6', 10)
  await page.mouse.click(gb.x + gb.width - 30, gb.y + (19 - firstHour) * 48 + 30)
  const draft = await page.$eval('.irow.draft input, .irow.draft textarea', (e) => e.value).catch(() => '')
  check('click on grid starts 19:30-20:30', draft === '19:30-20:30 ', JSON.stringify(draft))
  await type('Coffee')
  await keys('Enter')
  check('entry made at 19:30', (await page.textContent('.block:has-text("Coffee") .time'))?.startsWith('19:30'))
  // press and drag draws the box: 21:00 → 22:30 (scroll the grid so that's on screen)
  await page.$eval('.grid-pane', (e) => (e.scrollTop = e.scrollHeight))
  Object.assign(gb, await grid.boundingBox())
  await page.mouse.move(gb.x + gb.width - 30, gb.y + (21 - firstHour) * 48 + 4)
  await page.mouse.down()
  await page.mouse.move(gb.x + gb.width - 30, gb.y + (22 - firstHour) * 48 + 20, { steps: 5 })
  check('drag shows the box', (await page.textContent('.block.ghost .time'))?.startsWith('21:00–22:30'), await page.textContent('.block.ghost .time').catch(() => ''))
  await page.mouse.move(gb.x + gb.width - 30, gb.y + (22 - firstHour) * 48 + 24, { steps: 2 })
  await page.mouse.up()
  const drawn = await page.$eval('.irow.draft input', (e) => e.value).catch(() => '')
  check('drawn box starts 21:00-22:30', drawn === '21:00-22:30 ', JSON.stringify(drawn))
  await type('Gig')
  check('box stays while typing', (await page.textContent('.block.ghost'))?.includes('Gig'), await page.textContent('.block.ghost').catch(() => ''))
  await page.keyboard.press('Control+c')
  check('cancel drops the box', !(await page.$('.block.ghost')))
  await page.click('.tasks-pane', { position: { x: 100, y: 400 } })
  check('click below day tasks starts a day task', !!(await page.$('.irow.draft')))
  await keys('Escape')
  // drawing past the bottom of the pane scrolls it; the box stays within the day
  await page.$eval('.grid-pane', (e) => (e.scrollTop = 0))
  const pb = await (await page.$('.grid-pane')).boundingBox()
  await page.mouse.move(pb.x + pb.width - 30, pb.y + 30)
  await page.mouse.down()
  await page.mouse.move(pb.x + pb.width - 30, pb.y + pb.height + 40, { steps: 8 })
  await page.waitForTimeout(800)
  check('drawing near the edge scrolls', (await page.$eval('.grid-pane', (e) => e.scrollTop)) > 0)
  check('drawn box ends inside the grid', !(await page.textContent('.block.ghost .time'))?.endsWith('23:59'))
  await page.mouse.up()
  await page.keyboard.press('Control+c')
}

await keys('v')
check('week view', (await page.$$('.week-col')).length === 7)
await shot('agenda-week')
await keys('v')

// ---- Habits ------------------------------------------------------------------------
await keys(':')
await type('habit Gym 3/w')
await keys('Enter')
check('habit created', (await page.textContent('.hg-row .title'))?.includes('Gym'))
await keys('x')
check('logged today', (await page.$$('.hg-row .cell.on')).length === 1)
await keys('h', 'x')
const prog = await page.textContent('.hg-row .progress-cell')
check('progress counts', /2\/3|1\/3/.test(prog ?? ''), prog)
await shot('habits')

// ---- Today -------------------------------------------------------------------------
await keys('1')
// Today lists entries (now / next card, later today, earlier collapsed) instead of a grid
{
  const earlierRow = await page.$('.fold-row:has-text("Earlier")')
  const earlier = Number((await earlierRow?.textContent())?.match(/\((\d+)\)/)?.[1] ?? 0)
  const timed = (await page.$$('.now-line-row')).length + (await page.$$('.irow.timed')).length + earlier
  check('today shows entries', timed >= 2 && (await page.$$('.irow:not(.timed)')).length >= 1, `timed ${timed}`)
  check('today has no hour grid', !(await page.$('.grid')))
}
check('today shows habit', (await page.textContent('.habit-chips'))?.includes('Gym'))
{
  const chip = '.habit-chip:has-text("Gym")'
  const before = await page.$eval(chip, (e) => e.classList.contains('logged'))
  await page.click(chip)
  const after = await page.$eval(chip, (e) => e.classList.contains('logged'))
  check('habit chip logs today', before !== after)
  await page.click(chip)
}
await shot('today')

// ---- Shop ----------------------------------------------------------------------------
await keys('5', 'o')
for (const t of ['2 milk #dairy', 'bananas #produce', 'bread']) {
  await type(t)
  await keys('Enter')
}
await keys('Escape')
const shopTitles = () => texts('.srow .title')
check('shop groups by aisle', (await texts('.shop .section')).join('|') === 'Dairy|Produce|OtherOrganize with AI', (await texts('.shop .section')).join('|'))
check('quantity shown', (await page.textContent('.srow:has-text("Milk") .shop-qty')) === '2')
await keys('g', 'g', 'x')
check('x puts it in the cart, cursor stays', (await texts('.srow.done .title')).join() === 'Milk' && (await page.textContent('.srow.cursor .title')) === 'Bananas')
await keys('C')
check('C clears the cart', !(await shopTitles()).includes('Milk'))
await keys('o')
await type('3 mi')
check('bought items are suggested', (await page.textContent('.suggestion.first'))?.startsWith('Milk'))
await keys('Tab', 'Enter', 'Escape')
check('Tab takes the suggestion, keeps typed quantity and aisle', (await page.textContent('.shop .section')) === 'Dairy' && (await page.textContent('.srow:has-text("Milk") .shop-qty')) === '3')
await keys('o')
await type('bread')
await keys('Enter', 'Escape')
check('no duplicates', (await shopTitles()).filter((t) => t === 'Bread').length === 1)
await shot('shop')

// ---- Recipes and meals -----------------------------------------------------------------
const addRecipe = async (title, ingredients, breakfast = false) => {
  await keys('o')
  await type(title)
  await keys('Enter')
  await page.waitForSelector('.panel textarea')
  await page.fill('.panel textarea >> nth=0', ingredients)
  if (breakfast) for (const l of ['Breakfast', 'Lunch', 'Dinner']) await page.click(`.panel .check-label:has-text("${l}")`)
  await keys('Escape')
}
const buying = async (name) => {
  await keys('5')
  const row = `.srow:has(.title:text-is("${name}")) .shop-qty`
  return (await page.$(row)) ? page.textContent(row) : null
}
const cell = async (n) => (await texts('.meal-cell .title'))[n]
await keys('7')
await addRecipe('Lasagne', '250 g, pasta #dry\n200 g mince')
await addRecipe('Porridge', '50 g oats\n1 banana', true)
check('recipes by meal', (await texts('.shop .section, .recipe-row .title')).join('|') === 'Breakfast|Porridge|Lunch|Lasagne|Dinner|Lasagne', (await texts('.shop .section, .recipe-row .title')).join('|'))
await keys('g', 'g', 'j', 'j')
check('the cursor moves over each row', (await page.$$eval('.recipe-row', (els) => els.map((e) => e.classList.contains('cursor')).join())) === 'false,false,true')
const lanes = await page.$$eval('.recipe-lane', (els) => els.map((e) => e.getBoundingClientRect()).map(({ left, top }) => ({ left, top })))
check('a lane per meal, side by side', lanes.length === 3 && lanes.every((l, i) => l.top === lanes[0].top && (!i || l.left > lanes[i - 1].left)), JSON.stringify(lanes))
const lane = () => page.$eval('.recipe-lane:has(.recipe-row.cursor) .section', (e) => e.textContent)
const visited = []
await keys('g', 'g')
for (const k of ['l', 'l', 'l', 'h', 'h']) {
  await keys(k)
  visited.push(await lane())
}
check('h and l move between lanes', visited.join() === 'Lunch,Dinner,Dinner,Lunch,Breakfast', visited.join())
await keys('c', 'c')
const note = await page.$eval('.recipe-row:has(.inline-edit) .shop-qty', (e) => getComputedStyle(e).display)
check('the note makes room for the name being edited', note === 'none', note)
await keys('Control+c')
await shot('recipes')
await keys('6')
const before6 = await texts('.meal-cell .title')
check('the plan starts empty', before6.every((t) => t === '—'))
await keys('g', 'n', 'Enter')
const filled = await texts('.meal-cell .title')
check('generate: at most 3 of each', filled.filter((t) => t === 'Lasagne').length === 3 && filled.filter((t) => t === 'Porridge').length === 3)
check('what is missing is shown', (await page.textContent('.status-msg'))?.includes('11 breakfasts'), (await page.textContent('.status-msg')) ?? '')
check('ingredients of both weeks on the list', (await buying('Pasta')) === '750 g' && (await buying('Oats')) === '150 g')
await keys('6')
await shot('meals')
// today: dinner is cooked, the day after's lunch is leftovers, its dinner is out
await keys('t', 'l', 'l', 'Enter')
await page.waitForSelector('.meal-panel')
const offered = await texts('.recipe-choices:not([hidden]) .suggestion')
check('only recipes for this meal are offered', offered.length === 1 && offered[0].startsWith('Lasagne'), offered.join('|'))
const planned2 = await cell(2)
await type('porr')
const nothing = (await texts('.recipe-choices:not([hidden])')).join('|')
check('searching finds no recipe for another meal', nothing.startsWith('No recipe for this meal found.'), nothing)
await keys('Enter')
check('Enter with nothing found changes nothing', !!(await page.$('.meal-panel')) && (await cell(2)) === planned2)
await page.fill('.meal-panel input[placeholder^="Search recipes"]', '')
await type('lasa')
await keys('Enter')
check('picking a recipe', (await cell(2)) === 'Lasagne')
await keys('j', 'h', 'e')
// more than one meal to take leftovers from: the newest is first
if (await page.$('.meal-panel')) await keys('Enter')
check('leftovers', (await cell(4)) === 'Leftovers: Lasagne' && (await page.textContent('.meal-doses')) === '2 doses')
await keys('l', '-')
await type('Pizza')
await keys('Enter')
check('not cooking', (await cell(5)) === 'Pizza')
check('two more doses to buy', (await buying('Pasta')) === '1.25 kg', (await buying('Pasta')) ?? '')
await keys('6', 'k', 'Enter')
await page.waitForSelector('.recipe-view')
check('the meal shows amounts for its doses', (await page.textContent('.recipe-view li')) === '500 g, Pasta')
await shot('meal')
await keys('Escape', 'd', 'd')
check('emptied meal comes off the list', (await cell(2)) === '—' && (await buying('Pasta')) !== '1.25 kg')
await keys('u')
check('undo puts both back', (await buying('Pasta')) === '1.25 kg')
await keys('1')
check('today shows its meals', (await texts('.meal-today .title')).includes('Lasagne'))

// ---- At home ------------------------------------------------------------------------------
const atHome = async (name) => {
  await keys('8')
  const row = `.srow:has(.title:text-is("${name}")) .shop-qty`
  return (await page.$(row)) ? page.textContent(row) : null
}
const onShop = async (name) => {
  await keys('5', 'g', 'g')
  for (let i = 0; i < 20 && (await page.textContent('.srow.cursor .title')) !== name; i++) await keys('j')
}
await onShop('Pasta')
await keys('p')
await type('1kg')
await keys('Enter')
check('whole packs, with what is needed', (await page.textContent('.srow.cursor .shop-qty'))?.replace(/\s+/g, ' ').trim() === 'need 1.25 kg2 kg', (await page.textContent('.srow.cursor .shop-qty')) ?? '')
await keys('x', 'C')
check('bought: off the list and at home', (await buying('Pasta')) === null && (await atHome('Pasta'))?.endsWith('2 kg'), (await atHome('Pasta')) ?? '')
await shot('home')
await keys('1')
await page.click('.meal-today:has-text("Lasagne") .check')
await keys('Enter')
check('cooked takes both doses out', (await atHome('Pasta'))?.endsWith('1.5 kg'), (await atHome('Pasta')) ?? '')
check('and nothing new to buy', (await buying('Pasta')) === null)
await keys('6', 't', 'l', 'l', 'x')
check('unticking puts them back', (await atHome('Pasta'))?.endsWith('2 kg'), (await atHome('Pasta')) ?? '')
await keys('d', 'd')
check('gone: back on the list', (await atHome('Pasta')) === null && (await buying('Pasta'))?.endsWith('2 kg'), (await buying('Pasta')) ?? '')
await onShop('Mince')
await keys('d', 'd', 'y')
check('have it already', (await buying('Mince')) === null && (await atHome('Mince'))?.endsWith('1 kg'), (await atHome('Mince')) ?? '')
await keys('o')
await type('salt')
await keys('Enter', 'Escape')
check('added by hand, no amount', (await atHome('Salt'))?.trim() === 'some')

// ---- Leftovers ------------------------------------------------------------------------------
const tidy = (s) => (s ?? '').replace(/\s+/g, ' ').trim()
const leftRow = async () => {
  await keys('8')
  return (await page.$('.left-row')) ? tidy(await page.textContent('.left-row .shop-qty')) : null
}
const minceFor = async () => tidy(await atHome('Mince'))
await keys('6', 't', 'l', 'l', 'x')
await page.keyboard.press('ControlOrMeta+a')
await type('4')
await keys('Enter')
check('cooked 4 doses: leftovers at home', /in 1 meal ?4 doses$/.test((await leftRow()) ?? ''), (await leftRow()) ?? '')
check('4 doses of mince are gone', (await minceFor()).endsWith('200 g'), await minceFor())
await keys('8', 'g', 'g', 'Enter')
await page.waitForSelector('.doses-field')
await shot('leftovers')
const place = '.recipe-choices button:has-text("empty")'
const free = await page.$$eval(place, (els) => els.length)
const firstMain = await page.$$eval(place, (els) => els.map((e) => e.textContent).find((t) => !t.includes('Breakfast')).replace('empty', ''))
await keys('Enter')
check('added to the first empty lunch or dinner', (await page.$$eval(place, (els) => els.length)) === free - 1 && (await texts('.recipe-choices button.active')).some((t) => t.startsWith(firstMain)), firstMain)
await page.fill('.doses-field input', '3')
await page.keyboard.press('Tab')
await keys('Escape')
check('fewer doses: the difference is back', (await minceFor()).endsWith('400 g'), await minceFor())
check('in both meals', /in 2 meals ?3 doses$/.test((await leftRow()) ?? ''), (await leftRow()) ?? '')
await keys('6', 't')
const withLeft = (await texts('.meal-cell .title')).filter((t) => t === 'Leftovers: Lasagne').length
await keys('8', 'g', 'g', 'd', 'd')
check('finished: off the list', (await leftRow()) === null, (await leftRow()) ?? '')
await keys('6', 't')
const without = (await texts('.meal-cell .title')).filter((t) => t === 'Leftovers: Lasagne').length
check('and coming meals are empty', withLeft === 2 && without < withLeft, `${withLeft} → ${without}`)
await keys('u')
check('undo brings them back', /in 2 meals/.test((await leftRow()) ?? ''), (await leftRow()) ?? '')

// ---- Reminders: an entry that started 2 min ago with "@0" fires right away ------
await keys(':')
await type('notify on')
await keys('Enter')
await keys('3', 't', 'o')
const past = new Date(Date.now() - 2 * 60_000)
const hhmm = `${String(past.getHours()).padStart(2, '0')}:${String(past.getMinutes()).padStart(2, '0')}`
await page.keyboard.press('ControlOrMeta+a')
await type(`${hhmm} Call mom @0`)
await keys('Enter')
await page.waitForTimeout(300)
const shown = await page.evaluate(() => window.__shown)
check('in-tab reminder shown', shown.length === 1 && shown[0].title === 'Call mom', JSON.stringify(shown))
await page.reload()
await page.waitForSelector('.app')
await page.waitForTimeout(300)
check('not shown again after reload', (await page.evaluate(() => window.__shown.length)) === 0)
await keys('1')

await keys('?')
check('cheatsheet opens', !!(await page.$('.cheatsheet')))
await keys('Escape')
check('cheatsheet closes', !(await page.$('.cheatsheet')))

// persistence: reload and check data survived
await page.waitForTimeout(100)
await page.reload()
await page.waitForSelector('.app')
await keys('2')
await page.waitForTimeout(100)
check('persisted after reload', (await page.$$('.trow')).length === 3)

// ---- Tidying the shopping list (a made-up sync worker answers for the AI) ---------------------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(String(e)))
  const asked = []
  let reply = {}
  let status = 200
  await p.route('https://worker.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const body = route.request().postDataJSON()
    if (path === '/sync') return route.fulfill({ json: { cursor: 0, changes: [], more: false, serverTime: Date.now() } })
    asked.push({ path, body })
    await route.fulfill({ status, json: typeof reply === 'function' ? reply(body) : reply })
  })
  const press = async (...ks) => {
    for (const k of ks) await p.keyboard.press(k)
  }
  const list = () => p.$$eval('.srow', (els) => els.map((e) => [e.querySelector('.title').textContent, e.querySelector('.shop-qty').textContent].join(' ').trim()).sort().join('|'))
  const said = (text) => p.waitForFunction((t) => document.querySelector('.status-msg')?.textContent.includes(t), text, { timeout: 5000 }).then(() => true, () => false)
  await p.goto(url)
  await p.waitForSelector('.app')
  await press('5', 'o')
  for (const t of ['2 onion', 'milk #dairy', '3 tomato', '400 g tomatoes', '2 cups flour']) {
    await p.keyboard.type(t)
    await press('Enter')
  }
  await press('Escape')
  await p.click('.head-link:text("Organize with AI")')
  check('without sync it says so', await said('Set up sync first'))
  await p.evaluate(() => {
    localStorage.setItem('planner.serverUrl', '"https://worker.test"')
    localStorage.setItem('planner.syncToken', '"t"')
  })
  await p.waitForTimeout(200)
  await p.reload()
  await p.waitForSelector('.srow')
  reply = (b) => ({ aisles: b.items.map((t) => ({ Flour: 'Pantry', Xyzzy: null })[t] ?? 'Produce') })
  await p.click('.head-link:text("Organize with AI")')
  check('organize: one step, says how many', await said('Organized 4 items'))
  const sections = () => p.$$eval('.shop .section', (els) => els.map((e) => e.textContent.trim()).join('|'))
  check('organize: into aisles, and the button is gone', (await sections()) === 'Dairy|Pantry|Produce', await sections())
  check('organize: asks only for names without an aisle', JSON.stringify(asked.at(-1).body) === JSON.stringify({ items: ['Onion', 'Tomato', 'Tomatoes', 'Flour'], aisles: ['Dairy'] }), JSON.stringify(asked.at(-1)))
  await press('u')
  check('organize: undone in one go', (await sections()).startsWith('Dairy|Other'), await sections())

  // a second onion line can't be typed: the amount is set
  await p.click('.srow:has(.title:text-is("Onion"))')
  await press('q')
  await press('ControlOrMeta+a')
  await p.keyboard.type('2 + 500 g')
  await press('Enter')
  reply = (b) => {
    const at = (t) => b.items.findIndex((x) => x.title === t)
    const sizes = b.items.map(() => null)
    sizes[at('Onion')] = { base: 'g', unit: '', each: { '': 125 }, pack: '' }
    sizes[at('Tomatoes')] = { base: 'g', unit: '', each: { '': 100 }, pack: '' }
    sizes[at('Flour')] = { base: 'g', unit: 'g', each: { cup: 125 }, pack: '1 kg' }
    return { sizes, merge: [[at('Tomatoes'), at('Tomato')]] }
  }
  await p.click('.head-link:text("Review list")')
  await p.waitForSelector('.review-panel')
  const lines = () => p.$$eval('.review-line .check-label', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join('|'))
  check('review: what it suggests', (await lines()) === 'Tomatoes (400 g) + Tomato (3) → Tomatoes 7|Onion2 + 500 g → 6|Flour2 cup → 250 g', await lines())
  if (shots) await p.screenshot({ path: `${shots}/review.png` })
  const before = await list()
  await press('Escape')
  check('review: cancel changes nothing', (await list()) === before && !(await p.$('.review-panel')))
  await p.click('.head-link:text("Review list")')
  await p.waitForSelector('.review-panel')
  const onionSizes = p.locator('.review-line:has-text("Onion") input:not([type=checkbox])')
  await onionSizes.fill('one = lots')
  check('review: unreadable sizes block Apply', await p.locator('.review-panel .primary').isDisabled())
  await onionSizes.fill('1 = 100 g')
  check('review: a corrected size counts at once', (await lines()).includes('Onion2 + 500 g → 7'), await lines())
  await p.selectOption('.review-line select', { label: 'Tomato' })
  await p.click('.review-line:has-text("Flour") input[type=checkbox]')
  await p.click('.review-panel .primary')
  check('review: applies what is ticked', (await said('Applied 2 changes')) && (await list()) === 'Flour 2 cup|Milk|Onion 7|Tomato 7', await list())
  await press('o')
  await p.keyboard.type('2 tomatoes')
  await press('Enter', 'Escape')
  check('the other name means the kept item', (await list()).includes('Tomato 2') && !(await list()).includes('Tomatoes'), await list())
  await p.hover('.srow:has(.title:text-is("Tomato"))')
  await p.click('.srow:has(.title:text-is("Tomato")) .row-menu-btn')
  await p.click('button:has-text("Separate Tomatoes")')
  check('separate', await said('Tomatoes is an item of its own again'))
  await press('o')
  await p.keyboard.type('1 tomatoes')
  await press('Enter', 'Escape')
  check('separated: two items again', (await list()).includes('Tomatoes 1'), await list())
  for (const [code, text] of [[429, 'limit is used up'], [404, 'needs updating'], [502, "didn't answer"]]) {
    status = code
    await press(':')
    await p.keyboard.type('review')
    await press('Enter')
    check(`says why it can't: ${code}`, await said(text))
  }
  await ctx.close()
}

check('no console errors', errors.length === 0, errors.join(' | '))
await browser.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
