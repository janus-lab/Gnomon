/**
 * Wallpaper colour scheme (Material You): NomieWindow.systemColors reads Android 12+
 * system palette resources, guarded by the API level, without new dependencies.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../../..')
const plugin = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/nomie6/personal/WindowModePlugin.java'), 'utf8')

describe('Android system colours', () => {
  it('systemColors is a plugin method guarded by Android 12 (S)', () => {
    const body = plugin.slice(plugin.indexOf('public void systemColors'))
    expect(plugin).toMatch(/@PluginMethod\s+public void systemColors/)
    expect(body.indexOf('Build.VERSION_CODES.S')).toBeGreaterThan(-1)
    expect(body.indexOf('Build.VERSION_CODES.S')).toBeLessThan(body.indexOf('system_accent1_500'))
    expect(body).toContain('system_neutral1_500')
  })
  it('needs no extra library (no Material Components dynamic colour dependency)', () => {
    const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8')
    expect(gradle).not.toMatch(/com\.google\.android\.material/)
  })
})
