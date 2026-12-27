/* global Planner, metric, xy, places, placeName */
'use strict'
const localPoint = (lon, lat) => [(lon - 113.932) * 102800 + 200, 540 - (lat - 22.53) * 111000]
const inArea = ([x, y]) =>
  x >= atlas.bounds[0] && x <= atlas.bounds[2] && y >= atlas.bounds[1] && y <= atlas.bounds[3]
const planner = new Planner(atlas)
const speed = planner.cfg.speed
const lineColors = {
  1: '#22854d',
  2: '#bd6623',
  9: '#986151',
  11: '#702157',
  12: '#9762be',
  13: '#167da3',
}
function extendPlaces(list) {
  const stations = new Map()
  for (const [line, stops] of Object.entries(atlas.lines)) {
    for (const [n, x, y] of stops) {
      if (!stations.has(n)) stations.set(n, [n + '站', x, y, 'rail', '地铁 '])
      stations.get(n)[4] += line + '号线 '
    }
  }
  const south = stations.get('深大南')
  if (south) south[4] += '· 白石路东侧，学府路与高新南十道路口北侧'
  list.push(...stations.values())
  if (location.protocol === 'file:') mergePlaces(list, atlas.places)
}
function mergePlaces(list, entries) {
  for (const p of entries) {
    // 相邻楼栋可能有同一品牌的不同分店。
    const distance = p[3] === 'shop' || p[4].includes('营业待核实') ? 20 : 130
    if (!list.some((q) => p[0] === q[0] && metric(q.slice(1), p.slice(1)) < distance)) list.push(p)
  }
}
const snaps = new Map()
function anchor(i) {
  if (!snaps.has(i)) snaps.set(i, planner.snap(xy(i), places[i][3] === 'rail' ? 240 : 120))
  return snaps.get(i)
}
function optionsFor(a, b, hour, walkOnly = false) {
  const u = anchor(a),
    v = anchor(b)
  if (a === b) return []
  const results = [],
    seen = new Set()
  if (!walkOnly && places[a][3] === 'rail' && places[b][3] === 'rail') {
    const r = planner.betweenStations(placeName(a).slice(0, -1), placeName(b).slice(0, -1))
    if (r) results.push({ ...r, link: 0, mode: 'rail', title: '站间' })
  }
  if (!u || !v) return results
  for (const mode of walkOnly ? ['walk', 'base', 'shade'] : ['fast', 'walk', 'base', 'shade']) {
    const r = planner.route(u.id, v.id, mode, hour)
    if (!r) continue
    const signature = r.steps.map((e) => e.a + '-' + e.b + '-' + (e.custom || false)).join('/')
    if (seen.has(signature)) continue
    seen.add(signature)
    const link = u.m + v.m
    r.walk += link
    r.time += link / speed
    r.link = link
    r.mode = mode
    r.title = r.ride ? '地铁' : '步行'
    if (mode === 'shade') r.title = '少晒'
    if (mode === 'base') r.title = '常规'
    if (r.steps.some((e) => e.custom) && !r.ride) r.title = '近路'
    results.push(r)
  }
  return results
}
function directions(r) {
  const lines = [],
    g = planner.pos
  let meters = 0,
    last = '',
    bearing = ''
  const flush = () => {
    if (meters > 0)
      lines.push(
        '沿' + (last || '步行道路') + '向' + bearing + '走约 ' + Math.round(meters) + ' 米',
      )
    meters = 0
  }
  for (const e of r.steps) {
    const p = g[e.a],
      q = g[e.b]
    if (e.kind === 'walk') {
      const dir = ['东', '东南', '南', '西南', '西', '西北', '北', '东北'][
        (Math.round((Math.atan2(q[1] - p[1], q[0] - p[0]) * 4) / Math.PI) + 8) % 8
      ]
      if (meters > 25 && (dir !== bearing || last !== e.name)) flush()
      if (!meters) {
        bearing = dir
        last = e.name
      }
      meters += e.m
      continue
    }
    flush()
    const gate = e.gate ? '（' + e.gate + '口）' : ''
    if (e.kind === 'enter') lines.push(e.station + '站' + gate + '进站，乘 ' + e.line + ' 号线')
    if (e.kind === 'ride') lines.push(e.line + ' 号线至' + e.station + '站 · ' + e.time + ' 分钟')
    if (e.kind === 'transfer') lines.push('在' + e.station + '站换乘 ' + e.line + ' 号线')
    if (e.kind === 'exit') lines.push(e.station + '站' + gate + '出站')
  }
  flush()
  return lines
}
