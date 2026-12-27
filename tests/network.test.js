const test = require('node:test'),
  assert = require('node:assert/strict')
const data = require('../data/map'),
  { Planner } = require('../src/planner')
const g = new Planner(data),
  start = g.snap([202, 653]).id
test('六条地铁线的每个站间段均有真实轨道顶点且方向一致', () => {
  assert.equal(Object.keys(data.lines).length, 6)
  for (const stops of Object.values(data.lines))
    for (let i = 1; i < stops.length; i++) {
      const pts = stops[i][5]
      assert.ok(pts?.length >= 2)
      assert.deepEqual(pts[0], stops[i - 1].slice(1, 3))
      assert.deepEqual(pts.at(-1), stops[i].slice(1, 3))
    }
})
test('地铁权重按弯道计算，不能用直线里程', () => {
  const p = new Planner({
    nodes: [
      [0, 0],
      [3000, 0],
    ],
    roads: [[0, 1]],
    lines: {
      1: [
        ['甲', 0, 0, [0]],
        [
          '乙',
          3000,
          0,
          [1],
          [],
          [
            [0, 0],
            [0, 500],
            [3000, 500],
            [3000, 0],
          ],
        ],
      ],
    },
  })
  assert.equal(p.route(0, 1, 'fast').steps.find((e) => e.kind === 'ride').m, 4000)
})
test('研究院短途无地铁，沿实际道路连续连接', () => {
  const end = g.snap([825, 356]).id,
    r = g.route(start, end, 'fast')
  assert.equal(r.ride, 0)
  assert.ok(r.steps.length > 4)
  let a = start
  for (const e of r.steps) {
    assert.equal(a, e.a)
    assert.ok(g.adj[a].includes(e))
    a = e.b
  }
  assert.equal(a, end)
})
test('深湾直达，中山公园换乘，候车按上车次数计', () => {
  for (const [name, wait] of [
    ['深湾', 3],
    ['中山公园', 6],
  ]) {
    const p = Object.values(data.lines)
      .flat()
      .find((s) => s[0] === name)
    const b = g.snap(p.slice(1, 3)).id,
      r = g.route(start, b, 'fast')
    assert.equal(r.wait, wait)
    assert.ok(r.time < g.route(start, b, 'walk').time)
    assert.ok(Math.abs(g.route(b, start, 'fast').time - r.time) < 1e-6)
  }
})
test('公开时刻校准覆盖全部区间，站台间不重复计进出站和首班候车', () => {
  const rides = g.adj.flat().filter((e) => e.kind === 'ride')
  assert.equal(rides.filter((e) => e.scheduled).length, 58)
  assert.equal(g.betweenStations('红树湾南', '后海').ride, 4.5)
  assert.equal(g.betweenStations('深大南', '深湾').time, 10)
  const r = g.betweenStations('深大南', '中山公园')
  assert.equal(r.ride, 14.5)
  assert.equal(r.wait, 3)
  assert.equal(r.transfer, 3)
  assert.equal(r.time, 20.5)
})
