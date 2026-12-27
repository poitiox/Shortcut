/* global places, mergePlaces, inArea, state, results, draw, btn, updateReach, refresh, show */
/* global start:writable, end:writable, chosen:writable, next:writable, manualIds, snaps */
'use strict'

let directoryMessage = '使用离线地点目录'
let retryDirectory = false
let hasFallback = false

function replaceFallback(catalog) {
  const local = new Set(atlas.places)
  const selected = [start, end, state === 'place' ? chosen : end, next].map((id) => places[id])
  const pins = [...manualIds].map((id) => places[id])
  const kept = places.filter((place) => !local.has(place))
  places.splice(0, places.length, ...kept)
  mergePlaces(places, catalog)
  // Keep a missing endpoint as a temporary pin, not a searchable business listing.
  const remapped = new Map()
  function resolve(place) {
    if (remapped.has(place)) return remapped.get(place)
    const [name, x, y] = place
    let id = places.indexOf(place)
    if (id < 0) id = places.findIndex((p) => p[0] === name && Math.hypot(p[1] - x, p[2] - y) < 20)
    if (id < 0) {
      const pin = ['原选点', x, y, 'pin', '该地点已从目录移除，保留原坐标']
      pins.push(pin)
      id = places.push(pin) - 1
    }
    remapped.set(place, id)
    return id
  }
  ;[start, end, chosen, next] = selected.map(resolve)
  manualIds.clear()
  for (const pin of pins) manualIds.add(places.indexOf(pin))
  snaps.clear()
}

function directoryStatus() {
  return (
    '<div id="directory-status" role="status"><span>' +
    directoryMessage +
    '</span>' +
    (retryDirectory ? btn('retry-directory', '重试') : '') +
    '</div>'
  )
}

function validPlace(entry) {
  if (!Array.isArray(entry) || entry.length !== 5) return false
  const [title, x, y, kind, detail] = entry
  return (
    typeof title === 'string' &&
    title.trim().length > 0 &&
    title.length <= 64 &&
    typeof detail === 'string' &&
    detail.length <= 200 &&
    !/[<>]/.test(title + detail) &&
    ['food', 'shop', 'pin', 'uni', 'tree'].includes(kind) &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    inArea([x, y])
  )
}

async function refreshDirectory() {
  retryDirectory = false
  directoryMessage = '正在更新地点目录，可先选择校园和地铁站'
  if (state === 'search') results()
  let catalog = atlas.places
  try {
    const response = await fetch('./api/places.json', { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const entries = await response.json()
    if (!Array.isArray(entries) || entries.length > 5000 || !entries.every(validPlace)) {
      directoryMessage = '目录格式异常，已使用离线地点'
      retryDirectory = true
    } else if (!entries.length) {
      directoryMessage = '目录为空，已使用离线地点'
      retryDirectory = true
    } else {
      catalog = entries
      directoryMessage = '地点目录已更新'
    }
  } catch {
    retryDirectory = true
    directoryMessage = '更新失败，已使用离线地点'
  }
  const replacing = hasFallback && !retryDirectory
  if (replacing) replaceFallback(catalog)
  else if (!hasFallback) mergePlaces(places, catalog)
  hasFallback = retryDirectory
  if (state === 'search') results()
  if (replacing && ['near', 'place', 'route'].includes(state)) return show(state)
  if (state === 'reach') updateReach()
  else if (state === 'near') refresh()
  else draw()
}

if (location.protocol !== 'file:') refreshDirectory()
