/* global module */
'use strict'

function journeyMinutes(graph, from, to, mode, reverse = false) {
  if (!from || !to) return Infinity
  const { cost } = graph.search(reverse ? to.id : from.id, mode, undefined, reverse)
  return Math.ceil(cost[reverse ? from.id : to.id] + (from.m + to.m) / graph.cfg.speed)
}

function reachableSegments(graph, from, mode, minutes, to = null) {
  if (!from) return []
  const { speed } = graph.cfg
  const remaining = minutes * speed - from.m - (to?.m ?? 0)
  if (!(remaining > 0)) return []

  const outward = graph.search(from.id, mode).cost
  const onward = to ? graph.search(to.id, mode, undefined, true).cost : null
  // A detour must be retraced unless the whole road leads on to the next stop.
  const passes = to ? 2 : 1
  const segments = []
  function add(a, b, length, distance) {
    if (distance <= 0) return
    const p = graph.pos[a]
    const q = graph.pos[b]
    segments.push([
      p,
      distance >= length ? q : p.map((x, i) => x + ((q[i] - x) * distance) / length),
    ])
  }

  for (const [a, b, length] of graph.edges) {
    const arriveA = outward[a] * speed
    const arriveB = outward[b] * speed
    if (Math.min(arriveA, arriveB) > remaining) continue
    const leaveA = onward ? onward[a] * speed : 0
    const leaveB = onward ? onward[b] * speed : 0
    const reachA = (remaining - arriveA - leaveA) / passes
    const reachB = (remaining - arriveB - leaveB) / passes
    if (
      reachA + reachB >= length ||
      (to && Math.min(arriveA + leaveB, arriveB + leaveA) + length <= remaining)
    ) {
      add(a, b, length, length)
    } else {
      add(a, b, length, reachA)
      add(b, a, length, reachB)
    }
  }
  return segments
}

function isMealBudgetValid(budget, stay) {
  return (
    Number.isInteger(budget) && budget > 0 && Number.isInteger(stay) && stay >= 0 && stay <= budget
  )
}

if (typeof module !== 'undefined')
  module.exports = { journeyMinutes, reachableSegments, isMealBudgetValid }
