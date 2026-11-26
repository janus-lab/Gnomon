/**
 * Which plugins run in the background (hidden frames in plugin-loader.svelte, from app
 * start until the app is closed). Round 10, CLAUDE.md I35.
 *
 * Every active plugin that listens to Nomie (onLaunch / onNote) is loaded at start, as
 * before, with one exception: the built-in Nomie Blockly plugin, which every install
 * has. It is a whole remote web app (about 2 MB of script from dailynomie.github.io and
 * cdn.jsdelivr.net, fonts from IBM's servers) with its own hourly timer. Loading it on
 * every start used the network and the CPU in the background for people with no Blockly
 * automations. It now runs in the background only when it has a saved automation (a
 * workspace in its storage, plugins/nomie-blockly/prefs.json: { blockly: { workspaces } }).
 * Opening Nomie Blockly still loads it, and saving the first automation there starts it.
 */
import type { PluginClass } from './plugin-helpers'

export const BLOCKLY_ID = 'nomie-blockly'
/** The plugin storage file the plugin SDK keeps its data in ("prefs") */
export const pluginPrefsPath = (pluginId: string) => `plugins/${pluginId}/prefs.json`

/** True when the built-in plugin has something to run (see above). Other plugins: true. */
export const buildinHasWork = (pluginId: string, prefs: any): boolean => {
  if (pluginId !== BLOCKLY_ID) return true
  const workspaces = prefs?.blockly?.workspaces
  return Array.isArray(workspaces) && workspaces.length > 0
}

/** The plugins to load in the background. hasWork: built-in plugin id -> buildinHasWork */
export const backgroundPlugins = (plugins: Array<PluginClass>, hasWork: { [id: string]: boolean }): Array<PluginClass> =>
  (plugins || [])
    .filter((p) => p.active && !p.locked)
    .filter((p) => p.uses.includes('onLaunch') || p.uses.includes('onNote'))
    .filter((p) => !p.buildin || hasWork[p.id] === true)
