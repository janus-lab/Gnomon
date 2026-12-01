import Storage from '../domains/storage/storage'
import { writable } from 'svelte/store'

type DocStorePropTypes = {
  label: string
  key: string
  itemInitializer?: Function
  itemSerializer?: Function
  initialized?: Function
}

export type KVStoreState = {
  [key: string]: any
}

export const kvToArray = (obj: KVStoreState) => {
  return Object.keys(obj).map((key) => {
    return obj[key]
  })
}

/**
 * Create a Key Value Store
 * // Like People
 * @param path
 * @param props
 * @returns
 */
export const createKVStore = (path: string, props: DocStorePropTypes) => {
  const baseState: KVStoreState = {}
  const { update, subscribe, set } = writable(baseState)
  let data: any = {}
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
  const init = async (_data?:any): Promise<KVStoreState> => {
    // Get the Map From Storage
    let map: any
    try {
      map = (await Storage.get(path)) || {}
      loadError = null
      loaded = true
    } catch (e) {
      loadError = e instanceof Error ? e : new Error(String(e))
      console.error(`Could not load ${path}; writes to it are blocked until it loads`, e)
      throw e
    }
    data = _data || {};

    // Handle corrupted data: if array was stored instead of object, convert it
    if (Array.isArray(map)) {
      const convertedMap: KVStoreState = {}
      map.forEach((item: any) => {
        if (item && item[props.key]) {
          const key = item[props.key]
          convertedMap[key] = item
        }
      })
      map = convertedMap
      // Fix the corrupted data by writing the corrected version back
      await Storage.put(path, map)
    }

    // Loop over each time
    // initialize if there's an initializer
    // An item that can't be built (e.g. a malformed tracker from an import) blocks writes, like
    // a failed read: the store was left 'loaded' with nothing in memory, and the next write
    // replaced the whole file with the one new item
    try {
      Object.keys(map).forEach((key: string) => {
        if (props.itemInitializer) {
          map[key] = props.itemInitializer(map[key], key)
        }
      })
    } catch (e) {
      loadError = e instanceof Error ? e : new Error(String(e))
      loaded = false
      console.error(`Could not read the items of ${path}; writes to it are blocked`, e)
      throw e
    }
    update((s) => map)

    if(props.initialized) {
      props.initialized(map, data);
    }
    return map
  }

  /**
   * Write to Storage
   * @param state
   * @returns
   */
  // Serialize into a new object: the store keeps its items (e.g. TrackerClass instances).
  // Writing the serialized copies back into the state made the next write serialize plain
  // objects (no asObject getter), which dropped every other item from the file.
  const serialize = (state: KVStoreState): KVStoreState => {
    const out: KVStoreState = {}
    Object.keys(state).forEach((key) => {
      const item = state[key]
      const serialized = props.itemSerializer && item ? props.itemSerializer(item) : item
      out[key] = serialized === undefined ? item : serialized
    })
    return out
  }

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
  const reloadAfterFailedWrite = async (fallback: KVStoreState) => {
    await Promise.allSettled([...inflight])
    try {
      const stored = await Storage.getStrict(path)
      const map = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
      const items: KVStoreState = {}
      Object.keys(map).forEach((key) => {
        items[key] = props.itemInitializer ? props.itemInitializer(map[key], key) : map[key]
      })
      set(items)
    } catch (e) {
      set(fallback)
    }
  }

  const _write = async (state: KVStoreState): Promise<KVStoreState> => {
    assertLoaded()
    await tracked(Storage.put(path, serialize(state)))
    return state
  }

  /**
   * Upsert and Item
   * @param item
   * @returns  Promise KVStore
   */
  const upsert = async (item: any): Promise<KVStoreState> => {
    let state
    update((s) => {
      const key = item[props.key]
      s[key] = props.itemInitializer ? props.itemInitializer(item) : item
      state = s
      return s
    })
    return await _write(state)
  }

  /**
   * Upsert Many Items
   * @param items
   * @returns Promise KVStore
   */
  const upsertMany = async (items: KVStoreState): Promise<KVStoreState> => {
    let state
    update((s) => {
      Object.keys(items).forEach((key) => {
        const item = items[key]
        s[key] = props.itemInitializer ? props.itemInitializer(item) : item
      })
      state = s
      return s
    })
    return await _write(state)
  }

  /**
   * Update Sync
   * Updates the state and writes to storage
   * @param kvItems
   * @returns promise KVStoreState
   */
  const updateSync = async (updateFunc: Function): Promise<KVStoreState> => {
    let state: KVStoreState
    update((s) => {
      state = updateFunc(s)
      return state
    })
    return await _write(state)
  }

  /**
   * Remove an Item
   * @param item
   * @returns
   */
  const remove = async (item: any): Promise<KVStoreState> => {
    let state
    update((s) => {
      let key = item[props.key]
      if (key && s[key]) {
        delete s[key]
      }
      state = s
      return s
    })

    return await _write(state)
  }

  /**
   * Sync (docs/specs/SYNC.md §7): change the file with what another device sent, through this
   * store, so memory and storage stay the same and a later local change can't write an old copy
   * back. `change` gets the file as it would be stored and returns the next one (the same object
   * when nothing changes). Loads the file first if it isn't loaded. On a failed write the state in
   * memory goes back and the error is passed on.
   */
  const applyRemote = async (change: (current: KVStoreState) => KVStoreState): Promise<boolean> => {
    if (!loaded) await init()
    assertLoaded()
    const before = rawState()
    const current = serialize(before)
    const next = change(current)
    if (next === current) return false
    const items: KVStoreState = {}
    Object.keys(next).forEach((key) => {
      items[key] = props.itemInitializer ? props.itemInitializer(next[key], key) : next[key]
    })
    set(items)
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
   * @returns KVStoreState
   */
  const rawState = (): KVStoreState => {
    let state: KVStoreState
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
