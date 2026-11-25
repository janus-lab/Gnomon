import type { Dayjs } from 'dayjs'
import dayjs from 'dayjs'

import { writable } from 'svelte/store'
import { objectHash } from '../../../modules/object-hash/object-hash'

import type { ITrackables } from '../../ledger/ledger-tools'
import { LedgerStore } from '../../ledger/LedgerStore'

import logsToTrackableUsage from '../usage-utils'
import type { TrackableUsageMap } from '../trackable-usage.class'

type TodayStoreStateType = {
  date: Dayjs
  usage: TrackableUsageMap
  usageHash: string
  showController: boolean
}

type LoadTodayProps = {
  date?: Dayjs | Date | number
  knownTrackables: ITrackables
  showController?: boolean
}

const initialState: TodayStoreStateType = {
  date: dayjs(),
  usage: {},
  usageHash: '',
  showController: false,
}

export const TodayStore = writable(initialState)

export const goBackInTime = () => {
  TodayStore.update((s) => {
    s.showController = true
    return s
  })
}

// Every load gets a number; only the newest load may write the store. Loads used to be
// able to finish out of order (e.g. after rapid tracker taps) and an older, smaller count
// then replaced a newer one on the tracker buttons.
let latestTodayLoad = 0

export const loadToday = async (props: LoadTodayProps) => {
  const load = ++latestTodayLoad
  const date = dayjs(props.date || new Date())
  const logs = await LedgerStore.query({ start: date.startOf('day'), end: date.endOf('day'), caller: 'today-store' })
  if (load !== latestTodayLoad) return
  const usage = logsToTrackableUsage(logs, { trackables: props.knownTrackables || {}, caller: '$TodayStore.loadToday' })

  // Update Store
  TodayStore.update((s) => {
    s.date = date
    s.usage = usage
    s.usageHash = objectHash(usage)
    if (props.showController === false) {
      s.showController = false
    }
    return s
  })
}

let todayRefresh: Promise<void> | null = null
let todayRefreshAgain: LoadTodayProps | null = null

/**
 * Refresh today's values after saves, at most one load at a time: changes that arrive
 * while a load runs are covered by one more load when it ends (with the newest props).
 * Ten rapid taps cause two loads instead of ten parallel ones competing with the writes.
 */
export const refreshToday = (props: LoadTodayProps): Promise<void> => {
  if (todayRefresh) {
    todayRefreshAgain = props
    return todayRefresh
  }
  todayRefresh = (async () => {
    try {
      await loadToday(props)
    } catch (e) {
      console.error('Could not refresh today', e)
    } finally {
      todayRefresh = null
      if (todayRefreshAgain) {
        const next = todayRefreshAgain
        todayRefreshAgain = null
        refreshToday(next)
      }
    }
  })()
  return todayRefresh
}

let refreshedForLedgerHash: string | undefined = undefined

/**
 * Refresh today's values when the ledger changed since the last refresh. Tracker grids
 * call this on every ledger change and on mount; a grid mounted again (e.g. switching
 * Track tabs) with nothing saved in between no longer queries storage again.
 */
export const refreshTodayForLedger = (ledgerHash: string, props: LoadTodayProps): Promise<void> | undefined => {
  if (ledgerHash === refreshedForLedgerHash) return undefined
  refreshedForLedgerHash = ledgerHash
  return refreshToday(props)
}
