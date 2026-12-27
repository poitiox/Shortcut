const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { context } = require('esbuild')

let browser, server, url
before(async () => {
  server = await context({})
  const { port } = await server.serve({ host: '127.0.0.1', port: 0, servedir: 'dist' })
  url = 'http://127.0.0.1:' + port
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
})
after(async () => {
  await browser?.close()
  await server?.dispose()
})

async function open(t, width = 390) {
  const page = await browser.newPage({ viewport: { width, height: 844 } })
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  return page
}

const directory = '**/api/places.json'
const status = (page) => page.locator('#directory-status')
const query = (page, text) => page.locator('#q').fill(text)
const panel = (page) => page.locator('#panel')
const act = (page, action) =>
  page
    .locator('[data-a="' + action + '"]:visible')
    .first()
    .click()

test('The deployed catalog serves real places and the app displays a new API result', async (t) => {
  const page = await open(t)
  const response = await page.request.get(url + '/api/places.json')
  assert.equal(response.status(), 200)
  const records = await response.json()
  assert.deepEqual(records, require('../data/map.js').places)
  await page.route(directory, (route) =>
    route.fulfill({ json: [['测试咖啡店', 215, 655, 'food', '仅接口可见']] }),
  )
  await page.goto(url)
  await query(page, 'Manner')
  await status(page)
    .getByText(/已更新/)
    .waitFor()
  assert.doesNotMatch(await panel(page).innerText(), /Manner Coffee/)
  await query(page, '测试咖啡店')
  await panel(page).getByText('测试咖啡店', { exact: false }).first().waitFor()
  await page.keyboard.press('Enter')
  await act(page, 'plan')
  assert.match(await panel(page).innerText(), /预计/)
})

test('Failed requests keep offline search usable and retry without losing the query', async (t) => {
  const page = await open(t, 1120)
  let calls = 0
  await page.route(directory, (route) =>
    ++calls === 1 ? route.fulfill({ status: 503 }) : route.continue(),
  )
  await page.goto(url)
  await query(page, 'Manner')
  await panel(page)
    .getByText(/Manner Coffee/)
    .first()
    .waitFor()
  await status(page).getByText('重试').click()
  await status(page)
    .getByText(/已更新/)
    .waitFor()
  assert.equal(await page.locator('#q').inputValue(), 'Manner')
  assert.match(await panel(page).innerText(), /Manner Coffee/)
  assert.equal(calls, 2)
})

test('Empty and malformed catalogs keep local results and reject unsafe markup', async (t) => {
  const page = await open(t)
  for (const [json, reason] of [
    [[], /目录为空/],
    [[['<b>虚假地点</b>', 1, 1, 'food', '']], /格式异常/],
  ]) {
    await page.route(directory, (route) => route.fulfill({ json }), { times: 1 })
    await page.goto(url)
    await query(page, '清华研究院')
    await status(page).getByText(reason).waitFor()
    assert.match(await panel(page).innerText(), /深圳清华大学研究院/)
    assert.doesNotMatch(await panel(page).innerText(), /虚假地点/)
  }
})

test('Station and door-to-door times stay distinct through directions and reversal', async (t) => {
  const page = await open(t, 1120)
  await page.goto(url)
  for (const [place, action] of [
    ['深大南站', 'start'],
    ['中山公园站', 'plan'],
  ]) {
    await query(page, place)
    await page.keyboard.press('Enter')
    await act(page, action)
  }
  const active = page.locator('.options button[aria-pressed="true"]')
  assert.match(await active.innerText(), /站间[\s\S]*20\.5 分/)
  await act(page, 'steps')
  assert.equal(await page.locator('[data-a=steps]').getAttribute('aria-expanded'), 'true')
  assert.match(await page.locator('#steps').innerText(), /南油站换乘 12 号线/)
  await act(page, 'm1')
  assert.match(await panel(page).innerText(), /候车 6 分/)
  await act(page, 'reverse')
  assert.match(await panel(page).innerText(), /从 中山公园站 出发[\s\S]*12 号线 → 9 号线/)
})

test('Dining filters keep markers and results aligned through invalid input and routing', async (t) => {
  const page = await open(t)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  await act(page, 'loc')
  await act(page, 'reach')
  await page.locator('#radius').fill('30')
  await act(page, 'walk')
  await act(page, 'near')
  const list = page.locator('#list')
  assert.ok((await page.locator('.poi:visible:not([data-place="0"])').count()) > 0)
  assert.match(await list.innerText(), /南校区餐厅 · 40 分钟/)
  await page.locator('#budget').fill('39')
  assert.doesNotMatch(await list.innerText(), /南校区餐厅/)
  await page.locator('#stay').fill('-1')
  assert.match(await list.innerText(), /请输入整数分钟/)
  assert.equal(await page.locator('.poi:visible:not([data-place="0"])').count(), 0)
  await page.locator('#stay').fill('20')
  await list
    .getByText(/星巴克 · /)
    .first()
    .click()
  await act(page, 'plan')
  assert.match(await panel(page).innerText(), /星巴克[\s\S]*预计 \d+ 分钟/)
})

test('Retry replaces outdated directory results and shows the loading state', async (t) => {
  const page = await open(t)
  let resume
  const pending = new Promise((resolve) => {
    resume = resolve
  })
  let calls = 0
  await page.route(directory, async (route) => {
    if (++calls === 1) return route.fulfill({ status: 503 })
    await pending
    return route.fulfill({ json: [['新店', 283, 613, 'food', '新目录']] })
  })
  await page.goto(url)
  await query(page, 'Manner')
  await panel(page)
    .getByText(/Manner Coffee/)
    .first()
    .click()
  await page.keyboard.press('Escape')
  await query(page, 'Manner')
  await status(page).getByText('重试').click()
  try {
    assert.match(await status(page).innerText(), /正在更新/)
  } finally {
    resume()
  }
  await status(page)
    .getByText(/已更新/)
    .waitFor()
  assert.doesNotMatch(await panel(page).innerText(), /Manner Coffee/)
  await query(page, '新店')
  assert.match(await panel(page).innerText(), /新目录/)
})
test('Walking-only exploration carries through to the selected destination', async (t) => {
  const page = await open(t)
  await page.goto(url)
  await act(page, 'loc')
  await act(page, 'reach')
  await act(page, 'walk')
  await page.locator('#radius').fill('60')
  await page.locator('#hits .row').filter({ hasText: '高新南站' }).first().click()
  await act(page, 'plan')
  assert.match(await panel(page).innerText(), /预计 \d+ 分钟 · 步行/)
  await act(page, 'swap')
  await query(page, '致信楼')
  await page.keyboard.press('Enter')
  await act(page, 'start')
  assert.match(await panel(page).innerText(), /从 致信楼 出发[\s\S]*预计 \d+ 分钟 · 步行/)
})

test('Damaged local track data warns without breaking map navigation or overwriting storage', async (t) => {
  const page = await open(t)
  for (const broken of [
    '{}',
    '{',
    '{"records":[],"reviews":{"x":{"status":"已开放","pts":[null]}}}',
  ]) {
    await page.goto(url)
    await page.evaluate((value) => localStorage.setItem('shortcut.tracks.v1', value), broken)
    await page.reload()
    await act(page, 'loc')
    await act(page, 'review')
    assert.match(await panel(page).innerText(), /本机轨迹数据异常/)
    assert.equal(await page.evaluate(() => localStorage.getItem('shortcut.tracks.v1')), broken)
    await query(page, '清华研究院')
    await page.keyboard.press('Enter')
    await act(page, 'plan')
    assert.match(await panel(page).innerText(), /807 米/)
  }
})
test('Legacy records without reviews remain available after reload', async (t) => {
  const page = await open(t)
  await page.goto(url)
  await page.evaluate(() =>
    localStorage.setItem(
      'shortcut.tracks.v1',
      JSON.stringify({
        records: [
          {
            id: 'old-1',
            pts: [
              [100, 600],
              [100, 630],
              [100, 660],
              [100, 690],
            ],
          },
          {
            id: 'long-recording',
            pts: Array.from({ length: 3001 }, (_, i) => [350 + (i % 500), 500 + (i % 30)]),
          },
        ],
      }),
    ),
  )
  await page.reload()
  await act(page, 'loc')
  await act(page, 'review')
  assert.match(await panel(page).innerText(), /1 次/)
  assert.equal(await panel(page).locator('.row').count(), 2)
  assert.doesNotMatch(await panel(page).innerText(), /本机轨迹数据异常/)
})

test('An open review with identical endpoints cannot appear as a usable path', async (t) => {
  const page = await open(t)
  const raw = JSON.stringify({
    records: [],
    reviews: { old: { status: '已开放', note: '测试路径', pts: Array(4).fill([100, 600]) } },
  })
  await page.addInitScript((value) => localStorage.setItem('shortcut.tracks.v1', value), raw)
  await page.goto(url)
  await act(page, 'loc')
  await act(page, 'review')
  assert.doesNotMatch(await panel(page).innerText(), /已开放/)
  assert.match(await panel(page).innerText(), /无法接入/)
  assert.equal(await page.evaluate(() => localStorage.getItem('shortcut.tracks.v1')), raw)
})

test('At 320px unavailable geolocation offers a manual origin without horizontal overflow', async (t) => {
  const page = await open(t, 320)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'geolocation', { value: undefined }),
  )
  await page.goto(url)
  await act(page, 'loc')
  await act(page, 'gps')
  assert.match(await panel(page).innerText(), /无法定位/)
  await panel(page).getByText('手动选点').click()
  await query(page, '致信楼')
  await page.keyboard.press('Enter')
  await act(page, 'start')
  assert.match(await panel(page).innerText(), /致信楼/)
  assert.ok(await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth))
})
