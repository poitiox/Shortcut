const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Planner } = require('../src/planner.js')
const { journeyMinutes, reachableSegments, isMealBudgetValid } = require('../src/reach.js')

function build() {
  return new Planner(
    {
      nodes: [
        [0, 0],
        [200, 0],
        [500, 0],
        [1000, 0],
      ],
      roads: [
        [0, 1],
        [1, 2],
      ],
      lines: {},
    },
    { speed: 100 },
  )
}

const start = { id: 0, m: 0 }
const stop = { id: 1, m: 0 }
const isolated = { id: 3, m: 0 }
const firstRoad = [
  [0, 0],
  [200, 0],
]

test('journey time rounds up once after adding both walking connections', () => {
  const graph = build()
  const from = { id: 0, m: 60 }
  assert.equal(journeyMinutes(graph, from, { id: 1, m: 40 }, 'walk'), 3)
  assert.equal(journeyMinutes(graph, from, { id: 1, m: 41 }, 'walk'), 4)
  assert.equal(journeyMinutes(graph, from, { id: 0, m: 10 }, 'walk'), 1)
})

test('missing or disconnected endpoints cannot produce a journey', () => {
  const graph = build()
  assert.equal(journeyMinutes(graph, null, stop, 'walk'), Infinity)
  assert.equal(journeyMinutes(graph, start, null, 'walk'), Infinity)
  assert.equal(journeyMinutes(graph, start, isolated, 'walk'), Infinity)
  assert.deepEqual(reachableSegments(graph, null, 'walk', 10), [])
  assert.deepEqual(reachableSegments(graph, start, 'walk', 10, isolated), [])
})

test('one-way coverage deducts the approach and clips roads from either end', () => {
  const graph = build()
  const from = { id: 1, m: 50 }
  assert.deepEqual(reachableSegments(graph, from, 'walk', 1), [
    [
      [200, 0],
      [150, 0],
    ],
    [
      [200, 0],
      [250, 0],
    ],
  ])
  assert.deepEqual(reachableSegments(graph, start, 'walk', 2), [firstRoad])
})

test('no road remains when connections consume the entire travel budget', () => {
  const graph = build()
  const from = { id: 0, m: 60 }
  assert.deepEqual(reachableSegments(graph, from, 'walk', 1, { id: 0, m: 40 }), [])
  assert.deepEqual(reachableSegments(graph, start, 'walk', 0), [])
})

test('returning to the origin reserves enough time to retrace the road', () => {
  assert.deepEqual(reachableSegments(build(), start, 'walk', 3, start), [
    [
      [0, 0],
      [150, 0],
    ],
  ])
})

test('a different next stop permits a through trip and limits the extra detour', () => {
  const graph = build()
  const to = { id: 1, m: 50 }
  assert.deepEqual(reachableSegments(graph, start, 'walk', 2, stop), [firstRoad])
  assert.deepEqual(reachableSegments(graph, start, 'walk', 3, to), [
    firstRoad,
    [
      [200, 0],
      [225, 0],
    ],
  ])
})

test('coverage and journeys share searches from the start and backwards from the next stop', () => {
  const graph = build()
  graph.link(1, 3, { kind: 'ride', time: 1 })
  assert.equal(journeyMinutes(graph, start, stop, 'fast'), 2)
  assert.equal(journeyMinutes(graph, stop, isolated, 'fast', true), 1)
  assert.equal(journeyMinutes(graph, start, isolated, 'fast', true), 3)
  assert.deepEqual(reachableSegments(graph, start, 'fast', 3, isolated), [firstRoad])
  assert.equal(graph.cache.size, 2)
  assert.equal(journeyMinutes(graph, stop, isolated, 'walk', true), Infinity)
})

test('meal budgets require positive whole minutes and allow either stay boundary', () => {
  assert.equal(isMealBudgetValid(40, 0), true)
  assert.equal(isMealBudgetValid(40, 20), true)
  assert.equal(isMealBudgetValid(40, 40), true)
  for (const [budget, stay] of [
    [0, 0],
    [40, -1],
    [40, 41],
    [40.5, 20],
    [40, 20.5],
    [NaN, 20],
    [40, NaN],
  ]) {
    assert.equal(isMealBudgetValid(budget, stay), false)
  }
})
