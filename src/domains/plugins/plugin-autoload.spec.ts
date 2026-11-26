/**
 * Round 10: the built-in Nomie Blockly plugin (a 2 MB remote web app with its own hourly
 * timer) was loaded in a hidden frame on every start, for everyone. It now runs in the
 * background only when it has a saved automation; other plugins as before.
 */
import { describe, expect, it } from 'vitest'
import { backgroundPlugins, buildinHasWork } from './plugin-autoload'
import { createBlocklyPlugin } from './buildin-plugins'
import { PluginClass } from './plugin-helpers'

const userPlugin = (extra: any = {}) =>
  new PluginClass({ id: 'mine', name: 'Mine', url: 'https://example.org/p', active: true, uses: ['onNote'], ...extra } as any)

describe('plugins that run in the background', () => {
  it('Blockly with no saved automation: not loaded', () => {
    expect(buildinHasWork('nomie-blockly', undefined)).toBe(false)
    expect(buildinHasWork('nomie-blockly', { blockly: { workspaces: [], lastcentralschedule: '2026-11-01' } })).toBe(false)
    const blockly = createBlocklyPlugin()
    expect(backgroundPlugins([blockly], { 'nomie-blockly': false })).toEqual([])
    expect(backgroundPlugins([blockly], {})).toEqual([]) // not checked yet: wait
  })

  it('Blockly with a saved automation: loaded as before', () => {
    expect(buildinHasWork('nomie-blockly', { blockly: { workspaces: [{ id: 'w1' }] } })).toBe(true)
    const blockly = createBlocklyPlugin()
    expect(backgroundPlugins([blockly], { 'nomie-blockly': true }).map((p) => p.id)).toEqual(['nomie-blockly'])
  })

  it('an installed plugin that listens to Nomie is loaded as before; inactive or locked ones are not', () => {
    expect(backgroundPlugins([userPlugin()], {}).map((p) => p.id)).toEqual(['mine'])
    expect(backgroundPlugins([userPlugin({ active: false })], {})).toEqual([])
    expect(backgroundPlugins([userPlugin({ locked: true })], {})).toEqual([])
    expect(backgroundPlugins([userPlugin({ uses: ['alert'] })], {})).toEqual([])
  })
})
