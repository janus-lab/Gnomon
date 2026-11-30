/**
 * Splitting a stored file into items, and putting changes back (docs/specs/SYNC.md §4).
 * Pure functions on plain JSON values: the same code runs in the app and in the
 * two-device simulation.
 *
 * - book: an array of logs, one item per `_id`
 * - kv: an object, one item per key
 * - array: one item per key field, plus "@order" (the order of the keys)
 * - nested: an object holding maps (plan.json, exercise.json): "<map>.<id>" items plus "@rest"
 *
 * An array item without its key gets "h:<hash>" (it changes when the item does). When the
 * same key appears twice in an array, the first one syncs; the others stay as they are.
 */
import { itemHash, jsonCopy } from './sync-hash'
import type { SyncKind } from './sync-paths'

export const ORDER = '@order'
export const REST = '@rest'

export type Items = Map<string, any>

const keyOf = (item: any, field: string): string => {
  const k = item && typeof item === 'object' ? item[field] : undefined
  return k !== undefined && k !== null && k !== '' ? String(k) : `h:${itemHash(item)}`
}

export const splitFile = (kind: SyncKind, value: any): Items => {
  const items: Items = new Map()
  if (value === null || value === undefined) return items
  if (kind.type === 'book' || kind.type === 'array') {
    if (!Array.isArray(value)) throw new Error('expected a list')
    const field = kind.type === 'book' ? '_id' : kind.key
    const order: Array<string> = []
    for (const item of value) {
      const k = keyOf(item, field)
      if (items.has(k)) continue
      items.set(k, item)
      order.push(k)
    }
    if (kind.type === 'array') items.set(ORDER, order)
    return items
  }
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('expected an object')
  if (kind.type === 'kv') {
    for (const k of Object.keys(value)) if (value[k] !== undefined) items.set(k, value[k])
    return items
  }
  // nested
  const rest: any = {}
  for (const k of Object.keys(value)) {
    if (kind.maps.includes(k)) {
      const map = value[k]
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        for (const id of Object.keys(map)) if (map[id] !== undefined) items.set(`${k}.${id}`, map[id])
      }
    } else if (value[k] !== undefined) {
      rest[k] = value[k]
    }
  }
  items.set(REST, rest)
  return items
}

/** The file with the puts and deletes applied. `current` is never changed. */
export const applyToFile = (kind: SyncKind, current: any, puts: Map<string, any>, deletes: Set<string>): any => {
  if (kind.type === 'book' || kind.type === 'array') {
    const list: Array<any> = Array.isArray(current) ? [...current] : []
    const field = kind.type === 'book' ? '_id' : kind.key
    const firstIndex = new Map<string, number>()
    list.forEach((item, i) => {
      const k = keyOf(item, field)
      if (!firstIndex.has(k)) firstIndex.set(k, i)
    })
    // A delete removes every copy of the key (duplicates would otherwise bring it back)
    const removed = new Set<number>()
    list.forEach((item, i) => {
      const k = keyOf(item, field)
      if (k !== ORDER && deletes.has(k)) removed.add(i)
    })
    const appended: Array<any> = []
    for (const [k, v] of puts) {
      if (k === ORDER) continue
      const i = firstIndex.get(k)
      if (i !== undefined && !removed.has(i)) list[i] = jsonCopy(v)
      else appended.push(jsonCopy(v))
    }
    let next = list.filter((_, i) => !removed.has(i)).concat(appended)
    const order = puts.get(ORDER)
    if (kind.type === 'array' && Array.isArray(order)) {
      const rank = new Map<string, number>(order.map((k: string, i: number) => [k, i]))
      next = next
        .map((item, i) => ({ item, i, r: rank.get(keyOf(item, field)) }))
        .sort((a, b) => {
          if (a.r !== undefined && b.r !== undefined) return a.r - b.r
          if (a.r !== undefined) return -1
          if (b.r !== undefined) return 1
          return a.i - b.i
        })
        .map((x) => x.item)
    }
    return next
  }
  const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {}
  if (kind.type === 'kv') {
    const next = { ...base }
    for (const k of deletes) delete next[k]
    for (const [k, v] of puts) next[k] = jsonCopy(v)
    return next
  }
  // nested
  const next: any = { ...base }
  // Every map the file has is there, empty or not (empty maps are not items)
  for (const m of kind.maps) next[m] = next[m] && typeof next[m] === 'object' && !Array.isArray(next[m]) ? { ...next[m] } : {}
  const rest = puts.get(REST)
  if (rest && typeof rest === 'object') {
    for (const k of Object.keys(next)) if (!kind.maps.includes(k)) delete next[k]
    for (const k of Object.keys(rest)) if (!kind.maps.includes(k)) next[k] = jsonCopy(rest[k])
  }
  const split = (k: string): [string, string] | null => {
    const dot = k.indexOf('.')
    if (dot < 1) return null
    const m = k.slice(0, dot)
    return kind.maps.includes(m) ? [m, k.slice(dot + 1)] : null
  }
  for (const k of deletes) {
    const s = split(k)
    if (s && next[s[0]]) delete next[s[0]][s[1]]
  }
  for (const [k, v] of puts) {
    const s = split(k)
    if (!s) continue
    if (!next[s[0]] || typeof next[s[0]] !== 'object') next[s[0]] = {}
    next[s[0]][s[1]] = jsonCopy(v)
  }
  return next
}

/** Items whose deletion is never sent or applied: they are part of the file's shape */
export const isStructuralKey = (key: string): boolean => key === ORDER || key === REST
