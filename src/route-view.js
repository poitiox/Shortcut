/* global anchor, metric, msg, btn, icon, speed, directions, esc, head, placeName, xy */
'use strict'
function routeContent(plans, mode, start, end, hour) {
  const r = plans[mode],
    a = anchor(start),
    b = anchor(end)
  let content
  if (start === end || metric(xy(start), xy(end)) < 1) content = msg('起终点相同，已到达。')
  else if (!r) content = msg('选点离可连通步行道路太远，或路网不连通。请在邻近道路重新选点。', true)
  else {
    const rail = r.mode === 'rail'
    const cards = plans
      .map((v, i) =>
        btn(
          'm' + i,
          v.title +
            '<strong>' +
            (v.mode === 'rail' ? v.time : Math.ceil(v.time)) +
            ' 分</strong><small>' +
            (v.mode === 'rail' ? '上车至到站' : '步行 ' + Math.round(v.walk) + ' m') +
            '</small>',
          i === mode ? 'active' : '',
          'aria-pressed="' + (i === mode) + '"',
        ),
      )
      .join('')
    const routeName = r.steps
      .filter((e, i) => (rail && i === 0) || ['enter', 'transfer'].includes(e.kind))
      .map((e) => e.line + ' 号线')
      .join(' → ')
    const breakdown = rail
      ? '<div class="box"><b>站间乘车 ' +
        r.ride +
        ' 分钟</b><p>换乘步行 ' +
        r.transfer +
        ' 分 · 换乘候车 ' +
        r.wait +
        ' 分</p><small>从上车计至到站，不含首次候车和进出站。全程请看其他方案。</small></div>'
      : r.ride
        ? '<div class="box"><b>' +
          routeName +
          '</b><p>步行 ' +
          (r.walk / speed).toFixed(1) +
          ' 分 · 进站 ' +
          r.enter +
          ' 分 · 候车 ' +
          r.wait +
          ' 分<br>乘车 ' +
          r.ride.toFixed(1) +
          ' 分 · 换乘 ' +
          r.transfer +
          ' 分 · 出站 ' +
          r.exit +
          ' 分</p><small>站间按工作日时刻表估算，不含实时班次</small></div>'
        : ''
    const steps = directions(r)
    if (!rail && a.m > 1) steps.unshift('起点距路网约 ' + Math.round(a.m) + ' 米，入口待核实')
    if (!rail && b.m > 1) steps.push('离开路网后距终点约 ' + Math.round(b.m) + ' 米，入口待核实')
    const compare = plans.find((p) => p.mode === 'base')
    content =
      '<div class="options">' +
      cards +
      '</div>' +
      msg(
        '预计 ' +
          (rail ? r.time : Math.ceil(r.time)) +
          ' 分钟 · ' +
          (routeName || '步行 ' + Math.round(r.walk) + ' 米') +
          (r.title === '近路' && compare
            ? '，节省 ' + (compare.time - r.time).toFixed(1) + ' 分钟'
            : ''),
      ) +
      breakdown +
      (rail
        ? ''
        : '<p>虚线含约 ' +
          Math.round(r.link) +
          ' 米端点接驳估算，校门开放情况待核实。</p>' +
          '<div class="box"><label>' +
          icon('sun') +
          '出发时刻 <b id="hour">' +
          hour +
          ':00</b></label><input type="range" aria-label="出发时刻" id="time" min="8" max="17" value="' +
          hour +
          '"><small>步行路段估算直晒 ' +
          r.sun.toFixed(1) +
          ' 分钟 · 按春秋分投影，缺失高度按无遮挡计</small></div>') +
      btn(
        'steps',
        icon('route') + '分步指引 · ' + steps.length + ' 步',
        'soft wide',
        'aria-expanded="false" aria-controls="steps"',
      ) +
      '<div id="steps" hidden>' +
      steps.map((s, i) => '<div class="step"><b>' + (i + 1) + '</b>' + esc(s) + '</div>').join('') +
      '</div>'
  }
  return (
    head(esc(placeName(end)), '从 ' + esc(placeName(start)) + ' 出发 · 离线估算', 'back') +
    content +
    '<div class="actions">' +
    btn('swap', '更换起点', 'wide') +
    btn('reverse', '反向规划', 'wide') +
    '</div>' +
    '<a class="compare" href="https://www.google.com/maps/dir/?api=1&origin=' +
    encodeURIComponent(geoText(start)) +
    '&destination=' +
    encodeURIComponent(geoText(end)) +
    '&travelmode=walking" target="_blank" rel="noopener">在 Google Maps 对照步行路线 ↗</a>'
  )
}
function geoText(i) {
  const [x, y] = xy(i)
  return 22.53 + (540 - y) / 111000 + ',' + (113.932 + (x - 200) / 102800)
}
