const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Planner } = require('../src/planner.js')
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
