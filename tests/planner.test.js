const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Planner, detect, group } = require('../src/planner.js')
const build = () =>
  new Planner({
    nodes: [
      [0, 0],
      [0, 150],
      [300, 150],
      [300, 0],
      [3000, 0],
      [5000, 0],
      [6000, 0],
    ],
    roads: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ],
    lines: {
      9: [
        ['甲', 0, 0, [0]],
        ['乙', 3000, 0, [4]],
      ],
      13: [
        ['乙', 3000, 0, [4]],
        ['丙', 5000, 0, [5]],
      ],
    },
    buildings: [],
  })
test('步行必须沿路网绕行，反向可达', () => {
  const g = build()
  for (const [a, b] of [
    [0, 3],
    [3, 0],
  ]) {
    const r = g.route(a, b, 'walk')
    assert.equal(r.walk, 600)
    assert.equal(r.time, 8)
    assert.equal(r.steps.length, 3)
  }
})
test('同点、断路、超出吸附范围', () => {
  const g = build()
  assert.equal(g.route(0, 0).time, 0)
  assert.equal(g.route(0, 6), null)
  assert.equal(g.snap([99999, 0]), null)
})
test('换乘重新候车，逐项加总，换乘比纯步行快', () => {
  const g = build(),
    r = g.route(0, 5, 'fast')
  assert.equal(r.wait, 6)
  assert.equal(r.transfer, 3)
  assert.equal(r.enter, 2)
  assert.equal(r.exit, 2)
  assert.deepEqual(
    r.steps.filter((s) => s.kind === 'ride').map((s) => s.line),
    ['9', '13'],
  )
  assert.ok(Math.abs(r.time - (r.ride + 13)) < 1e-8)
  assert.ok(r.time < g.route(0, 5, 'walk').time)
  assert.equal(g.route(0, 3, 'fast').time, 8)
})
test('返程反图与正向寻路一致', () => {
  const g = build()
  assert.equal(
    g.search(5, 'fast', 12, true).cost[0].toFixed(4),
    g.route(0, 5, 'fast').time.toFixed(4),
  )
})
test('核验通道允许缩短路径，关闭后恢复', () => {
  const g = build()
  g.shortcut([
    [0, 0],
    [150, 0],
    [300, 0],
  ])
  assert.equal(g.route(0, 3, 'walk').time, 4)
  assert.equal(g.route(0, 3, 'base').time, 8)
  g.clear()
  assert.equal(g.route(0, 3, 'walk').time, 8)
})
test('偏离已有路段的轨迹计数去重并合并反向记录', () => {
  const g = build(),
    pts = [
      [0, 0],
      [30, 0],
      [60, 0],
      [90, 0],
      [120, 0],
      [150, 0],
      [180, 0],
      [210, 0],
      [240, 0],
      [270, 0],
      [300, 0],
    ]
  const a = detect(g, pts),
    b = detect(g, pts.slice().reverse())
  assert.ok(a && b)
  assert.equal(
    group([
      { id: 1, pts: a },
      { id: 1, pts: a },
      { id: 2, pts: b },
    ])[0].count,
    2,
  )
  assert.equal(
    detect(g, [
      [0, 0],
      [0, 30],
      [0, 60],
      [0, 90],
      [0, 120],
      [0, 150],
    ]),
    null,
  )
})

test('Three independent samples shorten both directions only while the reviewed path is open', () => {
  const graph = build()
  const points = Array.from({ length: 11 }, (_, i) => [i * 30, 0])
  const records = [0, 1, 2].map((offset) => {
    const trace = points.map(([x, y]) => [x, y + offset])
    if (offset === 1) trace.reverse()
    const pts = detect(graph, trace)
    assert.ok(pts)
    return { id: JSON.stringify(pts), pts }
  })
  const [candidate] = group([...records, records[0]])
  assert.equal(candidate.count, 3)
  const times = () => [
    graph.route(0, 3).time,
    graph.route(3, 0).time,
    graph.search(3, 'walk', 12, true).cost[0],
  ]
  assert.deepEqual(times(), [8, 8, 8])
  assert.ok(graph.shortcut(candidate.pts))
  assert.deepEqual(times(), [4, 4, 4])
  assert.equal(graph.route(0, 3, 'base').time, 8)
  graph.clear()
  assert.deepEqual(times(), [8, 8, 8])
})
