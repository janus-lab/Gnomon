import Storage from '../domains/storage/storage'
import { writable } from 'svelte/store'

type DocStorePropTypes = {
  label: string
  key: string
  itemInitializer?: Function
  itemSerializer?: Function,
  onInitalized?(items:Array<any>, data?:any):void
}

export type ArrayStoreState = Array<any>

/**
 * Create a Key Value Store
 * // Like People
 * @param path
 * @param props
 * @returns
 */
export const createArrayStore = (path: string, props: DocStorePropTypes) => {
  const baseState: ArrayStoreState = []
  const { update, subscribe, set } = writable(baseState)
  let data: any = {};
  /**
   * Set when the last init() could not read the stored file. While set, writes are
   * refused: the in-memory state is empty or partial, and writing it would replace
   * the real data. A later successful init() clears it.
   */
  let loadError: Error | null = null
  /** True after a successful init(): only then is the state in memory the whole file */
  let loaded = false
  const assertLoaded = () => {
    if (loadError) {
      throw new Error(`${path} could not be loaded (${loadError.message}), so it was not changed.`)
    }
  }
  /**
   * Initialize the Store
   */
  const init = async (_data?:any): Promise<ArrayStoreState> => {
    // If any data passed, save it for later
    data = _data
    // Get the Map From Storage
    let storageData: any
    try {
      storageData = (await Storage.get(path)) || []
      loadError = null
      loaded = true
    } catch (e) {
      loadError = e instanceof Error ? e : new Error(String(e))
      console.error(`Could not load ${path}; writes to it are blocked until it loads`, e)
      throw e
    }

    // Handle corrupted data: if object was stored instead of array, convert it
    if (storageData && typeof storageData === 'object' && !Array.isArray(storageData)) {
      // Convert object to array using values
      storageData = Object.values(storageData)
      // Fix the corrupted data by writing the corrected version back
      await Storage.put(path, storageData)
    }

    // An item that can't be built blocks writes, like a failed read (else the next write
    // replaced the file with what little was in memory)
    let items: Array<any>
    try {
      items = (storageData || []).map((item: any) => {
        if (props.itemInitializer) return props.itemInitializer(item)
        return item
      })
    } catch (e) {
      loadError = e instanceof Error ? e : new Error(String(e))
      loaded = false
      console.error(`Could not read the items of ${path}; writes to it are blocked`, e)
      throw e
    }

    update((s) => items)
    if(props.onInitalized) props.onInitalized(items, data);
    return items
  }

  /**
   * Write to Storage
   * @param state
   * @returns
   */
  const serialize = (state: ArrayStoreState): ArrayStoreState =>
    state.map((item) => (props.itemSerializer ? props.itemSerializer(item) : item))

  /** Writes in flight: a failed sync write waits for them before it reloads what is stored */
  const inflight = new Set<Promise<unknown>>()
  const tracked = <T>(p: Promise<T>): Promise<T> => {
    inflight.add(p)
    p.then(
      () => inflight.delete(p),
      () => inflight.delete(p)
    )
    return p
  }

  /**
   * After a failed sync write: memory becomes what is stored once the other writes have landed.
   * Going back to a copy taken before would drop a local edit saved meanwhile (round 19). If the
   * file can't be read, memory keeps that copy.
   */
  const reloadAfterFailedWrite = async (fallback: ArrayStoreState) => {
    await Promise.allSettled([...inflight])
    try {
      const stored = await Storage.getStrict(path)
      const list = Array.isArray(stored) ? stored : []
      set(list.map((item: any) => (props.itemInitializer ? props.itemInitializer(item) : item)))
    } catch (e) {
      set(fallback)
    }
  }

  const _write = async (state: ArrayStoreState): Promise<ArrayStoreState> => {
    assertLoaded()
    await tracked(Storage.put(path, serialize(state)))
    return state
  }

  /**
   * Upsert and Item
   * @param item
   * @returns  Promise KVStore
   */
  const upsert = async (item: any): Promise<ArrayStoreState> => {
    let state: ArrayStoreState
    update((s) => {
      state = [...upsertArrayItem(s, item, props.key)]

      return state
    })
    return await _write(state)
  }

  const upsertArrayItem = (arr: Array<any>, item: any, keyName: string): ArrayStoreState => {
    let found: boolean = false
    let newArray = arr.map((loopItem) => {
      let loopKey = loopItem[keyName]
      let itemKey = item[keyName]
      if (loopKey == itemKey) {
        found = true
        return item
      } else {
        return loopItem
      }
    })
    if (!found) {
      newArray.push(item)
    }
    return newArray
  }

  /**
   * Upsert Many Items
   * @param items
   * @returns Promise KVStore
   */
  const upsertMany = async (items: ArrayStoreState): Promise<ArrayStoreState> => {
    let state
    update((s) => {
      state = s
      items.forEach((item) => {
        state = upsertArrayItem(state, item, props.key)
      })
      return [...state]
    })
    return await _write(state)
  }

  /**
   * Update Sync
   * Updates the state and writes to storage
   * @param kvItems
   * @returns promise ArrayStoreState
   */
  const updateSync = async (updateFunc: Function): Promise<ArrayStoreState> => {
    let state: ArrayStoreState
    update((s) => {
      state = updateFunc(s)
      return [...state]
    })
    return await _write(state)
  }

  /**
   * Remove an Item
   * @param item
   * @returns
   */
  const remove = async (item: any): Promise<ArrayStoreState> => {
    let state
    update((s) => {
      state = s.filter((s) => {
        return s[props.key] !== item[props.key]
      })
      return [...state]
    })
    return await _write(state)
  }

  /**
   * Sync (docs/specs/SYNC.md §7): change the file with what another device sent, through this
   * store (same rules as KVStore.applyRemote).
   */
  const applyRemote = async (change: (current: ArrayStoreState) => ArrayStoreState): Promise<boolean> => {
    if (!loaded) await init()
    assertLoaded()
    const before = rawState()
    const current = serialize(before)
    const next = change(current)
    if (next === current) return false
    if (!Array.isArray(next)) throw new Error(`${path}: a list was expected`)
    set(next.map((item) => (props.itemInitializer ? props.itemInitializer(item) : item)))
    try {
      await tracked(Storage.put(path, next))
    } catch (e) {
      await reloadAfterFailedWrite(before)
      throw e
    }
    return true
  }

  /**
   * Get Raw State
   * @returns ArrayStoreState
   */
  const rawState = (): ArrayStoreState => {
    let state: ArrayStoreState
    update((s) => {
      state = s
      return s
    })
    return state
  }

  // Return base methods
  return {
    init,
    upsert,
    upsertMany,
    remove,
    update,
    updateSync,
    applyRemote,
    subscribe,
    set,
    rawState,
  }
}
