/**
 * The two Android apps and their IDs (Dec 2026, before publishing on GitHub).
 * The owner's install is the preview build, com.nomie6.personal.preview, signed with the pinned
 * preview key: its data belongs to that ID, so it must never change. Public builds (release) are
 * io.github.janus_lab.gnomon. A wrong ID would install a second, empty app instead of updating.
 * scripts/apk-check.mjs checks the same in a built APK.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const gradle = fs.readFileSync(path.resolve(__dirname, '../../../android/app/build.gradle'), 'utf8')
const block = (name: string) => gradle.match(new RegExp(`\\n        ${name} \\{[\\s\\S]*?\\n        \\}`))?.[0] || ''

describe('Android app IDs', () => {
  it('public builds are io.github.janus_lab.gnomon', () => {
    expect(gradle).toMatch(/defaultConfig \{[\s\S]*?applicationId "io\.github\.janus_lab\.gnomon"/)
  })

  it("the owner's preview build keeps com.nomie6.personal.preview and the pinned preview key", () => {
    const preview = block('preview')
    expect(preview).toMatch(/signingConfig signingConfigs\.previewKey/)
    // The ID is set exactly, not as a suffix on the public ID
    expect(preview).not.toMatch(/applicationIdSuffix/)
    expect(gradle).toMatch(/onVariants\(selector\(\)\.withBuildType\('preview'\)\) \{ variant ->\s*variant\.applicationId\.set\('com\.nomie6\.personal\.preview'\)/)
  })

  it('a release is signed with the release key only, never the preview key, and CI never makes an unsigned one', () => {
    const release = block('release')
    expect(release).toMatch(/signingConfig keystoreProps\['storeFile'\] \? signingConfigs\.personal : null/)
    expect(release).not.toMatch(/previewKey/)
    expect(gradle).toMatch(/System\.getenv\('CI'\) && graph\.allTasks\.any \{ it\.name == 'packageRelease' \} && !keystoreProps\['storeFile'\]/)
  })
})
