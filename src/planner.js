/* global module */
'use strict'
const metric = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
const defaults = { speed: 75 }
class Heap {
  constructor() {
    this.items = []
  }
  push(v, t) {
    const a = this.items
    let i = a.length
    while (i > 0) {
      const j = (i - 1) >> 1
      if (a[j][1] <= t) break
      a[i] = a[j]
      i = j
    }
    a[i] = [v, t]
  }
  pop() {
    const a = this.items,
      head = a[0],
      tail = a.pop()
    if (a.length) {
      let i = 0
      while (2 * i + 1 < a.length) {
        let j = i * 2 + 1
        if (j + 1 < a.length && a[j + 1][1] < a[j][1]) j++
        if (a[j][1] >= tail[1]) break
        a[i] = a[j]
        i = j
      }
      a[i] = tail
    }
    return head
  }
}
// 用深圳春秋分的近似太阳方向投影，缺少高度时不推断遮蔽。
class Shade {
  constructor(ways) {
    this.grid = new Map()
    for (const [type, pts, h] of ways) {
      if (type !== '楼' || !h) continue
      const xs = pts.map((p) => p[0]),
        ys = pts.map((p) => p[1])
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), h]
      for (let i = Math.floor((box[0] - 100) / 100); i <= Math.floor((box[2] + 100) / 100); i++)
        for (let j = Math.floor((box[1] - 100) / 100); j <= Math.floor((box[3] + 100) / 100); j++) {
          const key = i * 1000 + j
          if (!this.grid.has(key)) this.grid.set(key, [])
          this.grid.get(key).push(box)
        }
    }
  }
  blocked(p, q, hour) {
    const x = (p[0] + q[0]) / 2,
      y = (p[1] + q[1]) / 2
    const boxes = this.grid.get(Math.floor(x / 100) * 1000 + Math.floor(y / 100))
    if (!boxes) return false
    const a = ((hour - 12.4) * Math.PI) / 12,
      dx = -Math.tan(a) / 0.924,
      dy = 0.414
    for (const [l, t, r, b, h] of boxes) {
      const u = (l - x) / dx,
        v = (r - x) / dx
      if (
        Math.max(0, Math.min(u, v), (t - y) / dy) <
        Math.min(h, Math.max(u, v), (b - y) / dy, 100 / Math.hypot(dx, dy))
      )
        return true
    }
    return false
  }
}
class Planner {
  constructor(data, settings = {}) {
    this.cfg = { ...defaults, ...settings }
    this.pos = data.nodes.slice()
    this.walkCount = this.pos.length
    this.adj = this.pos.map(() => [])
    this.rev = this.pos.map(() => [])
    this.shade = new Shade(data.ways || [])
    this.edges = []
    this.cache = new Map()
    this.main = new Set()
    for (const [a, b, name, covered] of data.roads) {
      const m = metric(this.pos[a], this.pos[b])
      this.both(a, b, { kind: 'walk', m, time: m / this.cfg.speed, name, covered })
      this.edges.push([a, b, m])
    }
    const seen = new Set()
    for (let i = 0; i < this.walkCount; i++) {
      if (seen.has(i)) continue
      const comp = new Set([i])
      for (const n of comp) {
        seen.add(n)
        for (const e of this.adj[n]) comp.add(e.b)
      }
      if (comp.size > this.main.size) this.main = comp
    }
  }
  link(a, b, attrs) {
    const edge = { a, b, ...attrs }
    this.adj[a].push(edge)
    this.rev[b].push(edge)
  }
  both(a, b, attrs) {
    this.link(a, b, attrs)
    this.link(b, a, attrs)
  }
  snap(p, limit = 120) {
    let best = null
    for (const id of this.main) {
      const q = this.pos[id],
        dx = p[0] - q[0],
        dy = p[1] - q[1]
      if (dx * dx + dy * dy < limit * limit) {
        limit = Math.sqrt(dx * dx + dy * dy)
        best = { id, m: limit }
      }
    }
    return best
  }
  shaded(e, hour) {
    if (e.covered) return true
    if (e.hour !== hour) {
      e.hour = hour
      e.shadow = this.shade.blocked(this.pos[e.a], this.pos[e.b], hour)
    }
    return e.shadow
  }
  search(origin, mode = 'walk', hour = 12, reverse = false) {
    const key = [origin, mode, mode === 'shade' ? hour : 0, reverse].join('/')
    if (this.cache.has(key)) return this.cache.get(key)
    const rows = reverse ? this.rev : this.adj,
      cost = new Float64Array(rows.length).fill(Infinity)
    const via = new Array(rows.length),
      queue = new Heap()
    cost[origin] = 0
    queue.push(origin, 0)
    while (queue.items.length) {
      const [u, t] = queue.pop()
      if (t !== cost[u]) continue
      for (const e of rows[u]) {
        const v = reverse ? e.a : e.b
        const alt = t + e.time * (mode === 'shade' && !this.shaded(e, hour) ? 2 : 1)
        if (alt < cost[v]) {
          cost[v] = alt
          via[v] = e
          queue.push(v, alt)
        }
      }
    }
    if (this.cache.size >= 8) this.cache.delete(this.cache.keys().next().value)
    const result = { cost, via }
    this.cache.set(key, result)
    return result
  }
  route(a, b, mode = 'walk', hour = 12) {
    const { cost, via } = this.search(a, mode, hour)
    if (!Number.isFinite(cost[b])) return null
    const r = {
      steps: [],
      time: 0,
      walk: 0,
      sun: 0,
    }
    for (let v = b; v !== a; v = via[v].a) r.steps.push(via[v])
    r.steps.reverse()
    for (const e of r.steps) {
      r.time += e.time
      r.walk += e.m
      if (!this.shaded(e, hour)) r.sun += e.time
    }
    return r
  }
}
if (typeof module !== 'undefined') module.exports = { Planner }
