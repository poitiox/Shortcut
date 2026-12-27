/* global module */
'use strict'
const metric = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
const defaults = { speed: 75, enter: 2, exit: 2, wait: 3, transfer: 3, train: 550, dwell: 0.45 }
// 工作日双向末班车相邻站时差的均值（分钟），已含经停，避免重复计时。
const sectionMinutes = {
  1: ['世界之窗 白石洲 高新园 深大 桃园 大新', [2, 2, 2, 4, 2]],
  2: ['登良 后海 科苑 红树湾 世界之窗', [2, 3, 3, 3]],
  9: [
    '荔林 南油西 南油 南山书城 深大南 粤海门 高新南 红树湾南 深湾',
    [2, 2, 2.5, 2, 2.5, 2, 3.5, 2],
  ],
  11: ['红树湾南 后海 南山', [4.5, 2.5]],
  12: ['中山公园 南头古城 桃园 南山 南光 南油', [2, 1.5, 2, 2.5, 2]],
  13: ['人才公园 后海 科苑 粤海门 深大 高新中', [2, 2, 2, 1.5, 2]],
}
function interval(line, from, to) {
  const row = sectionMinutes[line]
  if (!row) return
  const stops = row[0].split(' ')
  const a = stops.indexOf(from),
    b = stops.indexOf(to)
  if (a >= 0 && b >= 0 && Math.abs(a - b) === 1) return row[1][Math.min(a, b)]
}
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
    const platforms = new Map(),
      c = this.cfg
    this.platforms = platforms
    for (const [line, stops] of Object.entries(data.lines)) {
      let prev
      for (const [station, x, y, entries, refs = [], track = []] of stops) {
        const id = this.pos.push([x, y]) - 1
        this.adj.push([])
        this.rev.push([])
        for (const [i, node] of entries.entries()) {
          const gate = refs[i] || ''
          this.link(node, id, { kind: 'enter', time: c.enter + c.wait, line, station, gate })
          this.link(id, node, { kind: 'exit', time: c.exit, line, station, gate })
        }
        if (prev) {
          const m = track.length
              ? track.slice(1).reduce((sum, p, i) => sum + metric(p, track[i]), 0)
              : metric(this.pos[prev.id], this.pos[id]),
            minutes = interval(line, prev.station, station),
            scheduled = minutes != null && settings.train == null && settings.dwell == null,
            time = scheduled ? minutes : m / c.train + c.dwell
          this.link(prev.id, id, {
            kind: 'ride',
            line,
            station,
            time,
            scheduled,
            m,
            pts: track.slice(1, -1),
          })
          this.link(id, prev.id, {
            kind: 'ride',
            line,
            station: prev.station,
            scheduled,
            time,
            m,
            pts: track.slice(1, -1).reverse(),
          })
        }
        for (const other of platforms.get(station) || []) {
          const edge = { kind: 'transfer', time: c.transfer + c.wait, station }
          this.link(other.id, id, { ...edge, line })
          this.link(id, other.id, { ...edge, line: other.line })
        }
        if (!platforms.has(station)) platforms.set(station, [])
        prev = { id, line, station }
        platforms.get(station).push(prev)
      }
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
  shortcut(pts) {
    const a = this.snap(pts[0], 45),
      b = this.snap(pts.at(-1), 45)
    if (!a || !b || a.id === b.id) return false
    const m = pts.slice(1).reduce((s, p, i) => s + metric(pts[i], p), a.m + b.m)
    const e = { kind: 'walk', name: '已核验近路', m, time: m / this.cfg.speed, custom: true }
    this.link(a.id, b.id, { ...e, pts })
    this.link(b.id, a.id, { ...e, pts: pts.slice().reverse() })
    this.cache.clear()
    return true
  }
  clear() {
    for (const rows of [this.adj, this.rev])
      for (let i = 0; i < rows.length; i++) rows[i] = rows[i].filter((e) => !e.custom)
    this.cache.clear()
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
        if (mode === 'rail') {
          if (e.kind !== 'ride' && e.kind !== 'transfer') continue
        } else if ((mode !== 'fast' && e.kind !== 'walk') || (mode === 'base' && e.custom)) continue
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
  betweenStations(from, to) {
    let best = null
    for (const a of this.platforms.get(from) || []) {
      for (const b of this.platforms.get(to) || []) {
        const r = this.route(a.id, b.id, 'rail')
        if (r && (!best || r.time < best.time)) best = r
      }
    }
    return best
  }
  route(a, b, mode = 'walk', hour = 12) {
    const { cost, via } = this.search(a, mode, hour)
    if (!Number.isFinite(cost[b])) return null
    const r = {
      steps: [],
      time: 0,
      walk: 0,
      enter: 0,
      wait: 0,
      ride: 0,
      exit: 0,
      transfer: 0,
      sun: 0,
    }
    for (let v = b; v !== a; v = via[v].a) r.steps.push(via[v])
    r.steps.reverse()
    for (const e of r.steps) {
      r.time += e.time
      if (e.kind === 'walk') {
        r.walk += e.m
        if (!this.shaded(e, hour)) r.sun += e.time
      } else if (e.kind === 'enter' || e.kind === 'transfer') {
        r.wait += this.cfg.wait
        r[e.kind] += e.time - this.cfg.wait
      } else r[e.kind] += e.time
    }
    return r
  }
}
function segmentDistance(p, a, b) {
  const x = b[0] - a[0],
    y = b[1] - a[1]
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)))
  return metric(p, [a[0] + x * t, a[1] + y * t])
}
function detect(g, pts) {
  let first = -1,
    best = null
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const on = g.edges.some(([a, b]) => segmentDistance(p, g.pos[a], g.pos[b]) <= 16)
    if (!on) continue
    if (first >= 0 && i - first >= 3 && metric(p, pts[first]) > 40) {
      const sub = pts.slice(first, i + 1)
      if (
        sub.every((q, j) => !j || metric(q, sub[j - 1]) <= 50) &&
        (!best || sub.length > best.length)
      )
        best = sub
    }
    first = i
  }
  return best
}
function group(records) {
  const result = [],
    seen = new Set()
  for (const { id, pts } of records) {
    if (seen.has(id)) continue
    seen.add(id)
    const match = (q) =>
      metric(q[0], pts[0]) < 25 &&
      metric(q.at(-1), pts.at(-1)) < 25 &&
      metric(q[Math.floor(q.length / 2)], pts[Math.floor(pts.length / 2)]) < 35
    const prior = result.find((r) => match(r.pts) || match(r.pts.slice().reverse()))
    if (prior) prior.count++
    else result.push({ id, pts, count: 1 })
  }
  return result.sort((a, b) => b.count - a.count)
}
if (typeof module !== 'undefined') module.exports = { Planner, detect, group }
