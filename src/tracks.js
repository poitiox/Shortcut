/* global planner, group, show, localPoint, inArea, places, start:writable, next:writable, fit */
/* global panel, head, main, btn, state, $, metric, center, detect, msg, row, esc, mode:writable */
'use strict'
const storeKey = 'shortcut.tracks.v1'
let records = [],
  reviews = Object.create(null),
  storageWarning = '',
  trace = [],
  watch = null,
  fixToken = 0,
  selected = null
function validTrace(points) {
  return (
    Array.isArray(points) &&
    points.length >= 4 &&
    points.every(
      (point) =>
        Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) && inArea(point),
    )
  )
}

function restoreTracks() {
  let raw
  try {
    raw = localStorage.getItem(storeKey)
  } catch {
    storageWarning = '无法读取本机轨迹，当前仅使用本次记录。'
    return
  }
  if (raw === null) return
  try {
    const saved = JSON.parse(raw)
    if (
      !Array.isArray(saved?.records) ||
      !saved.records.every(
        (item) => typeof item?.id === 'string' && item.id.length > 0 && validTrace(item.pts),
      )
    )
      throw new Error('Invalid track')
    // Older saves predate the review panel and only contain recordings.
    const history = saved.reviews === undefined ? {} : saved.reviews
    if (
      !history ||
      typeof history !== 'object' ||
      Array.isArray(history) ||
      !Object.values(history).every(
        (item) =>
          ['已开放', '已关闭', '已驳回'].includes(item?.status) &&
          typeof item.note === 'string' &&
          validTrace(item.pts),
      )
    )
      throw new Error('Invalid review')
    records = saved.records
    reviews = Object.assign(Object.create(null), history)
  } catch {
    storageWarning = '本机轨迹数据异常，原数据已保留。新记录仅在本次页面有效。'
  }
}
function sync(save = true) {
  planner.clear()
  for (const item of Object.values(reviews)) {
    if (item.status !== '已开放') continue
    // A newer map may no longer connect both ends of an older path.
    if (!planner.shortcut(item.pts)) {
      item.status = '需重新核验'
      storageWarning = '部分近路无法接入当前路网，原始数据已保留。更改仅在本次页面有效。'
    }
  }
  if (save && !storageWarning)
    try {
      localStorage.setItem(storeKey, JSON.stringify({ records, reviews }))
    } catch {
      storageWarning = '当前浏览器无法保存，仅在本次页面有效。'
      alert(storageWarning)
    }
}
restoreTracks()
sync(false)
function candidates() {
  const items = group(records)
  for (const [id, r] of Object.entries(reviews)) {
    const item = items.find((v) => v.id === id)
    if (item) item.status = r.status
    else if (r.status === '已开放' || r.status === '已关闭')
      items.push({ id, pts: r.pts, count: 0, status: r.status })
  }
  return items
}
function stopWatch() {
  if (watch !== null) navigator.geolocation.clearWatch(watch)
  watch = null
}
function locate() {
  const token = ++fixToken
  if (!navigator.geolocation) {
    show('deny')
    return
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => {
      if (token !== fixToken) return
      const p = localPoint(c.longitude, c.latitude)
      if (!inArea(p)) {
        show('outside')
        return
      }
      places.push(['当前位置', ...p, 'loc', '设备定位 · 精度约 ' + Math.round(c.accuracy) + ' 米'])
      start = next = places.length - 1
      show('loc')
      fit([p])
    },
    () => {
      if (token === fixToken) show('deny')
    },
    { enableHighAccuracy: true, timeout: 9000 },
  )
}
function trackPanel(s) {
  if (s === 'record')
    panel.innerHTML =
      head('贡献步行轨迹', '自愿采集 · 仅本机保存', 'loc') +
      (storageWarning ? msg(storageWarning, true) : '') +
      '<p>用于发现路网缺口。只保存你确认提交的偏离片段，可随时删除。请勿上传他人的位置记录。</p>' +
      main('walking', '同意并开始记录') +
      '<label>或导入自己的 GPX<input type="file" id="gpx" accept=".gpx"></label>'
  if (s === 'walking') {
    panel.innerHTML =
      head('正在记录', '保持此页打开', 'loc') +
      '<p id="samples">等待定位…</p>' +
      main('preview', '结束并预览') +
      btn('loc', '丢弃', 'wide')
    if (!navigator.geolocation) {
      show('deny')
      return
    }
    watch = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        if (state !== 'walking') return
        const p = localPoint(c.longitude, c.latitude)
        if (!inArea(p) || c.accuracy > 35) {
          $('samples').textContent = '超出范围或精度不足'
          return
        }
        if (!trace.length || metric(trace.at(-1), p) > 3) trace.push(p)
        $('samples').textContent = trace.length + ' 个有效位置'
        center()
      },
      () => {
        if (state === 'walking') show('deny')
      },
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }
  if (s === 'preview') {
    const part = detect(planner, trace)
    trace = part || []
    panel.innerHTML =
      head('轨迹预览', '只保留疑似缺失的路段', 'loc') +
      (part
        ? msg('发现一处连续偏离，共 ' + part.length + ' 个位置。') + main('save', '保存候选片段')
        : msg('未发现两端接入已知道路的连续偏离片段。', true)) +
      btn('loc', '丢弃', 'wide')
  }
  if (s === 'review') {
    const items = candidates()
    panel.innerHTML =
      head('近路核验', '本机维护 · 三次独立记录后核验', 'loc') +
      (storageWarning ? msg(storageWarning, true) : '') +
      (items.length
        ? items
            .map((v, i) =>
              row(
                'inspect' + i,
                'route',
                '候选 ' + (i + 1) + ' · ' + v.count + ' 次',
                v.status || (v.count >= 3 ? '待核验' : '样本不足'),
              ),
            )
            .join('')
        : msg('暂无候选，请先记录或导入真实步行轨迹。')) +
      main('record', '贡献轨迹') +
      (records.length ? btn('delete', '删除最近一条记录', 'wide') : '')
  }
  if (s === 'inspect') {
    trace = selected.pts
    const item = reviews[selected.id]
    panel.innerHTML =
      head('候选详情', selected.status || '尚未核验', 'review') +
      msg(selected.count + ' 次独立记录 · 橙色虚线为候选片段') +
      (item ? '<p>' + esc(item.note) + '</p>' : '') +
      (selected.status === '已开放'
        ? main('shut', '关闭通道并重算')
        : selected.count >= 3
          ? main('verify', '现场核验') + btn('reject', '驳回', 'wide')
          : '')
  }
  if (s === 'verify' || s === 'reject') {
    panel.innerHTML =
      head('现场核验', '仅更新本机路网', 'review') +
      '<form id="' +
      s +
      '">' +
      (s === 'verify'
        ? ['两端连接点', '通行层级', '开放条件', '核验日期', '现场说明']
        : ['驳回原因']
      )
        .map(
          (k) =>
            '<label>' +
            k +
            '<input required type="' +
            (k === '核验日期' ? 'date' : 'text') +
            '" maxlength="100"></label>',
        )
        .join('') +
      '<p>仅可确认现场核实、全天允许公开步行的路段。</p><button class="primary wide">' +
      (s === 'verify' ? '确认开放并重算' : '确认驳回') +
      '</button></form>'
  }
}
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const fields = [...e.target.querySelectorAll('input')].map((el) => el.value.trim())
  if (fields.some((v) => !v)) return
  if (e.target.id === 'verify' && !planner.shortcut(selected.pts)) {
    alert('两端未接入有效路网')
    return
  }
  reviews[selected.id] = {
    pts: selected.pts,
    note: fields.join(' · '),
    status: e.target.id === 'verify' ? '已开放' : '已驳回',
  }
  sync()
  mode = 0
  show('route')
})
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'gpx' || !e.target.files.length) return
  const file = e.target.files[0]
  if (file.size > 2000000) {
    alert('请选择 2 MB 以内的轨迹')
    return
  }
  const body = await file.text()
  if (/<!DOCTYPE/i.test(body)) {
    alert('请选择标准 GPX 文件')
    return
  }
  const xml = new DOMParser().parseFromString(body, 'application/xml')
  if (state !== 'record') return
  trace = [...xml.querySelectorAll('trkseg:first-of-type trkpt')]
    .slice(0, 3000)
    .map((n) => localPoint(+n.getAttribute('lon'), +n.getAttribute('lat')))
    .filter(inArea)
  show('preview')
})
function trackAction(a) {
  if (a === 'walking') {
    trace = []
    show(a)
    return true
  }
  if (a === 'gps') {
    document.querySelector('[data-a=gps]').textContent = '正在定位…'
    locate()
    return true
  }
  if (a === 'save') {
    const id = JSON.stringify(trace.map((p) => p.map(Math.round)))
    if (records.some((r) => r.id === id)) {
      alert('该记录已经导入')
      return true
    }
    records.push({ id, pts: trace })
    sync()
    show('review')
    return true
  }
  if (a.startsWith('inspect')) {
    selected = candidates()[+a.slice(7)]
    show('inspect')
    return true
  }
  if (a === 'delete') {
    const removed = records.pop()
    if (removed && reviews[removed.id]) delete reviews[removed.id]
    sync()
    show('review')
    return true
  }
  if (a === 'shut') {
    reviews[selected.id].status = '已关闭'
    sync()
    mode = 0
    show('route')
    return true
  }
  return false
}
