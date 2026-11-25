/**
 * Location on Android (CLAUDE.md I23). Saving used to wait for the WebView's
 * navigator.geolocation, which waits for a brand new fix every time (2-3 s per tap on
 * the phone, Nov 2026). These checks keep the save path on the native NomieLocation
 * plugin and off the WebView's geolocation.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const java = 'android/app/src/main/java/com/nomie6/personal/'

describe('Android location', () => {
  it('MainActivity registers the NomieLocation plugin before super.onCreate', () => {
    const main = read(java + 'MainActivity.java')
    const reg = main.indexOf('registerPlugin(LocationPlugin.class)')
    expect(reg).toBeGreaterThan(-1)
    expect(reg).toBeLessThan(main.indexOf('super.onCreate(savedInstanceState)'))
  })
  it('the plugin uses the platform LocationManager (no Google Play Services needed)', () => {
    const plugin = read(java + 'LocationPlugin.java')
    expect(plugin).toContain('name = "NomieLocation"')
    expect(plugin).toContain('getLastKnownLocation')
    expect(plugin).not.toMatch(/com\.google\.android\.gms/)
    expect(read('android/app/build.gradle')).not.toMatch(/play-services-location/)
  })
  it('the location permissions stay declared', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml')
    expect(manifest).toContain('android.permission.ACCESS_COARSE_LOCATION')
    expect(manifest).toContain('android.permission.ACCESS_FINE_LOCATION')
  })
  it('the save path does not wait for navigator.geolocation', () => {
    const add = read('src/domains/ledger/ledger-add-location.ts')
    expect(add).not.toMatch(/import locate\b|from '..\/..\/modules\/locate\/locate'.*\blocate\b\s*\(/)
    expect(add).toContain('quickLocation')
    expect(add).not.toMatch(/navigator\.geolocation/)
  })
})
