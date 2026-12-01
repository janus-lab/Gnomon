/**
 * The launch screen and first start of the Android app (device test, Nov 2026: a white bar
 * with "Nomi..." and squashed copies of the Capacitor template image appeared on the first
 * start after installing, and never again until the next install).
 *
 * Cause, as far as it can be established without the device: the launch theme gave
 * android:background=@drawable/splash (the template image) to EVERY view created with it,
 * and on the first start after an install MainActivity built a temporary WebView with the
 * activity while the activity still had that theme.
 * These checks keep both doors closed and the launch screen on the SplashScreen API.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const res = path.resolve(__dirname, '../../../android/app/src/main/res')
const java = path.resolve(__dirname, '../../../android/app/src/main/java/com/nomie6/personal')
const styles = fs.readFileSync(path.join(res, 'values/styles.xml'), 'utf8')
const launchTheme = styles.match(/<style name="AppTheme\.NoActionBarLaunch"[\s\S]*?<\/style>/)?.[0] || ''
const appTheme = styles.match(/<style name="AppTheme\.NoActionBar"[\s\S]*?<\/style>/)?.[0] || ''
const main = fs.readFileSync(path.join(java, 'MainActivity.java'), 'utf8')
const walk = (dir: string): Array<string> => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]))

describe('Android launch', () => {
  it('the launch theme gives no background to every view', () => {
    expect(launchTheme).toBeTruthy()
    expect(launchTheme).not.toMatch(/name="android:background"/)
  })

  it('uses the SplashScreen API and hands over to the app theme', () => {
    expect(launchTheme).toMatch(/parent="Theme\.SplashScreen/)
    expect(launchTheme).toMatch(/windowSplashScreenAnimatedIcon">@drawable\/splash_icon/)
    expect(launchTheme).toMatch(/postSplashScreenTheme">@style\/AppTheme\.NoActionBar/)
    expect(appTheme).toMatch(/name="android:background">@null/)
    expect(appTheme).toMatch(/android:windowBackground">@color\/nomie_launch_background/)
  })

  it('MainActivity installs the launch screen before super.onCreate, with a time limit', () => {
    const install = main.indexOf('SplashScreen.installSplashScreen(this)')
    const superCreate = main.indexOf('super.onCreate(savedInstanceState)')
    expect(install).toBeGreaterThan(-1)
    expect(install).toBeLessThan(superCreate)
    expect(main).toMatch(/setKeepOnScreenCondition\(\(\) -> !webAppReady && .* < MAX_LAUNCH_SCREEN_MS\)/)
  })

  it('no view is built with the activity before its theme is switched', () => {
    expect(main).not.toMatch(/new WebView\(this\)/)
    expect(main).toMatch(/new WebView\(getApplicationContext\(\)\)/)
  })

  it('no Capacitor template launch or icon graphics are left', () => {
    const files = walk(res).map((f) => path.relative(res, f))
    expect(files.filter((f) => /(^|\/)splash\.png$/.test(f))).toEqual([])
    expect(files).not.toContain('drawable-v24/ic_launcher_foreground.xml')
    expect(files).toContain('drawable-nodpi/splash_icon.png')
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const f of ['ic_gnomon.png', 'ic_gnomon_round.png', 'ic_gnomon_foreground.png', 'ic_gnomon_background.png', 'ic_gnomon_monochrome.png']) expect(files).toContain(`mipmap-${d}/${f}`)
    }
  })

  // Build 24 on ColorOS: the installer showed Gnomon's icon, the home screen kept Nomie's (the
  // launcher keeps the icon of a launcher entry across updates). The entry is its own component
  // and the icons have new names, so nothing cached is reused.
  it('the launcher entry is its own component with the Gnomon adaptive icon', () => {
    const manifest = fs.readFileSync(path.resolve(res, '../AndroidManifest.xml'), 'utf8')
    const launcherBlocks = manifest.split(/<(?=activity|activity-alias)/).filter((b) => /category\.LAUNCHER/.test(b.split(/<\/activity/)[0]))
    expect(launcherBlocks).toHaveLength(1)
    const entry = launcherBlocks[0]
    expect(entry).toMatch(/^activity-alias/)
    expect(entry).toMatch(/android:name="\.GnomonLauncher"/)
    expect(entry).toMatch(/android:targetActivity="\.MainActivity"/)
    expect(entry).toMatch(/android:icon="@mipmap\/ic_gnomon"/)
    expect(entry).toMatch(/android:roundIcon="@mipmap\/ic_gnomon_round"/)
    const mainActivity = manifest.match(/<activity\b[\s\S]*?<\/activity>/)?.[0] || ''
    expect(mainActivity).toMatch(/android:name="\.MainActivity"/)
    expect(mainActivity).toMatch(/android:scheme="nomie6sync"/)
    for (const f of ['ic_gnomon.xml', 'ic_gnomon_round.xml']) {
      const xml = fs.readFileSync(path.join(res, 'mipmap-anydpi-v26', f), 'utf8')
      for (const layer of ['background', 'foreground', 'monochrome']) expect(xml).toContain(`<${layer} android:drawable="@mipmap/ic_gnomon_${layer}"/>`)
    }
    const files = walk(res).map((f) => path.relative(res, f))
    expect(files.filter((f) => /ic_launcher/.test(f))).toEqual([])
  })

  it('the page ends the launch screen once its first screen is drawn', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../App.svelte'), 'utf8')
    expect(app).toMatch(/requestAnimationFrame\(\(\) => setTimeout\(\(\) => notifyAppReady\(\), 0\)\)/)
    expect(fs.readFileSync(path.join(java, 'WindowModePlugin.java'), 'utf8')).toMatch(/public void appReady\(PluginCall call\)[\s\S]*markWebAppReady/)
  })
})
