/* global map, icon, places, start, end, state, chosen, mealIds, recording, manualIds, next */
/* global minutes, radius, plans, mode, planner, dx, dy, scale, baseScale, esc */
'use strict'
const circle = (x, y, r, c) =>
  '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/>'
function label(x, y, t, c = '#52666a', size = 14, angle = 0, bold = 600) {
  return (
    '<text transform="translate(' +
    x +
    ' ' +
    y +
    ') rotate(' +
    angle +
    ')" text-anchor="middle" fill="' +
    c +
    '" font-size="' +
    size +
    '" font-weight="' +
    bold +
    '" stroke="#ffffffea" stroke-width="3.5" paint-order="stroke">' +
    t +
    '</text>'
  )
}
const world = document.createElementNS(map.namespaceURI, 'g')
world.id = 'world'
map.append(world)
const markers = []
let markerCandidates = [],
  transfers = [],
  lastLayout = 0,
  lastDetail = -1

function makeMarker() {
  const node = document.createElementNS(map.namespaceURI, 'g')
  world.append(node)
  return node
}

// 只在业务状态变化时更新图标内容。平移不改变地标之间的距离，也不需要重新避让。
function prepareMarkers() {
  while (markers.length > places.length) markers.pop()?.node.remove()
  const active = state === 'route'
  const foodIds = state === 'near' ? mealIds : null
  markerCandidates = []
  places.forEach(([title, x, y, kind], i) => {
    if (i === 12) return
    if (!markers[i]) {
      const node = makeMarker()
      node.setAttribute('class', 'poi')
      node.setAttribute('color', 'white')
      node.dataset.place = i
      markers[i] = { node }
    }
    const marker = markers[i]
    const focus = (active && (i === start || i === end)) || (state === 'place' && chosen === i)
    const key = i === start && !focus
    const text =
      active && focus
        ? i === start
          ? '起点'
          : '终点'
        : title.length > 12
          ? title.slice(0, 11) + '…'
          : title
    const style = [text, kind, key, focus].join('/')
    if (marker.style !== style) {
      marker.style = style
      const color = focus
        ? '#582598'
        : {
            shop: '#436561',
            rail: '#136881',
            food: '#c4582e',
            uni: '#65439a',
            tree: '#56713c',
            pin: '#62566b',
          }[kind] || '#65439a'
      const glyph = key
        ? circle(0, 0, 23, '#732dda38') + circle(0, 0, 12, 'white') + circle(0, 0, 9, '#7525d7')
        : circle(0, 2, 15, '#24383e27') +
          circle(0, 0, 15, 'white') +
          circle(0, 0, 13, color) +
          '<g transform="translate(-8 -8)">' +
          icon(kind, 16) +
          '</g>'
      marker.node.innerHTML =
        glyph +
        label(
          0,
          kind === 'rail' && !active ? -21 : 33,
          esc(text),
          focus ? '#532198' : '#3e304c',
          14,
        )
    }
    if (
      recording() ||
      (active && !focus) ||
      (manualIds.has(i) && ![start, end, next, chosen].includes(i)) ||
      (foodIds && !foodIds.has(i) && i !== start && i !== next) ||
      (state === 'reach' && minutes(start, i) > radius)
    ) {
      marker.node.style.display = 'none'
      return
    }
    marker.x = x
    marker.y = y
    // 先布置轨道站和起终点，普通兴趣点只占用余下空间。
    marker.priority = key || focus || kind === 'rail'
    marker.minScale = marker.priority || foodIds || state === 'reach' ? 0 : i >= 16 ? 0.65 : 0.27
    markerCandidates.push(marker)
  })
  markerCandidates.sort((a, b) => b.priority - a.priority)
  if (state === 'place' && markers[chosen]) {
    const pin = markers[chosen].node
    if (world.lastChild !== pin) world.append(pin)
  }
  const changes = active ? plans[mode]?.steps.filter((e) => e.kind === 'transfer') || [] : []
  while (transfers.length > changes.length) transfers.pop().node.remove()
  changes.forEach((e, i) => {
    const marker = (transfers[i] ??= { node: makeMarker() })
    ;[marker.x, marker.y] = planner.pos[e.b]
    if (marker.station !== e.station) {
      marker.station = e.station
      marker.node.innerHTML =
        circle(0, 0, 7, '#45225d') +
        circle(0, 0, 4, '#eaf587') +
        label(0, -14, esc(e.station) + '换乘', '#46235c', 14)
    }
  })
  lastLayout = 0
}

function positionMarkers() {
  world.setAttribute('transform', 'translate(' + dx + ' ' + dy + ') scale(' + scale + ')')
  // 常用区间直接随整张地图缩放；极端比例下限制图标大小，保证可点按且不遮挡道路。
  const layoutScale = Math.max(scale / 1.6, Math.min(baseScale(), scale / 0.7))
  const detail = scale < 0.27 ? 0 : scale < 0.65 ? 1 : scale < 1.2 ? 2 : 3
  if (lastLayout === layoutScale && lastDetail === detail) return
  lastLayout = layoutScale
  lastDetail = detail
  const occupied = new Map()
  const place = ({ node, x, y }) => {
    node.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + 1 / layoutScale + ')')
  }
  for (const m of markerCandidates) {
    const x = m.x * layoutScale,
      y = m.y * layoutScale
    const col = Math.floor(x / 94),
      row = Math.floor(y / 55)
    let visible = scale >= m.minScale
    // 只需检查周围九格，窗口边界不参与判断，平移时不会换一批标签。
    if (visible && !m.priority) {
      for (let i = col - 1; i <= col + 1 && visible; i++) {
        for (let j = row - 1; j <= row + 1; j++) {
          const other = occupied.get(i * 10000 + j)
          if (other && Math.abs(other.x - x) < 94 && Math.abs(other.y - y) < 55) {
            visible = false
            break
          }
        }
      }
    }
    const display = visible ? '' : 'none'
    if (m.node.style.display !== display) m.node.style.display = display
    if (!visible) continue
    occupied.set(col * 10000 + row, { x, y })
    place(m)
  }
  transfers.forEach(place)
}
