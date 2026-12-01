/**
 * The Ledger!
 *
 * This is the core module for storing Nomie Logs.
 * Ledgers store logs in a month file. /MM-YYYY.json for example
 * this might change in the future, as it makes it
 * easier to accidentally lose a month worth of data.
 *
 * TODO: Move a lot of this to modules that can be easily tested
 *
 */

// Modules

import { UsageStore, updateLastUsed } from '../usage/UsageStore'
import dayjs, { Dayjs } from 'dayjs'
import { deleteLogFromCache, saveLogToCache } from './ledger-cache'

// Hooks for firing off hooks
import Hooky from '../../modules/hooks/hooks'
import type { IQueryOptions } from './ledger-tools'
import type { ITrackables } from '../trackable/trackable-utils'
import type { ITrackers } from '../../modules/import/import'
import type { ITrackersSummary } from './ledger-tools'
// Stores
import { Interact } from '../../store/interact'
import { Lang } from '../../store/lang'

import { LedgerImporter } from './ledger-importer'
// Ledger specific
import LedgerTools from './ledger-tools'
import { MasterTrackables } from '../trackable/TrackableStore'
import NLog from '../nomie-log/nomie-log'
import { getRawPrefs } from '../preferences/Preferences'
import NPaths from '../../paths'
import ScoreNote from '../../modules/scoring/score-note'
// Storage for generic access to local,blockstack,pouch
import Storage from '../../domains/storage/storage'
import type { Trackable } from '../trackable/Trackable.class'
import { TrackableUsage } from '../usage/trackable-usage.class'
import type { TrackableUsageMap } from '../usage/trackable-usage.class'
import { getBookIdFromDate } from './ledger-books-to-get'

/**
 * The books a log with this time can be in: its book by the time here, then the books either
 * side. A log made in another time zone near a book's edge (days 9/10, 19/20, month end) is
 * stored in a neighbour; edit and delete looked only in the first.
 */
const bookCandidates = (end: any): Array<string> => {
  const t = new Date(end).getTime()
  const day = 24 * 60 * 60 * 1000
  return [...new Set([t, t - day, t + day].map((x) => getBookIdFromDate(new Date(x))))]
}

import { loadToday } from '../usage/today/TodayStore'
import { logAppendLocationIfNeeded, markAwaitingLocation, needsLocationAfterSave, whenLocated, type LogLocation } from './ledger-add-location'
// Nomie log is the base Log item that is saved in a ledger
import logFilter from '../nomie-log/log-filter/log-filter'
import logsToTrackableUsage from '../usage/usage-utils'
import { showToast } from '../../components/toast/ToastStore'
import { finishSaveTiming, markSaveStep, type SaveTimingMarks } from '../../modules/perf/save-timings'
import textUtils from '../../utils/text/text'

import { writable } from 'svelte/store'
import { createMutex } from '../../utils/mutex/mutex'


// Get the Geo Location module
// Utils

// Hooky is for firing off generic events

export interface IToday {
  [key: string]: {
    hours: Array<number>
    logs: Array<NLog>
    tag: string
    values: Array<number>
  }
}

export type IBooks = Array<ILedgerBook>
export type IBooksMap = {
  [key: string]: ILedgerBook
}
export type ILedgerBook = Array<NLog>

export interface ILedgerState {
  books: IBooksMap
  booksLastUpdate: any
  today: IToday
  count: number
  saving: boolean
  hash?: string
  memories: Array<NLog>
}

let ledgerTools: LedgerTools

/**
 * Every write to a book (save, update, delete, import, mass edit) runs inside
 * this lock. A book is a single stored file, so read-modify-write must never
 * interleave: two overlapping saves used to lose one of the logs.
 * Hooks, toasts and other follow-up work run after the lock is released.
 */
const ledgerLock = createMutex()

// initialize the Store
const ledgerInit = () => {
  /**
   * Set base object for store
   */
  let base: ILedgerState = {
    books: {}, // holder of books - YYYY-MM
    booksLastUpdate: {},
    today: {}, // hold todays logs
    count: 0, //
    saving: false, // are we saving?
    hash: null, // hash for svelte auto reloading
    memories: [],
  }

  /**
   * Setup Ledger Tools to have the right Storage Engine
   * This is setup to make testing of the ledgerTools easier
   * but it's pretty hacky
   */
  ledgerTools = new LedgerTools(Storage, NPaths.storage.book)

  /**
   * Get State of the LedgerStore
   * Remember this causes a reaction
   * @param s
   * @returns
   */
  function state(s: any = {}) {
    let _state
    update((state) => {
      _state = { ...state, ...s, ...{ hash: methods.getHash(state) } }
      return _state
    })
    return _state
  }

  const methods = {
    hooks: new Hooky(),
    async init() {
      return true
    },
    /**
     * Filter Logs by start and end dates
     * @param {Array} logs
     * @param {Object} filter
     */
    filterLogs(logs, filter) {
      return logFilter(logs, filter || {})
    },
    // Connect to hooks
    hook(type, func) {
      return methods.hooks.hook(type, func)
    },

    /**
     * getBook
     * Get a Book for a given unit-year (month-year)
     * It will save the book to the ledger so future requests
     *
     * @param {String} bookDateString
     */

    async getBook(dateString: string, allowUndefined: boolean = false, forWrite: boolean = false): Promise<any> {
      return await ledgerTools.getBook(dateString, allowUndefined, forWrite)
    },
    /**
     * Put a Book
     *
     * @param {String} bookDateString 2012-12-31
     * @param {Array} rows
     */
    async putBook(bookDateString: string, rows: ILedgerBook): Promise<any> {
      return await ledgerTools.saveBook(bookDateString, rows)
    },
    /**
     * Get the First Book
     * Returns the name of the first book
     * the user has. Good for figuring out
     * first track
     */
    async getFirstDate(fresh = false) {
      return ledgerTools.getFirstDate(fresh)
    },
    async listBooks() {
      return ledgerTools.listBooks()
    },
    getLastUsed() {
      alert('FIX THIS LedgerStore line 173')
      // return LastUsed
    },
    extractTrackerTagAndValues(logs): ITrackersSummary {
      return ledgerTools.getTrackablesFromLogs(logs)
    },
    /**
     * Get the Users location if it's needed
     */
    async locateIfNeeded(log: NLog): Promise<NLog> {
      return await logAppendLocationIfNeeded(log)
    },
    /**
     * UpdateLog
     *
     * Updates a log - you must provide both the updated log, and the previous date it was saved on.
     *
     * @param {NLog} log
     * @param {Date} previousEndDate
     */
    async updateLog(log: NLog, previousEndDate?) {
      if (checkIfBlocked()) {
        promptForUpgrade()
        return false
      }
      methods.hooks.run('onBeforeUpdate', log)
      LedgerStoreSaving.set(true)

      // Add modified flag - in case we want to use it later
      log.modified = new Date().getTime()

      const bookDate = log.bookId

      try {
        const result = await ledgerLock.run(async () => {
          // Read the latest stored version of the book inside the lock
          const book: ILedgerBook = await methods.getBook(bookDate, false, true)
          const foundIndex: number = book.findIndex((r) => r._id == log._id)
          if (foundIndex > -1) {
            book[foundIndex] = log
          } else {
            book.push(log)
          }
          // Destination first: if the second write fails the log is duplicated, never lost
          const saved = await methods.putBook(bookDate, book)

          // The old copy, where it really is: the book of its previous time (without one: its
          // time), or a neighbour (another time zone). Before, a log stored in a neighbour kept
          // a second copy with the same id, and the edit could look lost
          let previousBookDate: string | null = null
          let previousBook: ILedgerBook
          for (const d of bookCandidates(previousEndDate ?? log.end)) {
            if (d === bookDate) continue
            const rows: ILedgerBook = await methods.getBook(d, false, true)
            if (rows.some((row) => row._id === log._id)) {
              previousBookDate = d
              previousBook = rows.filter((row) => row._id !== log._id)
              await methods.putBook(d, previousBook)
              break
            }
          }

          update((s) => {
            s.books[bookDate] = book
            if (previousBookDate) s.books[previousBookDate] = previousBook
            s.hash = methods.getHash(s)
            return s
          })
          return saved
        })
        methods.hooks.run('onLogUpdate', log)
        return result
      } finally {
        LedgerStoreSaving.set(false)
      }
    },
    /**
     * Add a position to logs saved without one (Location Lookup found none in time).
     * Inside the ledger lock, on the stored book: only logs that still exist and still
     * have no position are changed; nothing else in the book is touched. Resolves with
     * the changed logs.
     */
    async addLocation(bookDateId: string, ids: Set<string>, loc: LogLocation): Promise<Array<NLog>> {
      const path = NPaths.storage.book(bookDateId)
      const changed: Array<any> = await ledgerLock.run(async () => {
        const book = await Storage.get(path)
        if (!Array.isArray(book)) return []
        const rows = book.filter((row) => row && ids.has(row._id) && !row.lat && !row.lng)
        if (!rows.length) return []
        for (const row of rows) {
          row.lat = loc.lat
          row.lng = loc.lng
          if (loc.location) row.location = loc.location
        }
        await Storage.put(path, book)
        update((s) => {
          s.books[bookDateId] = book
          return s
        })
        return rows
      })
      const logs = changed.map((row) => new NLog(row))
      logs.forEach((log) => methods.hooks.run('onLogUpdate', log))
      return logs
    },
    /**
     * Run a book write inside the ledger lock.
     * Use this for any code outside LedgerStore that reads and writes a book directly.
     */
    exclusive<T>(task: () => Promise<T>): Promise<T> {
      return ledgerLock.run(task)
    },

    /**
     * Sync (docs/specs/SYNC.md §7): change one book with what another device sent. Runs in the
     * ledger lock and reads the stored book (never the copy in memory), like every book write.
     * `change` throws on a stored value that is not a list, so such a book is never overwritten.
     * The rows are written as they came (they are another device's stored rows). Views are told
     * through the same hooks an edit or a delete uses.
     */
    async applyRemoteBook(
      bookId: string,
      change: (current: any) => any,
      options: { deferDeleteHooks?: boolean } = {}
    ): Promise<{ upserted: Array<NLog>; removed: Array<string> }> {
      const path = NPaths.storage.book(bookId)
      const result = await ledgerLock.run(async () => {
        const stored = await Storage.getStrict(path)
        const next = change(stored)
        if (next === stored) return { upserted: [], removed: [] }
        if (!Array.isArray(next)) throw new Error(`Book ${bookId}: a list was expected`)
        await Storage.put(path, next)
        const before = new Map<string, string>((Array.isArray(stored) ? stored : []).map((l: any) => [l?._id, JSON.stringify(l)]))
        const nextIds = new Set(next.map((l: any) => l?._id))
        const rows = next.map((l: any) => new NLog(l))
        const upserted = rows.filter((l: NLog, i: number) => before.get(next[i]?._id) !== JSON.stringify(next[i]))
        const removed = [...before.keys()].filter((id) => id && !nextIds.has(id))
        update((s) => {
          s.books[bookId] = rows
          s.hash = methods.getHash(s)
          return s
        })
        return { upserted, removed }
      })
      result.upserted.forEach((log) => methods.hooks.run('onLogUpdate', log))
      // Sync applies a whole batch first and then reports the deletes, without the ids that
      // moved to another book (a move arrives as a put in one book and a delete in the other)
      if (result.removed.length && !options.deferDeleteHooks) methods.notifyRemoteDeletes(result.removed)
      return result
    },
    /** Logs another device deleted: what depends on them (tasks, Timeline) follows */
    notifyRemoteDeletes(ids: Array<string>) {
      if (!ids.length) return
      methods.hooks.run('onLogsDeleted', [])
      methods.hooks.run('onLogIdsDeleted', ids)
    },
    /**
     * Prepare a log
     */

    /**
     * Get the Last Updataed File Path
     * Used to help make sure we don't overwrite any data
     * @param {String} date YYYY-MM
     */
    getLastUpdatePath(date: string) {
      return NPaths.storage.book(`${date}_last`)
    },

    /**
     * Get the Last Updataed Time for a book
     * Used to help make sure we don't overwrite any data
     * @param {String} date YYYY-MM
     */
    async getLastUpdate(date: string) {
      return await Storage.get(methods.getLastUpdatePath(date))
    },

    /**
     * Get a Book - with syncing
     * This will pull it from storage first, to ensure we don't overwrite
     * anything in the remote storage engine
     * @param {String} date
     */
    async getBookWithSync(bookDateId: string) {
      const book = await Storage.get(NPaths.storage.book(bookDateId))
      if (book === null || book === undefined) {
        // A book that is missing from storage but still in memory: keep the rows we have
        // rather than writing a book with only the new log. (An emptied book is stored as [],
        // so deleted logs are never brought back by this.)
        const inMemory = methods.getState().books[bookDateId]
        if (Array.isArray(inMemory) && inMemory.length) {
          console.error(`Book ${bookDateId} is missing from storage; saving it again from memory (${inMemory.length} logs).`)
          return [...inMemory]
        }
        // No book yet: the first log for this period
        return []
      }
      if (!Array.isArray(book)) {
        // Never overwrite stored content we do not understand
        throw new Error(`The stored book ${bookDateId} is not a list of logs; nothing was changed.`)
      }
      return book
    }, // end update if out of sync

    async getLog(id, book) {
      let bookData = await Storage.get(NPaths.storage.book(book))
      let logRaw = bookData.find((row) => row._id == id)
      return logRaw ? new NLog(logRaw) : null
    },

    // async fastLog(note) {
    //   let log = new NLog({ note })
    //   return saveLog(log)
    // },
    /**
     * Save Log
     * Real Save Log function - used only in saveLog method.
     * @param log
     * TODO make this dry enough to put in its own ledgerTools function
     */
    async _saveLog(log: NLog, props?: SaveLogProps): Promise<{ log: NLog; date: string }> {
      if (checkIfBlocked()) {
        promptForUpgrade()
        return undefined
      }
      LedgerStoreSaving.set(true)
      const bookDateId = getBookIdFromDate(log.end)
      const bookPath = NPaths.storage.book(bookDateId)
      try {
        await ledgerLock.run(async () => {
          if (props?.timing) props.timing.writeStart = performance.now()
          markSaveStep(props?.timing, 'queue')
          // Read the latest stored book inside the lock, so overlapping saves never lose a log.
          // This works for any period, loaded or not (backdated and future logs).
          const book = await methods.getBookWithSync(bookDateId)
          markSaveStep(props?.timing, 'read')
          book.push(log)
          await Storage.put(bookPath, book)
          if (props?.timing) {
            props.timing.written = performance.now()
            props.timing.bookSize = book.length
          }
          markSaveStep(props?.timing, 'write')
          update((s) => {
            s.books[bookDateId] = book
            s.hash = methods.getHash(s)
            return s
          })
          markSaveStep(props?.timing, 'state')
        })
      } catch (e) {
        LedgerStoreSaving.set(false)
        console.error(`_saveLog error: ${e.message}`)
        console.error(e)
        throw new Error(e.message)
      }

      // Last-update time for the book: metadata only, queued behind the next writes, not awaited
      const timeString = new Date().toJSON()
      ledgerLock
        .run(() => Storage.put(methods.getLastUpdatePath(bookDateId), timeString))
        .then(() => update((s) => ({ ...s, booksLastUpdate: { ...s.booksLastUpdate, [bookDateId]: timeString } })))
        .catch((e) => console.error(`Could not save the last-update time of ${bookDateId}`, e))

      LedgerStoreSaving.set(false)

      /** Fire off Notifications and hooks Save */
      const undoLastUsedItems = updateLastUsed(log)

      showToast({
        message: `${Lang.t('general.saved', 'Saved')}: ${textUtils.truncate(log.note, 100)}`,
        timeout: 2200,
        type: 'success',
        buttonLabel: 'Undo',
        buttonClick: () => {
          LedgerStore.deleteLogs([log]).then(async () => {
            // Push the Last Known Ones back to the UsageStore
            UsageStore.updateSync((state) => {
              return { ...state, ...undoLastUsedItems }
            })
            await loadToday({ knownTrackables: MasterTrackables })
            update((s) => {
              s.hash = `${Math.random()}`
              return s
            })
            showToast({ message: 'Undo complete' })
          }).catch((e) => {
            // the entry is still there: say so (a failed Undo showed nothing)
            console.error('Undo failed', e)
            showToast({ message: `Undo failed: ${e?.message || e}` })
          })
        },
      })

      if (!props?.silent) {
        methods.hooks.run('onLogSaved', log)
      }
      markSaveStep(props?.timing, 'after')

      return { log, date: bookDateId }
    },

    getHash(state: ILedgerState) {
      return Object.keys(state.books)
        .map((bookKey: string) => {
          return state.books[bookKey].length
        })
        .reduce((a, b) => a + b, 0)
        .toString()
    },

    /**
     * Delete an Array of Logs
     *
     * This will determine which books to use, and which rows to delete.
     * It will then save the books back to blockstack
     * @param {Array} logs
     */
    async deleteLogs(logs) {
      if (Storage.storageType() == 'firebase') logs.forEach((log) => deleteLogFromCache(log))
      const deletedIds: Array<string> = []

      // Each book is rewritten, and the store updated, only after its write succeeded.
      // The returned promise resolves after every write, or rejects with the first failure.
      const results = await ledgerLock.run(async () => {
        // Group the log ids by the book they are really stored in (see bookCandidates)
        const books: { [bookId: string]: ILedgerBook } = {}
        const read = async (d: string) => (books[d] = books[d] ?? (await methods.getBook(d, false, true)))
        const targets: { [bookId: string]: Set<string> } = {}
        for (const log of logs) {
          let where: string | null = null
          for (const d of bookCandidates(log.end)) {
            if ((await read(d)).some((row) => row._id === log._id)) {
              where = d
              break
            }
          }
          if (!where) {
            console.warn(`deleteLogs: ${log._id} was not found in its book or the books either side`)
            continue
          }
          ;(targets[where] = targets[where] || new Set()).add(log._id)
        }
        const written = []
        for (const date of Object.keys(targets)) {
          const ids = targets[date]
          const newBook = books[date].filter((row) => !ids.has(row._id))
          written.push(await methods.putBook(date, newBook))
          deletedIds.push(...ids)
          update((s) => {
            s.books[date] = newBook
            s.hash = methods.getHash(s)
            return s
          })
        }
        return written
      })
      // Nothing found: say so (it said "Note Deleted" and reopened Plan tasks for a note that stayed)
      if (logs.length && !deletedIds.length) {
        const err: any = new Error('That note was not found, so nothing was deleted.')
        err.notFound = true
        throw err
      }
      methods.hooks.run('onLogsDeleted', results)
      // The ids of the deleted logs, for views that patch their lists (timeline-loader)
      methods.hooks.run('onLogIdsDeleted', deletedIds)
      return results
    },

    /***
     * Import Function
     */
    async import(rows: Array<NLog>, statusFunc: Function) {
      let importer = new LedgerImporter(Storage, rows, statusFunc, ledgerTools)
      return await ledgerLock.run(() => importer.import())
    },

    async queryAll(term, start, end) {
      let logs = await methods.query({ start, end, search: term })
      return logs.sort((a, b) => {
        return a.end < b.end ? 1 : -1
      })
    },

    // async queryPerson(username, start, end) {
    //   let logs = await methods.query({ start, end, search: `@${username}` })
    //   return logs.sort((a, b) => {
    //     return a.end < b.end ? 1 : -1
    //   })
    // },

    async queryTag(tag, start, end) {
      let logs = await methods.query({ start, end, search: `#${tag}` })
      return logs.sort((a, b) => {
        return a.end < b.end ? 1 : -1
      })
    },


    async getDay(date) {
      return methods.query({
        start: dayjs(date).startOf('day'),
        end: dayjs(date).endOf('day'),
      })
    },
    async getMemories() {
      let memories = await ledgerTools.getMemories(methods.getDay)
      update((state) => {
        state.memories = memories
        return state
      })
    },

    getState() {
      let state
      update((s) => {
        state = s
        return s
      })
      return state
    },

    /**
     * Main Ledger Query Function
     * This is used for almost everything that needs logs.. Stats, History, Today, etc.
     * @param {Object} options
     */
    async query(options: IQueryOptions) {
      let state = methods.getState()
      let ledgerResults: any = await ledgerTools.query(options, state.books)
      /**
       * If this is a fresh call (default)
       * then let's take the book results and
       * save them to the ledger for faster
       * lookups
       */
      if (options.fresh !== false) {
        update((state) => {
          state.books = { ...state.books, ...ledgerResults.books }
          state.hash = methods.getHash(state)
          return state
        })
      }

      // return ledgerTools.query(options, state.books);
      return ledgerResults.logs
    },
  }

  const { subscribe, set, update } = writable(base)

  return {
    methods,
    update,
    subscribe,
    ...methods,
    reset() {
      return set(base)
    },
  }
}

export const LedgerStore = ledgerInit()
export const LedgerStoreSaving = writable(false)

// LedgerStore.subscribe((s) => {
//   console.log(
//     `🔯 Ledger Store`,
//     s,
//     Object.keys(s.books).map((b) => s.books[b])
//   )
// })
/**
 * Save A Log!
 *
 * This is the main function to save a new log
 * It should not be used for updating
 * @param {NLog} log
 */

type LogSaveResponseType = { log: NLog; date: string }

type SaveLogProps = {
  silent?: boolean
  /** Filled with timing marks (modules/perf/save-timings.ts) */
  timing?: SaveTimingMarks
}
/**
 * Save a Log
 * @param {Nlog} log
 * @returns {Promise<LogSaveResponseType>}
 */
/**
 * Contract: resolves with { log, date } once the log is stored, or with
 * undefined when it could not be saved (the error is shown to the user).
 * It never rejects. Callers must keep the user's input when it resolves undefined.
 */
/**
 * Logs waiting for a position, by book. One fix serves all of them, and each book is
 * written once (rapid taps without a known position cause one extra write per book).
 */
const locationPatches = new Map<string, Set<string>>()
let locationPatchWait: Promise<void> | null = null
const addLocationLater = (id: string, bookDateId: string) => {
  const ids = locationPatches.get(bookDateId) || new Set<string>()
  ids.add(id)
  locationPatches.set(bookDateId, ids)
  if (locationPatchWait) return
  locationPatchWait = whenLocated().then(
    async (loc) => {
      const batch = [...locationPatches.entries()]
      locationPatches.clear()
      locationPatchWait = null
      for (const [bookId, ids] of batch) {
        await LedgerStore.addLocation(bookId, ids, loc).catch((e) => console.error(`Could not add the position to ${bookId}`, e))
      }
    },
    (e) => {
      // No position: these logs stay without one, as when a lookup timed out before
      locationPatches.clear()
      locationPatchWait = null
      console.warn('No position for the last entries', e?.message || e)
    }
  )
}
/** Resolves when queued positions are written (tests) */
export const locationPatchesSettled = async () => {
  while (locationPatchWait) await locationPatchWait
}

export const saveLog = async (log: NLog, props?: SaveLogProps): Promise<LogSaveResponseType | undefined> => {
  LedgerStoreSaving.set(true)
  try {
    const _log: NLog = await prepareLog(log, undefined, props?.timing)
    const saved = await LedgerStore._saveLog(_log, props)
    if (saved) finishSaveTiming(props?.timing)
    if (saved && saved.log._id && needsLocationAfterSave(_log)) addLocationLater(saved.log._id, saved.date)
    if (saved && _log.score >= 2) {
      Interact.confetti({ show: true, timeout: 2500 })
    }
    return saved
  } catch (e) {
    console.error(`Error Saving log: ${e}`)
    Interact.error(e.message)
    return undefined
  } finally {
    LedgerStoreSaving.set(false)
  }
}

/**
 * Prepare a Log to be saved
 * This will lookup a location, if needed. Then score the note
 * against the current time and known trackers
 * @param {Nlog} log
 * @param {ITrackers} knownTrackers
 * @returns {NLog}
 */
export const prepareLog = async (log: NLog, knownTrackers?: ITrackers, timing?: SaveTimingMarks) => {
  log = await logAppendLocationIfNeeded(log)
  markSaveStep(timing, 'locate')
  const locateLater = needsLocationAfterSave(log)
  if (timing) timing.location = !getRawPrefs().alwaysLocate ? 'off' : locateLater ? 'later' : 'now'
  log.score = log.score || ScoreNote(log.note, log.end, knownTrackers)
  markSaveStep(timing, 'score')
  log = ledgerTools.prepareLogForSave(log)
  if (locateLater) markAwaitingLocation(log)
  markSaveStep(timing, 'prepare')
  return log
}

/**
 * Query to Usage Map
 * Takes a Query, and returns an array of logs
 * @param {IQueryOptions} query
 * @param {ITrackables} known
 * @returns {Promise<TrackableUsageMap>}
 */
export const queryToUsageMap = async (query: IQueryOptions, known: ITrackables): Promise<TrackableUsageMap> => {
  const logs: Array<NLog> = await LedgerStore.query(query)
  const usage = logsToTrackableUsage(logs, { trackables: known, caller: 'queryToUsageMap' })
  return usage
}

/**
 * Query to Trackable Usage
 * Takes a query, and a trackable and returns a TrackableUsage
 * @param {ITrackable} trackable
 * @param {IQueryOptions} query
 * @param {ITrackables} known
 * @returns {Promise<TrackableUsage>}
 */
export const queryToTrackableUsage = async (
  trackable: Trackable,
  query: IQueryOptions,
  known: ITrackables
): Promise<TrackableUsage> => {
  const usages = await queryToUsageMap(query, known)
  return usages[trackable.tag] || new TrackableUsage({ trackable, dates: [], values: [] })
}

/**
 * It takes a trackable, a start and end date, and a list of known trackables, and returns a trackable
 * usage
 * @param {Trackable} trackable - The trackable you want to get the usage for.
 * @param {Dayjs} start - The start of the period you want to get the usage for
 * @param {Dayjs} end - The end date of the period you want to get the usage for.
 * @param {ITrackables} known - ITrackables - this is a map of trackables that have already been
 * queried. This is used to prevent duplicate queries.
 * @returns A promise that resolves to a TrackableUsage or undefined
 */
export const getTrackableUsage = async (
  trackable: Trackable,
  start: Dayjs,
  end: Dayjs,
  known: ITrackables
): Promise<TrackableUsage | undefined> => {
  const usage = await queryToTrackableUsage(
    trackable,
    {
      start: start,
      end: end,
    },
    known
  )
  return usage
}

/**
 * It checks if the user is blocked from writing to the database
 * @returns A function that returns a boolean
 */
export const checkIfBlocked = (): boolean => {
  return false
}

/**
 * It prompts the user to upgrade their subscription.
 */
export const promptForUpgrade = async () => {
  let doUpgrade = await Interact.confirm(
    `Subscription Needed`,
    'You need to have a valid subscription to write to the Nomie encrypted cloud',
    'Upgrade'
  )

}

/**
 * `onLogNoteChange` is a function that takes a string and a log object, and returns a promise that
 * resolves to true after 200ms
 * @param {string} note - string - the new note value
 * @param {NLog} log - NLog - this is the log object that is being edited
 * @returns A promise that resolves to true
 */
/**
 * Pending inline note edits, one per log. Each edit is saved 200 ms after the
 * last keystroke for that log. Edits of different logs never cancel each
 * other (a single shared timer used to drop the first log's edit), and
 * flushPendingNoteChanges() saves them all right away, for example when the
 * app goes to the background.
 */
const pendingNoteChanges = new Map<string, { log: NLog; timer: any; resolvers: Array<(log: NLog) => void> }>()

const commitNoteChange = async (id: string): Promise<void> => {
  const pending = pendingNoteChanges.get(id)
  if (!pending) return
  pendingNoteChanges.delete(id)
  clearTimeout(pending.timer)
  try {
    await LedgerStore.updateLog(pending.log)
  } catch (e) {
    console.error('Could not save the note edit', e)
    Interact.error(`The edit could not be saved: ${e.message}`)
  }
  pending.resolvers.forEach((resolve) => resolve(pending.log))
}

export const onLogNoteChange = async (note: string, log: NLog): Promise<NLog> => {
  return new Promise((resolve) => {
    log.note = note
    const pending = pendingNoteChanges.get(log._id) || { log, timer: null, resolvers: [] }
    pending.log = log
    pending.resolvers.push(resolve)
    clearTimeout(pending.timer)
    pending.timer = setTimeout(() => commitNoteChange(log._id), 200)
    pendingNoteChanges.set(log._id, pending)
  })
}

/** Save every pending inline note edit now */
export const flushPendingNoteChanges = async (): Promise<void> => {
  await Promise.all(Array.from(pendingNoteChanges.keys()).map(commitNoteChange))
}
