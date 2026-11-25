// Removes web-hosting-only files from dist/ after `vite build --mode native`,
// and fails the build if a service worker would be packaged into the APK.
import fs from 'node:fs'
import path from 'node:path'

const dist = path.resolve('dist')
for (const name of ['_headers', 'system', 'sw.js', 'registerSW.js', 'manifest.webmanifest']) {
  fs.rmSync(path.join(dist, name), { recursive: true, force: true })
}
for (const name of fs.readdirSync(dist)) {
  if (/^workbox-.*\.js$/.test(name)) fs.rmSync(path.join(dist, name))
}
const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const leftovers = fs.readdirSync(dist).filter((n) => /^(sw|workbox-|registerSW)/.test(n))
if (leftovers.length || /registerSW|serviceWorker\.register/.test(index)) {
  console.error('Native build still contains service worker files:', leftovers)
  process.exit(1)
}
console.log('Native dist cleaned: no service worker, no web-hosting files.')
