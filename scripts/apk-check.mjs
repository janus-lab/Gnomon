#!/usr/bin/env node
/**
 * What Android will show for an APK, read from the APK itself (aapt2 + apksigner):
 *   node scripts/apk-check.mjs path/to/app.apk                     the preview build (owner's install)
 *   node scripts/apk-check.mjs --release <cert-sha256> app.apk     the public release build
 * Checks the label, a tidy version name, the signing key, and the launcher entry: its own
 * component (.GnomonLauncher, so launchers that keep an old icon across updates load the new one)
 * whose icon is the three-layer adaptive ic_gnomon with a themed (monochrome) layer, and whose
 * layers are the files scripts/brand.mjs wrote. Needs ANDROID_HOME, JAVA_HOME (apksigner) and
 * python3 with Pillow (pixel comparison).
 * Exit 1 on any failure.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const args = process.argv.slice(2)
const release = args[0] === '--release'
const apk = release ? args[2] : args[0]
// The preview build: the owner's install (frozen ID and key). The release build: the public app,
// signed with the release key whose certificate SHA-256 is given (docs/RELEASING.md).
const APP_ID = release ? 'io.github.janus_lab.gnomon' : 'com.nomie6.personal.preview'
// Accepts the fingerprint as openssl prints it ("sha256 Fingerprint=AB:CD:…"), with or without colons
const SIGNER = (release ? args[1] || '' : 'f8c4b4152918b7746f671bcbc0ab1515040f60db47d2298394bb591a2e3b70f2').replace(/^.*=/, '').replace(/[^0-9a-fA-F]/g, '').toLowerCase()
if (!apk || !fs.existsSync(apk) || (release && !/^[0-9a-f]{64}$/.test(SIGNER))) {
  console.error('usage: node scripts/apk-check.mjs [--release <cert-sha256>] app.apk')
  process.exit(2)
}
if (!process.env.ANDROID_HOME) {
  console.error('ANDROID_HOME is not set')
  process.exit(2)
}
const BT = path.join(process.env.ANDROID_HOME, 'build-tools')
const bt = path.join(BT, fs.readdirSync(BT).sort().pop())
const run = (tool, args) => {
  try {
    return execFileSync(path.join(bt, tool), args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    return (e.stdout || '') + (e.stderr || '')
  }
}
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const badging = run('aapt2', ['dump', 'badging', apk])
const pkg = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(badging) || []
const label = (/^application-label:'([^']*)'/m.exec(badging) || [])[1]
check(`app ID is ${APP_ID}`, pkg[1] === APP_ID, pkg[1])
check('label is Gnomon', label === 'Gnomon', label)
check('version name is tidy (no preview, no android.N)', /^\d+\.\d+\.\d+$/.test(pkg[3] || ''), `${pkg[3]}, versionCode ${pkg[2]}`)

// Resources: the launcher entry's icon and round icon
const manifest = run('aapt2', ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk])
// Components (activity, activity-alias) and which of them the launcher lists (aapt2's badging
// does not report an activity-alias as launchable, so read the manifest tree)
const components = manifest.split(/\n(?=\s*E: (?:activity|activity-alias|provider|service|receiver) )/).slice(1).map((block) => ({
  kind: /E: (\S+)/.exec(block)[1],
  name: (/android:name\(0x01010003\)="([^"]+)"/.exec(block) || [])[1],
  label: (/android:label\(0x01010001\)="([^"]*)"/.exec(block) || [])[1],
  target: (/android:targetActivity\(0x01010202\)="([^"]+)"/.exec(block) || [])[1],
  launcher: /category.LAUNCHER/.test(block),
  joinLink: /"nomie6sync"/.test(block),
  block,
}))
const launchers = components.filter((c) => c.launcher)
check('exactly one launcher entry', launchers.length === 1, launchers.map((c) => c.name).join(', '))
const entryPoint = launchers[0] || {}
check('launcher entry is its own component (.GnomonLauncher, opens MainActivity)', entryPoint.kind === 'activity-alias' && /\.GnomonLauncher$/.test(entryPoint.name || '') && /\.MainActivity$/.test(entryPoint.target || ''), `${entryPoint.kind} ${entryPoint.name}`)
check('launcher entry label is Gnomon', entryPoint.label === 'Gnomon', entryPoint.label)
check('MainActivity still opens sync join links', components.some((c) => /\.MainActivity$/.test(c.name || '') && c.kind === 'activity' && c.joinLink))
const alias = entryPoint.block || ''
const ref = (attr, block) => (new RegExp(`android:${attr}\\(0x[0-9a-f]+\\)=@(0x[0-9a-f]+)`).exec(block) || [])[1]
const resources = run('aapt2', ['dump', 'resources', apk])
const entry = (id) => {
  const i = resources.indexOf(`resource ${id} `)
  if (i < 0) return { name: '', files: {} }
  const block = resources.slice(i).split(/\n\s{4}resource /)[0]
  const name = /resource 0x[0-9a-f]+ (\S+)/.exec(block)[1]
  const files = Object.fromEntries([...block.matchAll(/\((\w*)\) \(file\) (\S+)/g)].map((m) => [m[1], m[2]]))
  return { name, files }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apkcheck-'))
const unzip = (inner) => {
  const out = path.join(tmp, inner.replace(/\//g, '_'))
  execFileSync('unzip', ['-p', apk, inner], { stdio: ['ignore', fs.openSync(out, 'w'), 'ignore'] })
  return out
}
const pngPixels = (file) => fs.readFileSync(file) // PNG bytes; aapt2 may recompress, so compare decoded below
for (const attr of ['icon', 'roundIcon']) {
  const e = entry(ref(attr, alias))
  check(`launcher ${attr} is mipmap/ic_gnomon${attr === 'roundIcon' ? '_round' : ''}`, e.name === `mipmap/ic_gnomon${attr === 'roundIcon' ? '_round' : ''}`, e.name || 'none')
  const xml = e.files.anydpi
  const tree = xml ? run('aapt2', ['dump', 'xmltree', '--file', xml, apk]) : ''
  const layers = Object.fromEntries(['background', 'foreground', 'monochrome'].map((l) => [l, entry((new RegExp(`E: ${l}[\\s\\S]*?drawable\\(0x[0-9a-f]+\\)=@(0x[0-9a-f]+)`).exec(tree) || [])[1]).name]))
  check(`${attr}: adaptive, with a themed (monochrome) layer`, layers.background === 'mipmap/ic_gnomon_background' && layers.foreground === 'mipmap/ic_gnomon_foreground' && layers.monochrome === 'mipmap/ic_gnomon_monochrome', JSON.stringify(layers))
}
// The layers are the brand.mjs drawing (compared by decoded pixels, as aapt2 may recompress)
const RES = 'android/app/src/main/res'
const fg = entry(resources.match(/resource (0x[0-9a-f]+) mipmap\/ic_gnomon_foreground\b/)?.[1] || 'none')
const sameAsSource = (inner, source) => {
  if (!inner || !fs.existsSync(source)) return false
  const py = `import sys\nfrom PIL import Image, ImageChops\na=Image.open(sys.argv[1]).convert('RGBA'); b=Image.open(sys.argv[2]).convert('RGBA')\nprint('same' if a.size==b.size and ImageChops.difference(a,b).getbbox() is None else 'diff')`
  try {
    return execFileSync('python3', ['-c', py, unzip(inner), source], { encoding: 'utf8' }).trim() === 'same'
  } catch (e) {
    return false
  }
}
check('foreground layer (xxxhdpi) is the current brand.mjs drawing', sameAsSource(fg.files.xxxhdpi, `${RES}/mipmap-xxxhdpi/ic_gnomon_foreground.png`))
const splash = entry(resources.match(/resource (0x[0-9a-f]+) drawable\/splash_icon\b/)?.[1] || 'none')
check('splash icon is the current brand.mjs drawing', sameAsSource(splash.files.nodpi, `${RES}/drawable-nodpi/splash_icon.png`))
// Nothing named ic_launcher is left for a launcher to reuse
check('no ic_launcher resources left', !/mipmap\/ic_launcher/.test(resources))
// Signing key
const certs = run('apksigner', ['verify', '--print-certs', apk])
check(release ? 'signed with the release key' : 'signed with the pinned preview key', certs.includes(SIGNER), (/SHA-256 digest: (\w+)/.exec(certs) || [])[1]?.slice(0, 12))
fs.rmSync(tmp, { recursive: true, force: true })
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
