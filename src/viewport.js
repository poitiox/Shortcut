/* global settle, preview, prepareMarkers, paint, positionMarkers, panel, state, chosen, xy */
/* global map, act, selectPoint, settleView */
'use strict'
const mobile = () => innerWidth <= 700
let dx = 0,
  dy = 0,
  scale = 1
const baseScale = () =>
  Math.min(innerWidth / (mobile() ? 820 : 1050), innerHeight / (mobile() ? 980 : 830))
let frame = 0,
  wheelTarget = null
function stopMotion() {
  cancelAnimationFrame(frame)
  frame = 0
  wheelTarget = null
}
function moveView(x, y, size, duration = 340) {
  stopMotion()
  clearTimeout(settle)
  const fromX = dx,
    fromY = dy,
    fromScale = scale
  let previous,
    elapsed = 0
  function step(now) {
    // 首屏初始化或恢复后台标签页后，不让单个迟到的帧跳过整段动画。
    if (previous != null) elapsed += Math.min(48, now - previous)
    previous = now
    const t = Math.min(1, elapsed / duration)
    // 位移和比例使用相同进度，缩放锚点才不会漂移。
    const f = 1 - (1 - t) ** 3
    dx = fromX + (x - fromX) * f
    dy = fromY + (y - fromY) * f
    scale = fromScale + (size - fromScale) * f
    if (t < 1) {
      preview()
      frame = requestAnimationFrame(step)
    } else {
      stopMotion()
      finishView()
    }
  }
  if (!duration || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dx = x
    dy = y
    scale = size
    if (pointers.size === 2) preview()
    else finishView()
  } else {
    frame = requestAnimationFrame(step)
  }
}
function fit(points) {
  if (!points.length) return draw()
  prepareMarkers()
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const [x, y] of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const w = mobile() ? innerWidth : innerWidth - 440
  const h = mobile() ? Math.max(120, innerHeight * 0.46 - 90) : innerHeight
  const size = Math.min(
    Math.max(1, w - 84) / (right - left + 10),
    (h - 85) / (bottom - top + 10),
    mobile() ? w / 380 : 1.35 * Math.min(w / 1050, h / 830),
  )
  moveView(
    innerWidth - w / 2 - ((left + right) / 2) * size,
    (mobile() ? innerHeight * 0.24 + 32 : h / 2) - ((top + bottom) / 2) * size,
    Math.max(0.001, size),
  )
}
function draw() {
  prepareMarkers()
  finishView()
}
function finishView() {
  paint()
  positionMarkers()
  if (state === 'place') {
    const [x, y] = xy(chosen)
    panel.classList.toggle(
      'opposite',
      mobile() ? y * scale + dy > innerHeight / 2 : x * scale + dx < 435 && y * scale + dy < 360,
    )
  }
}
let pointers = new Map(),
  timer,
  gestureStart,
  moved = false,
  dist = 0
const gap = () => {
  let [a, b] = pointers.values()
  return Math.hypot(a.x - b.x, a.y - b.y)
}
// 缩小到数据边界时优先露出尚未看到的部分，整幅地图可见后停止缩小。
function zoomTarget(x, y, requested, view) {
  const [l, t, r, b] = atlas.bounds
  const fitScale = Math.min(innerWidth / (r - l), innerHeight / (b - t))
  const size = Math.min(baseScale() * 4, Math.max(fitScale, requested))
  const ratio = size / view.size
  function offset(value, anchor, low, high, span) {
    const projected = anchor + (value - anchor) * ratio
    if (ratio > 1) return projected
    if ((high - low) * size <= span + 0.001) return (span - (low + high) * size) / 2
    return Math.min(-low * size, Math.max(span - high * size, projected))
  }
  return {
    x: offset(view.x, x, l, r, innerWidth),
    y: offset(view.y, y, t, b, innerHeight),
    size,
  }
}
function zoomAt(x, y, size, duration) {
  const target = zoomTarget(x, y, size, { x: dx, y: dy, size: scale })
  moveView(target.x, target.y, target.size, duration)
}
// 滚轮输入可能比刷新频率更高。新输入只更新目标，不能反复取消首帧。
function advanceWheel(now) {
  const target = wheelTarget
  const dt = Math.max(1, Math.min(40, now - target.last))
  target.last = now
  const done =
    Math.abs(target.size / scale - 1) < 0.0005 ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  const f = done ? 1 : 1 - Math.exp(-dt / 46)
  dx += (target.x - dx) * f
  dy += (target.y - dy) * f
  scale += (target.size - scale) * f
  preview()
  if (done) {
    stopMotion()
    settleView()
  } else frame = requestAnimationFrame(advanceWheel)
}
map.onwheel = (e) => {
  e.preventDefault()
  clearTimeout(tap)
  clearTimeout(settle)
  if (!wheelTarget) {
    stopMotion()
    wheelTarget = { x: dx, y: dy, size: scale, last: performance.now() - 12 }
    frame = requestAnimationFrame(advanceWheel)
  }
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
  const requested = wheelTarget.size * Math.exp(-e.deltaY * unit * 0.0015)
  Object.assign(wheelTarget, zoomTarget(e.clientX, e.clientY, requested, wheelTarget))
}
let tap

map.onkeydown = (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || !['+', '=', '-'].includes(event.key)) return
  event.preventDefault()
  const factor = event.key === '-' ? 1 / 1.4 : 1.4
  zoomAt(innerWidth / 2, innerHeight / 2, scale * factor, 0)
}
map.ondblclick = (e) => {
  clearTimeout(tap)
  zoomAt(e.clientX, e.clientY, scale * 1.4, 260)
}
map.onpointerdown = (e) => {
  if (e.button !== 0) return
  stopMotion()
  clearTimeout(settle)
  clearTimeout(tap)
  map.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  clearTimeout(timer)
  if (pointers.size > 1) {
    dist = gap()
    moved = true
    return
  }
  gestureStart = [e.clientX, e.clientY, dx, dy, e.target.closest('[data-place]')?.dataset.place]
  moved = false
  timer = setTimeout(() => {
    moved = true
    selectPoint(gestureStart[0], gestureStart[1])
  }, 550)
}
map.onpointermove = (e) => {
  const previous = pointers.get(e.pointerId)
  if (!previous) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2) {
    let n = gap()
    const [a, b] = pointers.values()
    if (dist) {
      dx += (e.clientX - previous.x) / 2
      dy += (e.clientY - previous.y) / 2
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (scale * n) / dist, 0)
    }
    dist = n
    return
  }
  if (dist) return
  let x = e.clientX - gestureStart[0],
    y = e.clientY - gestureStart[1]
  // The threshold distinguishes a tap only until dragging starts.
  if (moved || Math.hypot(x, y) > 5) {
    moved = true
    clearTimeout(timer)
    const [l, t, r, b] = atlas.bounds
    // 路线总览可能偏向面板一侧，拖动时不强制吸回屏幕中心。
    dx = Math.max(
      Math.min(gestureStart[2], innerWidth / 2 - r * scale),
      Math.min(Math.max(gestureStart[2], innerWidth / 2 - l * scale), gestureStart[2] + x),
    )
    dy = Math.max(
      Math.min(gestureStart[3], innerHeight / 2 - b * scale),
      Math.min(Math.max(gestureStart[3], innerHeight / 2 - t * scale), gestureStart[3] + y),
    )
    preview()
  }
}
map.onpointerup = (e) => {
  clearTimeout(timer)
  if (!pointers.delete(e.pointerId)) return
  if (!pointers.size) {
    dist = 0
    settleView()
  }
  if (!moved && gestureStart[4] != null) act('p' + gestureStart[4])
  else if (!moved) {
    const [x, y] = gestureStart
    tap = setTimeout(() => selectPoint(x, y), 230)
  }
}
map.onpointercancel = () => {
  clearTimeout(timer)
  pointers.clear()
  dist = 0
  settleView()
}
let width = innerWidth,
  height = innerHeight
window.onresize = () => {
  stopMotion()
  dx += (innerWidth - width) / 2
  dy += (innerHeight - height) / 2
  width = innerWidth
  height = innerHeight
  draw()
}
scale = baseScale()
dx = innerWidth / 2 - (mobile() ? 442 : 510) * scale
dy = innerHeight / 2 - 470 * scale
draw()
