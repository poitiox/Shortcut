'use strict'

const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const sqlite = require('node:sqlite')
const Database = sqlite.Database ?? sqlite.DatabaseSync

function readAtlas() {
  const source = readFileSync(join(__dirname, '../data/map.js'), 'utf8').replaceAll('\r\n', '\n')
  const prefix = 'const atlas='
  const suffix = ';\nif(typeof module!=="undefined")module.exports=atlas;\n'
  if (!source.startsWith(prefix) || !source.endsWith(suffix)) throw new Error('地图快照格式不符')
  return JSON.parse(source.slice(prefix.length, -suffix.length))
}

function compare(label, actual, expected) {
  if (actual === expected) return
  if (Array.isArray(expected) && Array.isArray(actual)) {
    compare(`${label} 长度`, actual.length, expected.length)
    expected.forEach((value, i) => compare(`${label}[${i}]`, actual[i], value))
    return
  }
  const describe = (value) =>
    Array.isArray(value) ? `${value.length} 项数组` : JSON.stringify(value)
  throw new Error(`${label} 不一致，实际 ${describe(actual)}，预期 ${describe(expected)}`)
}

function checkData(db, atlas) {
  const query = (sql, ...args) => db.prepare(sql).all(...args)
  compare('数据库完整性', query('PRAGMA integrity_check(1)'), [['ok']])
  const violation = db.prepare('PRAGMA foreign_key_check').get()
  if (violation) throw new Error(`${violation[0]} 表第 ${violation[1]} 行引用了不存在的记录`)

  compare('地图边界', atlas.bounds, [-3089, -2568, 5134, 2759])
  const nodes = query('SELECT id, x, y FROM node ORDER BY id')
  compare('节点数', atlas.nodes.length, nodes.length)
  nodes.forEach(([id, x, y], i) => {
    compare('步行节点编号', id, i)
    compare(`节点[${id}]`, atlas.nodes[i], [x, y])
  })
  compare('道路', atlas.roads, query('SELECT a, b, name, covered FROM road ORDER BY id'))
  const places = query('SELECT name, x, y, category, description FROM place ORDER BY id')
  compare('地点', atlas.places, places)

  const ways = query('SELECT kind, shape, height FROM feature ORDER BY osm_id')
  compare('底图要素数', atlas.ways.length, ways.length)
  ways.forEach(([kind, shape, height], i) => {
    compare(`底图[${i}]`, atlas.ways[i], [kind, JSON.parse(shape), height])
  })

  // 换乘站各站台的坐标可能不同，站间轨道要连接同一条线的相邻站台。
  const invalid = query(`SELECT name FROM station s WHERE NOT EXISTS (
    SELECT 1 FROM stop p WHERE p.station = s.name AND p.x = s.x AND p.y = s.y
  )`)
  if (invalid.length) throw new Error(`${invalid[0][0]} 站坐标与所有站台均不匹配`)
  const lines = query('SELECT DISTINCT line FROM stop ORDER BY line').flat()
  compare('线路', Object.keys(atlas.lines).sort(), lines)
  const entries = db.prepare('SELECT node, ref FROM entrance WHERE station = ? ORDER BY node')
  for (const line of lines) {
    const stops = query(
      `SELECT seq, station, x, y, shape FROM stop
       LEFT JOIN track USING (line, seq) WHERE line = ? ORDER BY seq`,
      line,
    )
    const route = atlas.lines[line]
    compare(`${line} 号线站数`, route.length, stops.length)
    stops.forEach(([seq, station, x, y, shape], i) => {
      const label = `${line} 号线[${i}] ${station}`
      compare(`${label} 站序`, seq, i)
      const gates = entries.all(station)
      if (!gates.length) throw new Error(`${label} 缺少站口`)
      const track = shape === null ? [] : JSON.parse(shape)
      if (i === 0) compare(`${label} 首站轨道`, shape, null)
      else {
        if (track.length < 2) throw new Error(`${label} 缺少站间轨道`)
        compare(`${label} 轨道起点`, track[0], stops[i - 1].slice(2, 4))
        compare(`${label} 轨道终点`, track.at(-1), [x, y])
      }
      const ids = gates.map(([id]) => id)
      const refs = gates.map(([, ref]) => ref)
      compare(label, route[i], [station, x, y, ids, refs, track])
    })
  }
  console.log(
    `快照一致，${nodes.length} 个节点，${atlas.roads.length} 条道路，` +
      `${places.length} 个地点，${lines.length} 条线路，${ways.length} 个底图要素`,
  )
}

try {
  const db = new Database(join(__dirname, '../data/shortcut.sqlite'), {
    readOnly: true,
    returnArrays: true,
  })
  try {
    checkData(db, readAtlas())
  } finally {
    db.close()
  }
} catch (error) {
  console.error('数据检查失败：', error.message.slice(0, 250))
  process.exitCode = 1
}
