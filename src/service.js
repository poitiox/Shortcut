/* global Planner, metric, xy, places */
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
