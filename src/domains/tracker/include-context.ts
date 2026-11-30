/**
 * The app's data for Also Include formulas and chains (spec ALSO_INCLUDE §4.4): trackers,
 * each tracker's last value and the tracked day's totals, all already in memory (no storage
 * read at tap time).
 */
import { get } from 'svelte/store'
import { TrackerStore } from './TrackerStore'
import { UsageStore } from '../usage/UsageStore'
import { TodayStore } from '../usage/today/TodayStore'
import { setIncludeContextProvider, type IncludeContext } from '../../modules/tracker/include-expand'

let byTagFor: any = null
let byTag = new Map<string, any>()
const trackers = (): Map<string, any> => {
  const state = get(TrackerStore)
  if (state !== byTagFor) {
    byTagFor = state
    byTag = new Map()
    Object.keys(state || {}).forEach((key) => {
      const t = state[key]
      if (t && t.tag) byTag.set(`${t.tag}`.toLowerCase(), t)
    })
  }
  return byTag
}

export const appIncludeContext = (): IncludeContext => ({
  tracker: (key) => trackers().get(key),
  last: (key) => {
    const usage: any = get(UsageStore) || {}
    const v = Number((usage[`#${key}`] || usage[key])?.last?.v)
    return Number.isFinite(v) ? v : undefined
  },
  today: (key) => {
    const u: any = get(TodayStore)?.usage?.[`#${key}`]
    if (!u) return 0
    const total = Number(u.total)
    return Number.isFinite(total) ? total : 0
  },
})

/** Last value recorded for a tracker (value input's starting amount) */
export const lastValueOf = (tag: string): number | undefined => appIncludeContext().last!(`${tag}`.toLowerCase())

export const installIncludeContext = () => setIncludeContextProvider(appIncludeContext)
