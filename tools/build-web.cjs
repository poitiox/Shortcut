const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { buildSync } = require('esbuild')

const api = process.argv.includes('--dev') ? 'api' : 'dist/api'
mkdirSync(api, { recursive: true })
writeFileSync(api + '/places.json', JSON.stringify(require('../data/map.js').places))
if (api === 'api') process.exit(0)

const html = readFileSync('index.html', 'utf8')
const scripts = Array.from(html.matchAll(/<script src="(src\/[^"]+\.js)"/g), (match) => match[1])
if (!scripts.length) throw new Error('Missing application scripts in index.html')

// Classic scripts share top-level names and must keep the load order declared by the page.
buildSync({
  entryPoints: scripts,
  outbase: '.',
  outdir: 'dist',
  minifyWhitespace: true,
  charset: 'utf8',
  logLevel: 'info',
})
mkdirSync('dist/data', { recursive: true })
copyFileSync('data/map.js', 'dist/data/map.js')
copyFileSync('index.html', 'dist/index.html')
