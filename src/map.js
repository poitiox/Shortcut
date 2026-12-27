/* global dx, scale, dy, positionMarkers, finishView, state, hour, planner, metric, lineColors */
/* global visibleRoads, plans, mode, start, end, xy, anchor, recording, trace */
'use strict'
const canvas = document.getElementById('terrain'),
  ctx = canvas.getContext('2d')
const shapes = {}
for (const [type, points, height] of atlas.ways) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const path = new Path2D()
  for (const p of points) path.lineTo(...p)
  const l = Math.min(...xs),
    t = Math.min(...ys),
    r = Math.max(...xs),
    b = Math.max(...ys)
  const level = minimumLevel(type, Math.max(r - l, b - t))
  ;(shapes[type] ??= []).push([path, l, t, r, b, height, level])
}
// 用投影比例划分细节层级，平移不会改变层级。
function detailLevel(size) {
  return size < 0.15 ? 0 : size < 0.35 ? 1 : size < 0.7 ? 2 : size < 1.35 ? 3 : 4
}
function minimumLevel(type, span) {
  if (type === '楼') return span < 22 ? 2 : span < 60 ? 1 : 0
  if (type === '街') return span < 55 ? 1 : 0
  if (type === '径') return span < 12 ? 4 : span < 30 ? 3 : span < 80 ? 2 : 1
  if (type === '绿') return span < 18 ? 4 : span < 35 ? 3 : span < 70 ? 2 : span < 140 ? 1 : 0
  return 0
}
// 每条路只放入一个空间分组，按分组真实边界裁剪，保留跨格道路。
for (const type of ['街', '路', '径']) {
  const groups = new Map()
  for (const [path, l, t, r, b, , level] of shapes[type] || []) {
    const key = [Math.floor(l / 400), Math.floor(t / 400), level].join('/')
    if (!groups.has(key)) groups.set(key, [new Path2D(), l, t, r, b, 0, level])
    const group = groups.get(key)
    group[0].addPath(path)
    group[1] = Math.min(l, group[1])
    group[2] = Math.min(t, group[2])
    group[3] = Math.max(r, group[3])
    group[4] = Math.max(b, group[4])
  }
  shapes[type] = [...groups.values()]
}
const margin = 120
let painted, settle
canvas.style.transformOrigin = '0 0'
canvas.style.willChange = 'transform'
// 只保留一张覆盖整个离线区域的预览图，高清画布大小不随路网面积增加。
const backdrop = document.createElement('canvas')
const [west, north, east, south] = atlas.bounds
const resolution = Math.min(0.375, 3072 / Math.max(east - west, south - north))
backdrop.width = Math.ceil((east - west) * resolution)
backdrop.height = Math.ceil((south - north) * resolution)
backdrop.style.cssText =
  'position:fixed;left:0;top:0;will-change:transform;transform-origin:0 0;pointer-events:none'
canvas.before(backdrop)
let ready = false
function moveBackdrop() {
  const x = dx + west * scale,
    y = dy + north * scale
  backdrop.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale / resolution + ')'
}
// 平移复用画布；只要比例变化，就按当前视口重新投影矢量数据，避免拉伸旧画面。
function preview() {
  if (scale !== painted.scale) {
    paint()
  } else {
    canvas.style.transform = 'translate(' + (dx - painted.dx) + 'px,' + (dy - painted.dy) + 'px)'
    moveBackdrop()
  }
  positionMarkers()
}
function settleView() {
  clearTimeout(settle)
  if (canvas.style.transform) settle = setTimeout(finishView, 105)
}
function paint() {
  clearTimeout(settle)
  canvas.style.transform = ''
  painted = { dx, dy, scale }
  const ox = dx + margin,
    oy = dy + margin
  const dpr = Math.min(2, devicePixelRatio),
    w = innerWidth + 2 * margin,
    h = innerHeight + 2 * margin
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.style.inset = -margin + 'px auto auto ' + -margin + 'px'
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  if (!ready) {
    // 预览只绘制一次，使用软件画布，避免大批路径挤占首次缩放的合成帧。
    render(
      backdrop.getContext('2d', { willReadFrequently: true }),
      resolution,
      -west * resolution,
      -north * resolution,
      backdrop.width,
      backdrop.height,
      1,
      true,
    )
    ready = true
  }
  moveBackdrop()
  render(ctx, scale, ox, oy, w, h, dpr, false)
}
function render(ctx, scale, ox, oy, w, h, dpr, baseOnly) {
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const x = -ox / scale,
    y = -oy / scale,
    right = x + w / scale,
    bottom = y + h / scale
  ctx.fillStyle = '#e1dcd4'
  ctx.fillRect(x, y, w / scale, h / scale)
  const [l, t, r, b] = atlas.bounds
  ctx.save()
  ctx.beginPath()
  ctx.rect(l, t, r - l, b - t)
  ctx.clip()
  ctx.fillStyle = '#f4eddf'
  ctx.fillRect(l, t, r - l, b - t)
  const level = detailLevel(scale)
  for (const [type, color, width] of [
    ['校', '#e1e8bf'],
    ['绿', '#ccdaa4'],
    ['水', '#a1d4de'],
    ['径', '#fffef8', 4],
    ['街', '#e0d7c8', 11],
    ['街', 'white', 9],
    ['路', '#e8d9bb', 15],
    ['路', '#fffdf6', 12],
    ['楼', '#dfd4ce'],
  ]) {
    if (level <= 1 && type === '街' && width === 11) continue
    ctx.fillStyle = ctx.strokeStyle = color
    // 远景中保留主路和街道的像素宽度，避免缩成断续的细线。
    const minWidth =
      type === '路' ? (width === 15 ? 2.6 : 1.7) : type === '街' ? (width === 11 ? 1.5 : 1) : 0.8
    ctx.lineWidth = width ? Math.max(width, minWidth / scale) : 1
    for (const [path, a, b, c, d, height, minLevel] of shapes[type] || []) {
      if (minLevel > level || a > right + 90 || c < x - 90 || b > bottom + 90 || d < y - 90)
        continue
      if (type === '楼' && Math.max(c - a, d - b) * scale < 2.5) continue
      if (width) ctx.stroke(path)
      else if (!baseOnly && type === '楼' && level >= 2) {
        ctx.save()
        const raised = Math.min(12, Math.max(0, scale - 1) * height * 0.15)
        ctx.fillStyle = '#baa6a1'
        ctx.translate(0, 2)
        ctx.fill(path)
        ctx.translate(0, -2)
        if (state === 'route' && height) {
          ctx.save()
          ctx.translate(
            Math.max(
              -90,
              Math.min(90, (Math.tan(((hour - 12.4) * Math.PI) / 12) * height) / 0.924),
            ),
            -height * 0.414,
          )
          ctx.fillStyle = '#402e6529'
          ctx.fill(path)
          ctx.restore()
        }
        ctx.translate(0, -raised)
        ctx.fillStyle = color
        ctx.fill(path)
        ctx.strokeStyle = 'white'
        ctx.stroke(path)
        ctx.restore()
      } else ctx.fill(path)
    }
  }
  if (baseOnly) {
    ctx.restore()
    return
  }
  function stroke(points, color, width, dash = []) {
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for (const p of points.slice(1)) ctx.lineTo(...p)
    ctx.lineWidth = width / scale
    ctx.strokeStyle = color
    ctx.setLineDash(dash.map((n) => n / scale))
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (scale >= 0.35 && state !== 'route') {
    const used = []
    ctx.setLineDash([])
    ctx.textAlign = 'center'
    ctx.font = 11 / scale + 'px Microsoft YaHei'
    ctx.fillStyle = '#85756a'
    ctx.strokeStyle = '#fffdf5'
    ctx.lineWidth = 3 / scale
    for (const [a, b, n] of atlas.roads) {
      if (!n || n === '台阶' || n.length > 9) continue
      const p = planner.pos[a],
        q = planner.pos[b],
        x0 = (p[0] + q[0]) / 2,
        y0 = (p[1] + q[1]) / 2
      if (x0 < x || x0 > right || y0 < y || y0 > bottom || metric(p, q) * scale < 55) continue
      if (used.some((v) => metric(v, [x0, y0]) * scale < 160)) continue
      used.push([x0, y0])
      ctx.save()
      ctx.translate(x0, y0)
      ctx.rotate(Math.atan((q[1] - p[1]) / (q[0] - p[0])))
      ctx.strokeText(n, 0, 0)
      ctx.fillText(n, 0, 0)
      ctx.restore()
    }
  }
  if (scale < 0.22 && state !== 'route') {
    for (const [line, stops] of Object.entries(atlas.lines))
      stroke(
        stops.flatMap((p) => p[5]),
        lineColors[line] + '99',
        2,
      )
  }
  if (['reach', 'near'].includes(state)) {
    ctx.beginPath()
    for (const [a, b] of visibleRoads) {
      ctx.moveTo(...a)
      ctx.lineTo(...b)
    }
    ctx.lineWidth = Math.max(26, 6 / scale)
    ctx.strokeStyle = '#8b46d941'
    ctx.stroke()
    ctx.lineWidth = Math.max(3, 1 / scale)
    ctx.strokeStyle = '#7133bdad'
    ctx.stroke()
  }
  if (state === 'route' && plans[mode]) {
    const p = planner.pos,
      plan = plans[mode]
    const coords = (e) => [p[e.a], ...(e.pts || []), p[e.b]]
    for (const other of plans)
      if (other !== plan) for (const e of other.steps) stroke(coords(e), '#998ea4', 3)
    for (const e of plan.steps) stroke(coords(e), '#fffdf9', 9)
    for (const e of plan.steps)
      stroke(
        coords(e),
        e.kind === 'ride' ? lineColors[e.line] : '#6027a9',
        5,
        e.kind === 'walk' || e.kind === 'ride' ? [] : [3, 6],
      )
    if (plan.mode !== 'rail')
      for (const i of [start, end]) stroke([xy(i), p[anchor(i).id]], '#563270', 3, [3, 6])
    for (const e of plan.steps)
      if (e.kind === 'ride') {
        ctx.beginPath()
        ctx.arc(...p[e.b], 4 / scale, 0, Math.PI * 2)
        ctx.fillStyle = 'white'
        ctx.fill()
        ctx.lineWidth = 2 / scale
        ctx.strokeStyle = lineColors[e.line]
        ctx.stroke()
      }
  }
  if (recording() && trace.length > 1) stroke(trace, '#c15920', 5, [6, 5])
  ctx.restore()
}
