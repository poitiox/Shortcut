const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const { test, before, after } = require('node:test')
const { bounds } = require('../data/map.js')
let browser
before(async () => {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
})
after(() => browser.close())

async function open(t, width = 1120, hasTouch = width < 700) {
  const p = await browser.newPage({ viewport: { width, height: 844 }, hasTouch })
  t.after(() => p.close())
  p.setDefaultTimeout(4500)
  await p.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href)
  await p.waitForSelector('[data-place="0"]')
  return p
}
const view = (p) => p.locator('#world').getAttribute('transform')
const zoom = (p) => p.locator('#world').evaluate((world) => world.getScreenCTM().a)

async function touchInput(p, y) {
  const session = await p.context().newCDPSession(p)
  return (type, xs) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x, y, id })),
    })
}

async function animationFrames(p, action) {
  const log = await p.evaluateHandle(() => {
    const world = document.querySelector('#world')
    const circle = world.querySelector('[data-place="0"] circle')
    const frames = []
    function sample() {
      const { a, e, f } = world.getScreenCTM()
      frames.push({ a, e, f, width: circle.getBoundingClientRect().width, at: performance.now() })
    }
    sample()
    new MutationObserver(sample).observe(world, { attributeFilter: ['transform'] })
    return frames
  })
  await action()
  await p.waitForFunction(
    (frames) => frames.length > 1 && performance.now() - frames.at(-1).at > 150,
    log,
  )
  return log.jsonValue()
}

async function wheelFrames(p, deltas) {
  const log = await p.evaluateHandle(() => {
    const samples = []
    const world = document.querySelector('#world')
    const terrain = document.querySelector('#terrain')
    const ctx = terrain.getContext('2d')
    const fill = ctx.fillRect.bind(ctx)
    let draws = 0
    ctx.fillRect = (...args) => {
      draws++
      return fill(...args)
    }
    document.querySelector('#map').addEventListener('wheel', () => {
      const before = draws
      requestAnimationFrame(() => {
        const rendered = ctx.getTransform().a / devicePixelRatio
        samples.push([world.getScreenCTM().a, rendered, draws - before, terrain.style.transform])
      })
    })
    return samples
  })
  for (const delta of deltas) await p.mouse.wheel(0, delta)
  await p.waitForFunction(([samples, count]) => samples.length === count, [log, deltas.length])
  return log.jsonValue()
}

test('The + and - keys zoom in and restore the initial scale without opening a panel', async (t) => {
  const page = await open(t)
  await page.locator('#map').focus()
  const initial = await zoom(page)
  await page.keyboard.press('+')
  assert.ok((await zoom(page)) > initial)
  assert.equal(await page.isVisible('#panel'), false)
  await page.keyboard.press('-')
  assert.ok(Math.abs((await zoom(page)) - initial) < 0.001)
  assert.equal(await page.isVisible('#panel'), false)
})
const action = (p, a) =>
  p
    .locator('[data-a="' + a + '"]:visible')
    .first()
    .click()
for (const width of [390, 1120]) {
  test('地标详情和关闭保持视野 ' + width, async (t) => {
    const p = await open(t, width)
    const original = await view(p)
    const marker = p.locator('[data-place="0"] circle').last()
    if (width < 700) await marker.tap()
    else await marker.click()
    await p.waitForSelector('[data-a="plan"]')
    await p.waitForTimeout(420)
    assert.equal(await view(p), original)
    await p.keyboard.press('Escape')
    assert.equal(await view(p), original)
  })
}
test('单击落点，设为起点后规划至地标', async (t) => {
  const p = await open(t)
  const original = await view(p)
  await p.mouse.click(620, 320)
  await p.getByText('地图选点 1').first().waitFor()
  assert.equal(await view(p), original)
  const pin = p.locator('.poi').filter({ hasText: '地图选点 1' })
  const box = await pin.locator('circle').first().boundingBox()
  assert.ok(Math.abs(box.x + box.width / 2 - 620) < 1)
  await action(p, 'start')
  assert.equal(await view(p), original)
  await p.fill('#q', '清华研究院')
  await p.keyboard.press('Enter')
  await action(p, 'plan')
  assert.match(await p.innerText('#panel'), /从 地图选点 1 出发[\s\S]*步行 \d+ 米/)
})
test('滚轮围绕光标连续缩放，拖动不落点', async (t) => {
  const p = await open(t)
  await p.mouse.move(600, 300)
  const frames = await animationFrames(p, () => p.mouse.wheel(0, -240))
  assert.ok(new Set(frames.map((f) => f.a)).size > 2)
  const x = (600 - frames[0].e) / frames[0].a
  const y = (300 - frames[0].f) / frames[0].a
  for (const { a, e, f } of frames)
    assert.ok(Math.abs((600 - e) / a - x) + Math.abs((300 - f) / a - y) < 0.01)
  await p.mouse.move(505, 405)
  await p.mouse.down()
  await p.mouse.move(615, 505)
  await p.mouse.up()
  await p.waitForTimeout(300)
  assert.equal(await p.isVisible('#panel'), false)
})

test('双击只缩放，单击可中断动画', async (t) => {
  const p = await open(t)
  const original = await view(p)
  await p.mouse.dblclick(620, 320)
  await p.waitForTimeout(450)
  assert.notEqual(await view(p), original)
  assert.equal(await p.isVisible('#panel'), false)
  await p.mouse.wheel(0, -260)
  await p.waitForTimeout(65)
  await p.mouse.click(620, 320)
  const stopped = await view(p)
  await p.waitForTimeout(400)
  assert.equal(await view(p), stopped)
  assert.match(await p.innerText('#panel'), /地图选点 1/)
})
test('触屏连续改选只保留当前临时标记，起点另存', async (t) => {
  const p = await open(t, 390)
  const initial = await view(p)
  const choose = async (n) => {
    const [x, y] = await p.evaluate((n) => {
      for (let y = 660; y > 420; y -= 20)
        for (let x = n % 2 ? 60 : 250; x < (n % 2 ? 160 : 340); x += 20)
          if (
            [-18, 0, 18].every((a) =>
              [-18, 0, 18].every((b) => document.elementFromPoint(x + a, y + b).id === 'map'),
            )
          )
            return [x, y]
    }, n)
    await p.touchscreen.tap(x, y)
    await p
      .locator('#panel h2')
      .filter({ hasText: '地图选点 ' + n })
      .waitFor()
    assert.equal(await view(p), initial)
    assert.ok(
      await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.poi'), [x, y]),
    )
  }
  await choose(1)
  await action(p, 'start')
  await p.keyboard.press('Escape')
  await choose(2)
  await choose(3)
  await action(p, 'start')
  await p.keyboard.press('Escape')
  await choose(4)
  await p.fill('#q', '地图选点')
  const pins = await p
    .locator('#panel .row span')
    .evaluateAll((rows) => rows.map((el) => el.firstChild.textContent))
  assert.deepEqual(pins.sort(), ['地图选点 3', '地图选点 4'])
})

test('双指捏合跟随中点，松开不弹详情', async (t) => {
  const p = await open(t, 390)
  const touch = await touchInput(p, 400)
  const position = () =>
    p.evaluate(() => {
      const m = document.querySelector('#world').getScreenCTM()
      return [m.a, (190 - m.e) / m.a, (400 - m.f) / m.a]
    })
  const before = await position()
  await touch('touchStart', [130, 250])
  await touch('touchMove', [100, 280])
  await touch('touchEnd', [])
  await p.waitForTimeout(320)
  const after = await position()
  assert.ok(Math.abs(after[0] / before[0] - 1.5) < 0.01)
  assert.ok(Math.hypot(after[1] - before[1], after[2] - before[2]) < 1)
  assert.equal(await p.isVisible('#panel'), false)
})
test('手动终点支持反向规划，路线总览逐帧过渡', async (t) => {
  const p = await open(t)
  await p.mouse.click(620, 320)
  await p.locator('#panel h2').filter({ hasText: '地图选点' }).waitFor()
  const frames = await animationFrames(p, () => action(p, 'plan'))
  assert.ok(new Set(frames.map(({ a, e, f }) => [a, e, f].join())).size > 2)
  await action(p, 'reverse')
  assert.match(await p.innerText('#panel'), /从 地图选点 1 出发[\s\S]*致腾楼/)
})

test('同层级持续缩小和放大时，底图每帧按当前比例重绘', async (t) => {
  const p = await open(t)
  await p.mouse.move(900, 300)
  const samples = await wheelFrames(p, [...Array(7).fill(32), ...Array(7).fill(-32)])
  assert.ok(samples[6][0] < samples[0][0] && samples.at(-1)[0] > samples[6][0])
  assert.ok(
    samples.every(
      ([scale, rendered, fills, transform]) =>
        Math.abs(scale - rendered) < 1e-6 && fills > 0 && !transform,
    ),
    JSON.stringify(samples.slice(0, 3)),
  )
})

test('拖动复用底图，停手后底图与标记对齐', async (t) => {
  const p = await open(t)
  const pos = () => p.locator('[data-place="0"] circle').last().boundingBox()
  const before = await pos()
  await p.mouse.move(650, 350)
  await p.mouse.down()
  await p.mouse.move(710, 385, { steps: 8 })
  const during = await pos()
  await p.mouse.up()
  await p.waitForTimeout(300)
  const after = await pos()
  assert.ok(Math.abs(during.x - before.x - 60) < 1)
  assert.ok(Math.abs(after.y - before.y - 35) < 1)
  assert.equal(await p.locator('#terrain').evaluate((el) => el.style.transform), '')
})
test('站间查询单独显示上车至到站耗时和联程耗时', async (t) => {
  const p = await open(t)
  for (const [name, op] of [
    ['红树湾南站', 'start'],
    ['后海站', 'plan'],
  ]) {
    await p.fill('#q', name)
    await p.keyboard.press('Enter')
    await action(p, op)
  }
  assert.match(await p.innerText('#panel'), /站间乘车 4.5 分钟/)
  await action(p, 'steps')
  assert.match(await p.innerText('#steps'), /后海站 · 4.5 分钟/)
  await action(p, 'm1')
  assert.match(await p.innerText('#panel'), /候车 3 分/)
})

test('长距离拖动跨越多个窗口边界，地标常驻且不打断手势重画', async (t) => {
  const p = await open(t)
  const snapshot = await p.evaluateHandle(() => {
    const layer = document.querySelector('#world')
    const markers = [...layer.querySelectorAll('[data-place]')]
    const ctx = document.querySelector('#terrain').getContext('2d')
    const fill = ctx.fillRect.bind(ctx)
    let fills = 0
    ctx.fillRect = (...args) => {
      fills++
      return fill(...args)
    }
    return () => ({
      x: layer.getScreenCTM().e,
      count: layer.querySelectorAll('[data-place]').length,
      same: markers.every((node) => node.parentNode === layer),
      fills,
    })
  })
  const read = () => snapshot.evaluate((measure) => measure())
  const initial = await read()
  // The offline fixture includes one unverified address without a map marker.
  assert.equal(initial.count, 792)
  await p.mouse.move(980, 400)
  await p.mouse.down()
  for (const x of [180, 980]) {
    await p.mouse.move(x, 400, { steps: 20 })
    const report = await read()
    assert.equal(Math.round(report.x - initial.x), x - 980)
    assert.equal(report.count, initial.count)
    assert.ok(report.same)
    assert.equal(report.fills, 0)
  }
  await p.mouse.up()
})
test('图标随地图连续缩放，停手后不回弹', async (t) => {
  const p = await open(t)
  const frames = await animationFrames(p, () => p.mouse.dblclick(620, 320))
  const sizes = frames.map((frame) => frame.width)
  await p.waitForTimeout(240)
  const marker = p.locator('[data-place="0"] circle').first()
  sizes.push((await marker.boundingBox()).width)
  assert.ok(sizes.at(-1) > sizes[0] * 1.2)
  assert.ok(new Set(sizes).size > 3)
  assert.ok(sizes.every((v, i) => !i || v >= sizes[i - 1] - 0.1))
  assert.ok(Math.abs(sizes.at(-2) - sizes.at(-1)) < 0.1)
})
test('连续滚轮输入期间逐帧响应，无需等到停手', async (t) => {
  const p = await open(t)
  await p.mouse.move(510, 410)
  const samples = await wheelFrames(p, Array(20).fill(-12))
  const frames = samples.map(([scale]) => scale)
  assert.ok(new Set(frames).size >= 16)
  assert.ok(frames.at(-1) > frames[0] * 1.15)
})

test('缩放跨级时在松手前补画小路和绿地，平移不触发重画', async (t) => {
  const p = await open(t, 1120, true)
  const touch = await touchInput(p, 422)
  const initial = await zoom(p)
  const counts = await p.evaluateHandle(() => {
    const ctx = document.querySelector('#terrain').getContext('2d')
    const fill = ctx.fill.bind(ctx)
    const stroke = ctx.stroke.bind(ctx)
    const totals = { greens: 0, paths: 0 }
    ctx.fill = (...args) => {
      if (ctx.fillStyle === '#ccdaa4') totals.greens++
      fill(...args)
    }
    ctx.stroke = (...args) => {
      if (ctx.strokeStyle === '#fffef8') totals.paths++
      stroke(...args)
    }
    return totals
  })
  await touch('touchStart', [260, 860])
  // Start below the first detail threshold but above the full-map zoom limit.
  for (const size of [0.142, 0.2, 0.22, 0.42, 0.8, 1.5]) {
    const before = await counts.jsonValue()
    const half = (300 * size) / initial
    await touch('touchMove', [560 - half, 560 + half])
    await p.waitForFunction(
      (size) => Math.abs(document.querySelector('#world').getScreenCTM().a - size) < 0.001,
      size,
    )
    const after = await counts.jsonValue()
    if (size >= 0.2) {
      assert.ok(
        after.greens > before.greens && after.paths > before.paths,
        JSON.stringify({ size, before, after }),
      )
    }
  }
  await touch('touchEnd', [])
  const last = await counts.jsonValue()
  await p.mouse.move(650, 350)
  await p.mouse.down()
  await p.mouse.move(710, 385)
  assert.deepEqual(await counts.jsonValue(), last)
  await p.mouse.up()
})
test('缩至最远时以离线区域的完整范围为限', async (t) => {
  const p = await open(t)
  await p.mouse.move(100, 200)
  const frames = await animationFrames(p, () => p.mouse.wheel(0, 5000))
  const { a, e, f } = frames.at(-1)
  const [west, north, east, south] = bounds
  const result = [e + west * a, f + north * a, e + east * a, f + south * a]
  const [l, top, r, b] = result
  assert.ok(Math.abs(r + l - 1120) < 1 && Math.abs(b + top - 844) < 1, JSON.stringify(result))
  assert.ok(Math.abs(r - l - 1120) < 1 || Math.abs(b - top - 844) < 1)
})

for (const width of [390, 900, 1280]) {
  test('首屏深大南站与致腾楼均可点击 ' + width, async (t) => {
    const p = await open(t, width)
    const station = p.locator('.poi').filter({ hasText: /^深大南站$/ })
    const box = await station.locator('circle').first().boundingBox()
    assert.ok(box && box.x >= 0)
    const original = await view(p)
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    assert.match(await p.innerText('#panel h2'), /深大南站/)
    assert.equal(await view(p), original)
    assert.doesNotMatch(await p.innerText('#panel'), /[AB]口/)
    assert.equal(
      await p
        .locator('.poi')
        .filter({ hasText: /[AB]口$/ })
        .count(),
      0,
    )
    await action(p, 'plan')
    assert.match(await p.innerText('#panel'), /深大南站[\s\S]*步行 \d+ 米/)
  })
}
test('深大南地铁站别名、实体餐饮和生活店铺均可搜索及规划', async (t) => {
  const p = await open(t)
  for (const [term, title] of [
    ['深大南地铁站', '深大南站'],
    ['罗森', '罗森'],
    ['manner', 'Manner'],
    ['软件产业基地2A', '穆蘭'],
    ['药房', '药'],
  ]) {
    await p.fill('#q', term)
    const hit = p.locator('#panel .row').filter({ hasText: title }).first()
    await hit.click()
    await action(p, 'plan')
    assert.match(await p.innerText('#panel'), /预计 \d+ 分钟/)
  }
})

test('搜索分类按距离列出门店，同一楼栋的餐饮可分别选择', async (t) => {
  const p = await open(t, 390)
  await p.locator('#q').click()
  await action(p, 'find-便利店')
  assert.match(await p.locator('.row').first().innerText(), /罗森|7-Eleven|711便利店/)
  await p.fill('#q', '深大南')
  assert.match(await p.locator('.row').first().innerText(), /^深大南站\s/)
  await p.fill('#q', 'Manner')
  await p.keyboard.press('Enter')
  assert.match(await p.innerText('#panel'), /瑞幸咖啡/)
})
