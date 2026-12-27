/* global extendPlaces, optionsFor, anchor, metric, routeContent, trace:writable */
/* global planner, journeyMinutes, reachableSegments, isMealBudgetValid, stopWatch, fixToken:writable, records, trackPanel */
/* global trackAction, inArea, snaps, stopMotion, fit, draw, tap, dx, dy, scale */
/* global directoryStatus, refreshDirectory */
const $ = (id) => document.getElementById(id),
  map = $('map'),
  panel = $('panel'),
  q = $('q')
const icons = {
  shop: 'M4 10v11h16V10M3 10l2-7h14l2 7M3 10q3 5 6 0 3 5 6 0 3 5 6 0M9 21v-6h6v6',
  rail: 'M5 17h14V4H5ZM5 11h14M9 7h6M8 14h1m6 0h1M8 17l-3 4m11-4 3 4',
  loc: 'M12 1v4m0 14v4M1 12h4m14 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  search: 'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0m-2 5 6 6',
  close: 'M6 6l12 12M6 18 18 6',
  arrow: 'm9 5 7 7-7 7',
  food: 'M4 3v6q0 4 6 0V3M7 3v18M18 21V3q-6 4-4 11h4',
  pin: 'M12 22Q-3 8 7 4a8 8 0 0 1 10 0Q27 8 12 22M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  uni: 'm2 8 10-5 10 5H2m3 4v6m5-6v6m4-6v6m5-6v6M2 21h20',
  route: 'M4 19h12a4 4 0 0 0 0-8H8a3 3 0 0 1 0-6h10m-3-3 4 3-4 3',
  check: 'M4 12l5 5L20 5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  tree: 'M12 21v-6M12 2 5 11h3l-5 5h18l-5-5h3Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1 1m14 14 1 1M4 20l1-1M19 5l1-1',
}
function icon(k, n = 20) {
  return (
    '<svg width="' +
    n +
    '" height="' +
    n +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    icons[k] +
    '"/></svg>'
  )
}
$('go').innerHTML = icon('search', 22)
$('locate').innerHTML = icon('loc', 26)
const places = [
  ['致腾楼', 202, 653, 'uni', '深圳大学沧海校区 · 楼位按校图比对'],
  ['深圳清华大学研究院', 825, 356, 'uni', '高新南九道附近 · 楼体位置，入口待核实'],
  ['图书馆南馆', 116, 57, 'uni', '深圳大学 · 粤海校区'],
  ['致诚门', 497, 570, 'pin', '校图所示 · 通行待核实'],
  ['南校区餐厅', 593, 190, 'food', '校内餐饮 · 营业待核实'],
  ['草原羊面馆', 867, 550, 'food', '周边面食 · 营业待核实'],
  ['星巴克', 518, 601, 'food', '咖啡 · 营业待核实'],
  ['上文山湖', -117, 134, 'tree', '粤海校区'],
  ['致理楼', 524, 372, 'uni', '沧海校区'],
  ['湾区创新大厦', 795, 430, 'uni', '粤兴五道附近'],
  ['南区运动广场', 367, 128, 'tree', '运动场地'],
  ['致远门', 372, 323, 'pin', '校图所示 · 通行待核实'],
  ['深圳清华大学研究院其他楼址', 825, 356, 'uni', '楼址未确认 · 请核对具体大楼'],
  ['致恒门', 342, 730, 'pin', '校图所示 · 通行待核实'],
  ['致信楼', 298, 487, 'uni', '沧海校区'],
  ['听山餐厅', -102, 348, 'food', '校内餐饮 · 营业待核实'],
]
let state = '',
  start = 0,
  end = 1,
  chosen = 1,
  mode = 0,
  hour = 12,
  travel = 'fast',
  radius = 10,
  plans = [],
  visibleRoads = [],
  swapping = false,
  budget = 40,
  stay = 20,
  next = 0,
  walkOnly = false
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const placeName = (i) => places[i][0],
  xy = (i) => places[i].slice(1, 3)
extendPlaces(places)
const manualIds = new Set()
let manualCount = 0
const recording = () => ['walking', 'preview', 'inspect', 'verify', 'reject'].includes(state)
function route() {
  plans = optionsFor(start, end, hour, walkOnly)
  if (mode >= plans.length) mode = 0
  panel.innerHTML = routeContent(plans, mode, start, end, hour)
}
function transport() {
  return (
    '<div class="options">' +
    btn('fast', '步行 + 地铁', travel === 'fast' ? 'active' : '') +
    btn('walk', '仅步行', travel === 'walk' ? 'active' : '') +
    '</div>'
  )
}
function minutes(i, j, reverse = false) {
  return i === j ? 0 : journeyMinutes(planner, anchor(i), anchor(j), travel, reverse)
}

function coverage() {
  const from = anchor(start)
  if (state === 'reach') return reachableSegments(planner, from, travel, radius)
  const to = anchor(next)
  if (!to || !isMealBudgetValid(budget, stay)) return []
  return reachableSegments(planner, from, travel, budget - stay, to)
}

function center() {
  if (recording() && trace.length) return fit(trace)
  if (state === 'route' && plans[mode]) {
    const all = [xy(start), xy(end)]
    for (const e of plans[mode].steps)
      all.push(planner.pos[e.a], planner.pos[e.b], ...(e.pts || []))
    return fit(all)
  }
  if (['reach', 'near'].includes(state)) {
    visibleRoads = coverage()
    return fit([xy(start), ...visibleRoads.flat()])
  }
  stopMotion()
  draw()
}
const btn = (a, t, cl = 'soft', attributes = '') =>
  '<button data-a="' + a + '" class="' + cl + '" ' + attributes + '>' + t + '</button>'
const main = (a, t) => btn(a, t, 'primary wide')
const row = (a, k, t, s) =>
  btn(
    a,
    '<div class="glyph">' +
      icon(k) +
      '</div><span>' +
      t +
      '<small>' +
      s +
      '</small></span>' +
      icon('arrow', 16),
    'row',
  )
const head = (title, tag, back = 'home') =>
  '<div class="head"><div><small>' +
  tag +
  '</small><h2>' +
  title +
  '</h2></div><button data-a="' +
  back +
  '" aria-label="关闭">' +
  icon('close') +
  '</button></div>'
const msg = (s, w = false) => '<div class="good ' + (w ? 'warn' : '') + '">' + s + '</div>'
const normalizeSearch = (text) =>
  text
    .toLowerCase()
    .replace(/地铁站/g, '站')
    .replace(/[\s·-]/g, '')
const business = (i) => ['food', 'shop'].includes(places[i][3])
function placeRow(i) {
  const distance = Math.round(metric(xy(start), xy(i)))
  return row(
    'p' + i,
    places[i][3],
    placeName(i),
    places[i][4] + (business(i) ? ' · 直线 ' + distance + ' 米' : ''),
  )
}
function relatedPlaces(id) {
  if (!business(id)) return ''
  const same = places
    .map((_, i) => i)
    .filter((i) => i !== id && business(i) && metric(xy(i), xy(id)) < 25)
  return same.length ? '<p>同楼或相邻店铺</p>' + same.map(placeRow).join('') : ''
}
function results() {
  const term = normalizeSearch(q.value.trim())
  const ids = places
    .map((_, i) => i)
    .filter((i) => !manualIds.has(i) || [start, end, next, chosen].includes(i))
    .filter((i) => {
      const aliases = [1, 12].includes(i)
        ? '清华研究院清华大学研究所'
        : places[i][3] === 'food'
          ? '餐饮美食吃饭'
          : places[i][3] === 'shop'
            ? '生活店铺'
            : ''
      return normalizeSearch(placeName(i) + aliases + places[i][4]).includes(term)
    })
  if (term) {
    const rank = (i) =>
      [term, term + '站'].includes(normalizeSearch(placeName(i)))
        ? 0
        : normalizeSearch(placeName(i)).startsWith(term)
          ? 1
          : 2
    ids.sort((a, b) => rank(a) - rank(b) || metric(xy(start), xy(a)) - metric(xy(start), xy(b)))
  }
  panel.scrollTop = 0
  panel.innerHTML =
    head(
      term ? '搜索结果' : '常用地点',
      '深圳大学周边 · ' + (swapping ? '选择起点' : '含地铁站') + '',
    ) +
    directoryStatus() +
    (!term
      ? '<div class="categories">' +
        ['餐饮', '咖啡', '便利店', '超市', '药店', '生活']
          .map((t) => btn('find-' + t, t))
          .join('') +
        '</div>'
      : '') +
    (ids.length
      ? ids
          .slice(0, term ? ids.length : 6)
          .map(placeRow)
          .join('')
      : '<p>没有匹配地点，请换个关键词或点击地图选点。</p>' + btn('home', '返回地图'))
}
let mealIds = new Set()
function refresh() {
  budget = $('budget').valueAsNumber
  stay = $('stay').valueAsNumber
  next = Number($('next').value)
  const valid = isMealBudgetValid(budget, stay)
  const meals = []
  if (valid) {
    places.forEach((place, id) => {
      if (place[3] !== 'food') return
      const outward = minutes(start, id)
      const onward = minutes(id, next, true)
      const total = outward + stay + onward
      if (total <= budget) meals.push({ id, outward, onward, total })
    })
    meals.sort((a, b) => a.total - b.total)
  }
  mealIds = new Set(meals.map((meal) => meal.id))
  $('list').innerHTML = !valid
    ? msg('请输入整数分钟，总时间须大于零，停留须在零与总时间之间。', true)
    : meals.length
      ? meals
          .map(({ id, total, outward, onward }) =>
            row(
              'p' + id,
              'food',
              esc(placeName(id)) + ' · ' + total + ' 分钟',
              '去程 ' + outward + ' 分 + 停留 ' + stay + ' 分 + 后程 ' + onward + ' 分',
            ),
          )
          .join('')
      : msg('时间不够，试试增加总时间或缩短停留。', true)
  center()
}
function updateReach() {
  radius = +$('radius').value
  $('minutes').textContent = radius + ' 分钟'
  let ids = places
    .map((_, i) => i)
    .filter((i) => !manualIds.has(i) && i !== start && i !== 12 && minutes(start, i) <= radius)
    .sort((a, b) => minutes(start, a) - minutes(start, b))
  $('hits').innerHTML =
    '<h3>' +
    ids.length +
    ' 个可达地点</h3>' +
    ids
      .map((i) =>
        row('p' + i, places[i][3], placeName(i), minutes(start, i) + ' 分钟 · ' + places[i][4]),
      )
      .join('')
  center()
}
function show(s) {
  if (s === 'place' && !swapping && state !== 'place' && state !== 'route')
    walkOnly = (state === 'near' || state === 'reach') && travel === 'walk'
  if (state === 'walking' && s !== 'walking') stopWatch()
  if (state === 'loc' && s !== 'loc') fixToken++
  if (!['walking', 'preview', 'inspect', 'verify', 'reject'].includes(s)) trace = []
  if (!['search', 'place'].includes(s)) swapping = false
  clearTimeout(tap)
  state = s
  panel.className = s === 'search' ? 'searching' : ''
  document.body.className = s ? 'open ' + (s === 'search' ? 'find' : '') : ''
  if (s !== 'search') {
    q.blur()
    q.value = ''
  }
  panel.scrollTop = 0
  if (!s) panel.innerHTML = ''
  if (s === 'search') results()
  if (s === 'loc')
    panel.innerHTML =
      head(placeName(start), '当前起点 · 点击下方按钮获取定位') +
      row('reach', 'clock', '时间可达范围', '按时间查看沿路网可达的地点') +
      row('search', 'search', '选择目的地', '搜索校内与周边地点') +
      row('near', 'clock', '附近吃什么', '按往返和停留时间筛选餐饮') +
      row('record', 'route', '贡献步行轨迹', '设备定位或导入 GPX') +
      row('review', 'check', '近路核验', '本机维护 · ' + records.length + ' 条记录') +
      main('gps', '获取我的位置')
  if (s === 'reach') {
    panel.innerHTML =
      head('时间可达范围', '从 ' + placeName(start) + ' 出发 · 单程估算', 'loc') +
      transport() +
      '<div class="box"><label>出行时间 <b id="minutes"></b></label><input type="range" aria-label="出行分钟" id="radius" min="1" max="60" value="' +
      radius +
      '"><small>紫色为可达道路及邻域 · 约 75 米／分钟</small></div>' +
      btn('near', '扣除停留和返程，找附近餐饮', 'primary wide') +
      '<div id="hits"></div>'
    updateReach()
  }
  if (s === 'deny')
    panel.innerHTML =
      head('无法定位', '定位权限未开启') +
      msg('可点击地图设置起点，或搜索地点手动选择。', true) +
      main('search', '手动选点')
  if (s === 'place')
    panel.innerHTML =
      head(placeName(chosen), '地点详情') +
      '<p>' +
      places[chosen][4] +
      '</p>' +
      (chosen === 12
        ? msg('入口尚未核实，暂不提供步行规划。', true)
        : '<div class="actions">' +
          btn('start', '设为起点') +
          btn('plan', icon('route') + '去这里', 'primary') +
          '</div>') +
      relatedPlaces(chosen)
  if (s === 'outside')
    panel.innerHTML = head('当前位置超出地图范围', '离线区域有限') + main('search', '手动选择起点')
  if (s === 'route') route()
  if (s === 'near') {
    if (!isMealBudgetValid(budget, stay)) {
      budget = 40
      stay = 20
    }
    panel.innerHTML =
      head('附近吃什么', '从 ' + placeName(start) + ' 出发 · 路网估算', 'loc') +
      transport() +
      '<div class="box"><label>总时间（分）<input id="budget" type="number" value="' +
      budget +
      '"></label><label>停留（分）<input id="stay" type="number" value="' +
      stay +
      '"></label><label>下一站<select id="next">' +
      [
        ...new Set([
          start,
          0,
          2,
          8,
          1,
          end,
          ...places.map((p, i) => (p[3] === 'rail' ? i : null)).filter((i) => i != null),
        ]),
      ]
        .map(
          (i) =>
            '<option value="' +
            i +
            '" ' +
            (next === i ? 'selected' : '') +
            '>' +
            placeName(i) +
            '</option>',
        )
        .join('') +
      '</select></label></div><div id="list"></div>'
    refresh()
  }
  trackPanel(s)
  if (s !== 'reach' && s !== 'near') center()
}
function act(a) {
  if (a === 'retry-directory') return refreshDirectory()
  if (a !== 'gps') fixToken++
  if (trackAction(a)) return
  if (a === 'fast' || a === 'walk') {
    travel = a
    show(state)
    return
  }
  if (a === 'reverse') {
    ;[start, end] = [end, start]
    next = start
    mode = 0
    show('route')
    return
  }
  if (/^p\d+$/.test(a)) {
    chosen = +a.slice(1)
    show('place')
    return
  }
  if (/^m\d$/.test(a)) {
    mode = +a.slice(1)
    route()
    center()
    return
  }
  if (a === 'steps') {
    $('steps').hidden = !$('steps').hidden
    panel.querySelector('[data-a=steps]').setAttribute('aria-expanded', String(!$('steps').hidden))
    panel.scrollTop = $('steps').hidden ? 0 : panel.scrollHeight
    return
  }
  if (a.startsWith('find-')) {
    q.value = a.slice(5)
    results()
    return
  }
  if (a === 'search') {
    q.focus()
    show('search')
    return
  }
  if (a === 'start') {
    start = chosen
    next = start
    mode = 0
    show(swapping ? 'route' : 'loc')
    return
  }
  if (a === 'plan') {
    end = chosen
    mode = 0
    show('route')
    return
  }
  if (a === 'back') {
    chosen = end
    show('place')
    return
  }
  if (a === 'swap') {
    swapping = true
    show('search')
    q.focus()
    return
  }
  if (a === 'near') next = start
  if (a === 'home') return show('')
  show(a)
}
document.addEventListener('click', (e) => {
  let b = e.target.closest('[data-a]')
  if (b) act(b.dataset.a)
})
q.onfocus = () => show('search')
q.oninput = results
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') act('home')
  if (e.key === 'Enter' && document.activeElement === q) panel.querySelector('.row')?.click()
})
panel.oninput = (e) => {
  if (e.target.id === 'radius') {
    updateReach()
    return
  }
  if (e.target.id === 'time') {
    hour = +e.target.value
    $('hour').textContent = hour + ':00'
    draw()
  } else if (state === 'near') refresh()
}
panel.onchange = (e) => {
  if (e.target.id === 'time') {
    route()
    center()
  }
}
function selectPoint(x, y) {
  const point = [(x - dx) / scale, (y - dy) / scale]
  if (!inArea(point) || recording()) return
  // 已用作起终点的位置不能被下一次点选覆盖。
  chosen = [...manualIds].find((i) => ![start, end, next].includes(i)) ?? places.length
  manualIds.add(chosen)
  snaps.delete(chosen)
  places[chosen] = ['地图选点 ' + ++manualCount, ...point, 'pin', '手动选择的位置']
  show('place')
}
