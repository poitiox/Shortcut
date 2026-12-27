const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Planner } = require('../src/planner')
const make = () =>
  new Planner({
    nodes: [
      [0, 0],
      [0, 150],
      [300, 150],
      [300, 0],
    ],
    roads: [
      [0, 1],
      [1, 2],
      [2, 3],
    ],
    lines: {},
  })

for (const [id, first, last, ok] of [
  ['W01', -45, 300, false],
  ['W02', 0, 345, false],
  ['W03', 0, 10, false],
  ['W04', 0, 300, true],
  ['W05', -44.9, 300, true],
  ['W06', -60, 360, false],
]) {
  test(id + ' 近路接入 ' + first + ' → ' + last, () => {
    const graph = make()
    assert.equal(graph.route(0, 3).time, 8)
    const actual = graph.shortcut([
      [first, 0],
      [last, 0],
    ])
    assert.equal(actual, ok)
    const m = ok ? 300 + 2 * Math.abs(first) : 600
    assert.ok(Math.abs(graph.route(0, 3).walk - m) < 1e-7)
    assert.ok(Math.abs(graph.route(3, 0).walk - m) < 1e-7)
    assert.equal(graph.route(0, 3, 'base').time, 8)
  })
}

for (const [id, covered, cached, hour, calls] of [
  ['W07', true, 9, 12, 0],
  ['W08', false, 9, 12, 1],
  ['W09', false, 12, 12, 0],
]) {
  test(id + ' 遮阴计算次数 ' + calls, () => {
    const g = make(),
      edge = { a: 0, b: 1, covered, hour: cached, shadow: false }
    let n = 0
    g.shade.blocked = () => {
      n++
      return true
    }
    assert.equal(g.shaded(edge, hour), id !== 'W09')
    assert.equal(n, calls)
    assert.equal(edge.hour, covered ? cached : hour)
  })
}

// 固定前驱树以分离回溯计时与最短路搜索，单边样本用于验证互斥分支。
for (const [id, kind, covered, t, expected] of [
  ['W10', '断路', false, 0, {}],
  ['W11', '同点', false, 0, {}],
  ['W12', 'walk', false, 2, { walk: 150, sun: 2 }],
  ['W13', 'walk', true, 2, { walk: 150 }],
  ['W14', 'enter', false, 5, { enter: 2, wait: 3 }],
  ['W15', 'transfer', false, 6, { transfer: 3, wait: 3 }],
  ['W16', 'ride', false, 4, { ride: 4 }],
  ['W17', 'exit', false, 2, { exit: 2 }],
]) {
  test(id + ' 路线汇总 ' + kind, () => {
    const g = make()
    const goal = kind === '同点' ? 0 : 1
    g.search = () => ({
      cost: [0, kind === '断路' ? Infinity : t],
      via: [null, { a: 0, b: 1, kind, m: 150, covered, time: t }],
    })
    const result = g.route(0, goal)
    if (kind === '断路') return assert.equal(result, null)
    assert.equal(result.steps.length, goal)
    assert.equal(result.time, t)
    for (const k of ['walk', 'sun', 'wait', 'ride', 'enter', 'exit', 'transfer'])
      assert.equal(result[k], expected[k] || 0)
  })
}
test('W18 多段回溯恢复起终点顺序', () => {
  const r = make().route(0, 3)
  assert.deepEqual(
    r.steps.map((e) => [e.a, e.b]),
    [
      [0, 1],
      [1, 2],
      [2, 3],
    ],
  )
  assert.equal(r.time, 8)
  assert.equal(r.walk, 600)
})
