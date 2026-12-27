const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const fs = require('node:fs')
const dir = process.argv[2] || '.test-results'
fs.mkdirSync(dir, { recursive: true })
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href
const checks = {}
async function run() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (a) =>
      page
        .locator('[data-a="' + a + '"]:visible')
        .first()
        .click()
    const info = () => page.locator('#panel').innerText()
    const fresh = async () => {
      await page.goto(url)
      await page.waitForSelector('[data-place="0"]')
    }
    const go = async (text) => {
      await page.fill('#q', text)
      await page.keyboard.press('Enter')
      await click('plan')
    }
    const check = (id, pass, result) => {
      checks[id] = result
      console.log(id, result)
      assert.ok(pass, id)
    }
    await fresh()
    check(
      'B01',
      (await page.isVisible('#map')) &&
        (await page.isVisible('#q')) &&
        (await page.isVisible('#locate')) &&
        !(await page.isVisible('#panel')),
      '地图、搜索和定位可见，无弹层',
    )
    await page.mouse.move(188, 320)
    await page.mouse.down()
    await page.waitForTimeout(660)
    await page.mouse.up()
    await click('start')
    check('B02', (await info()).includes('地图选点 1'), '起点更新为地图选点 1')
    await fresh()
    await page.fill('#q', '清华研究院')
    check(
      'B03',
      (await info()).includes('深圳清华大学研究院') && (await info()).includes('楼址未确认'),
      '显示研究院楼体和待确认楼址',
    )
    await page.keyboard.press('Enter')
    await click('plan')
    check('B04', /11 分钟 · 步行 807 米/.test(await info()), '807 米，11 分钟')
    await click('steps')
    check('B05', (await page.locator('#steps .step').count()) === 9, '展开 9 步，含首尾接驳')
    await click('steps')
    await page.locator('#time').fill('16')
    check(
      'B06',
      /16:00/.test(await info()) && /直晒 8.6 分钟/.test(await info()),
      '16 时预计直晒 8.6 分钟',
    )
    await fresh()
    await go('深湾站')
    check(
      'B07',
      /21 分钟 · 9 号线/.test(await info()) && /换乘 0 分/.test(await info()),
      '9 号线，21 分钟，换乘 0 分',
    )
    await go('中山公园站')
    check(
      'B08',
      /33 分钟 · 9 号线 → 12 号线/.test(await info()) &&
        /候车 6 分/.test(await info()) &&
        /换乘 3 分/.test(await info()),
      '9 转 12，33 分钟，候车 6 分，换乘 3 分',
    )
    await click('reverse')
    check(
      'B09',
      /从 中山公园站 出发/.test(await info()) && /12 号线 → 9 号线/.test(await info()),
      '反向 12 转 9',
    )
    await fresh()
    await click('loc')
    await click('reach')
    await page.locator('#radius').fill('30')
    const mixed = await page.locator('#hits h3').innerText()
    await click('walk')
    const walk = await page.locator('#hits h3').innerText()
    check('B10', parseInt(mixed) === 518 && parseInt(walk) === 296, mixed + '，仅步行 ' + walk)
    await fresh()
    await click('loc')
    await click('near')
    check('B11', /南校区餐厅 · 40 分钟/.test(await info()), '40 分钟包含南校区餐厅')
    await page.fill('#budget', '39')
    check(
      'B12',
      !(await info()).includes('南校区餐厅') && (await info()).includes('星巴克'),
      '39 分钟排除南校区餐厅，保留星巴克',
    )
    await fresh()
    await go('致腾楼')
    check('B13', (await info()).includes('已到达'), '同点提示已到达')
    await fresh()
    await page.fill('#q', '无此地点0000')
    check('B14', (await info()).includes('没有匹配地点'), '提示无匹配，可长按选点')
    await page.fill('#q', '其他楼址')
    await page.keyboard.press('Enter')
    check(
      'B15',
      (await info()).includes('入口尚未核实') && !(await page.isVisible('[data-a=plan]')),
      '待核实楼址不提供规划',
    )
    await fresh()
    await click('loc')
    await click('near')
    for (const [id, a, b] of [
      ['B16', '0', '0'],
      ['B17', '39.5', '10'],
      ['B18', '40', '-1'],
      ['B19', '40', '41'],
      ['B20', '', '20'],
    ]) {
      await page.fill('#budget', a)
      await page.fill('#stay', b)
      check(
        id,
        (await info()).includes('请输入整数分钟') &&
          (await page.locator('#list .row').count()) === 0,
        '预算 ' + (a || '空') + '，停留 ' + b + '，提示修正且无列表项',
      )
    }
    // 隔离浏览器会话中使用合成轨迹，避免产生真实用户位置记录。
    async function upload(k, empty = false) {
      await click('record')
      const pts = Array.from(
        { length: 10 },
        (_, j) =>
          '<trkpt lon="' +
          (113.932 + (101.5 - (4.1 * j) / 9 + k * 1.2 - 200) / 102800) +
          '" lat="' +
          (22.53 + (540 - 613.7 - (136.7 * j) / 9) / 111000) +
          '"/>',
      ).join('')
      await page.locator('#gpx').setInputFiles({
        name: 'sample.gpx',
        mimeType: 'application/gpx+xml',
        buffer: Buffer.from('<gpx><trk><trkseg>' + (empty ? '' : pts) + '</trkseg></trk></gpx>'),
      })
      await page.getByText('轨迹预览').waitFor()
    }
    await fresh()
    await click('loc')
    await upload(0, true)
    check(
      'B21',
      /未发现/.test(await info()) && !(await page.isVisible('[data-a=save]')),
      '空轨迹不可保存',
    )
    await fresh()
    await click('loc')
    for (let k = 0; k < 2; k++) {
      await upload(k)
      await click('save')
    }
    check('B22', /2 次/.test(await info()) && /样本不足/.test(await info()), '2 次，样本不足')
    await upload(2)
    await click('save')
    check('B23', /3 次/.test(await info()) && /待核验/.test(await info()), '3 次，进入待核验')
    await click('inspect0')
    await click('verify')
    await page.click('form button')
    check(
      'B24',
      (await page.isVisible('form#verify')) &&
        (await page.locator('form input:invalid').count()) === 5,
      '5 项缺失，表单阻止提交',
    )
    for (const field of await page.locator('form input').all())
      await field.fill((await field.getAttribute('type')) === 'date' ? '2026-12-14' : '合成测试')
    await page.click('form button')
    await fresh()
    await click('loc')
    await click('review')
    check('B25', /已开放/.test(await info()), '刷新后仍为已开放')
    await click('inspect0')
    await click('shut')
    await fresh()
    await click('loc')
    await click('review')
    check('B26', /已关闭/.test(await info()), '关闭后刷新仍为已关闭')
    assert.deepEqual(errors, [])
    fs.writeFileSync(path.join(dir, 'blackbox.json'), JSON.stringify(checks, null, 2))
    console.log('通过', Object.keys(checks).length, browser.version())
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
