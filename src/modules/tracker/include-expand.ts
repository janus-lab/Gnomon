/**
 * Also Include 2 (docs/specs/ALSO_INCLUDE.md): what a tracker's Also Include adds to a note.
 *
 * One function for every path that uses a tracker (a tap, the note box's suggestions, Plan,
 * streaks, plugins), worked out when saving, so the note stores plain numbers:
 *   #protein({value}*0.027)            → #protein(4.9)        (value 180, 1 decimal)
 *   #ppk({#protein.today}/{#weight.last}) → another tracker's last value or today's total
 *   #egg(2) #toast(1)                  → also adds Egg's and Toast's own includes (chaining)
 * Includes without formulas or chains come out exactly as before (byte for byte).
 *
 * Pure: no app stores. The app plugs its data in with setIncludeContextProvider (include-context.ts).
 */
import Mexp from 'math-expression-evaluator'

export type IncludeTracker = {
  tag: string
  type?: string
  include?: string
  default?: any
  math?: string
  label?: string
}

export type IncludeContext = {
  /** A tracker by tag (lowercase, no '#') */
  tracker?: (key: string) => IncludeTracker | undefined
  /** The last value recorded for a tracker, any day */
  last?: (key: string) => number | undefined
  /** The total so far on the day being tracked, by the tracker's own maths */
  today?: (key: string) => number | undefined
}

export type IncludeProblem =
  /** A tag that isn't one of your trackers (a typo, or a new tracker) */
  | { kind: 'unknown'; tag: string }
  /** A value the formula needs doesn't exist: this tag is left out of the note */
  | { kind: 'missing'; tag: string; ref: string }
  /** The result isn't a number (division by 0, an unknown {…}): left out, or kept as text */
  | { kind: 'math'; tag: string }
  /** A fixed amount with a decimal comma (2,5): Nomie reads it as 2 */
  | { kind: 'comma'; tag: string; value: string }
  /** A tracker that includes itself through others: not expanded again */
  | { kind: 'loop'; tag: string }
  /** More than MAX_DEPTH trackers deep: not expanded further */
  | { kind: 'depth'; tag: string }
  /** A value tracker included with an amount, whose own include has fixed numbers only */
  | { kind: 'fixed'; tag: string; label?: string }

export type IncludeResult = { text: string; problems: Array<IncludeProblem> }

export const MAX_DEPTH = 4

let provider: () => IncludeContext = () => ({})
/** The app's trackers, last values and today's totals (include-context.ts) */
export const setIncludeContextProvider = (fn: () => IncludeContext) => {
  provider = fn
}
export const currentIncludeContext = (): IncludeContext => provider()

type Seg =
  | { t: 'text'; s: string }
  | {
      t: 'tag'
      tag: string
      key: string
      inner?: string
      out?: string
      num?: number
      computed?: boolean
      chained?: boolean
      drop?: boolean
    }

const isSpace = (c: string) => /\s/.test(c)

/** Splits an include into text and #tag(inner) parts, keeping every character */
export const scanInclude = (s: string): Array<Seg> => {
  const segs: Array<Seg> = []
  let text = ''
  let i = 0
  while (i < s.length) {
    const c = s[i]
    const startsTag = c === '#' && (i === 0 || isSpace(s[i - 1])) && i + 1 < s.length && !/[\s#()]/.test(s[i + 1])
    if (!startsTag) {
      text += c
      i++
      continue
    }
    let j = i + 1
    while (j < s.length && !isSpace(s[j]) && s[j] !== '(' && s[j] !== ')') j++
    const tag = s.slice(i + 1, j)
    let inner: string | undefined
    let end = j
    if (s[j] === '(') {
      let depth = 0
      let k = j
      for (; k < s.length; k++) {
        if (s[k] === '(') depth++
        else if (s[k] === ')') {
          depth--
          if (depth === 0) break
        }
      }
      if (k >= s.length) {
        // unbalanced: copied as text, as before
        text += s.slice(i)
        break
      }
      inner = s.slice(j + 1, k)
      end = k + 1
    }
    if (text) segs.push({ t: 'text', s: text })
    text = ''
    segs.push({ t: 'tag', tag, key: tag.toLowerCase(), inner })
    i = end
  }
  if (text) segs.push({ t: 'text', s: text })
  return segs
}

const NUMBER = /^\s*-?\d+(\.\d+)?\s*$/
const ARITH = /^[\d\s.+\-*/()]+$/
const REF = /\{#([^{}.\s]+)\.(last|today)\}/gi
let mexp: any

export const round1 = (n: number): string => {
  const r = Math.round(n * 10) / 10
  return `${Object.is(r, -0) ? 0 : r}`
}

/** A value as a number: 180, "180", "2,5", "1:30" (h:m or h:m:s → seconds) */
export const toNumber = (v: any): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v !== 'string') return undefined
  const s = v.trim().replace(',', '.')
  if (NUMBER.test(s)) return parseFloat(s)
  if (/^\d+(:\d+){1,2}$/.test(s)) {
    const p = s.split(':').map((x) => parseInt(x, 10))
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 3600 + p[1] * 60
  }
  return undefined
}

/** The value {value} stands for: the entry's, else a tick's default or 1, else the default */
const resolveValue = (tracker: IncludeTracker, value: any): number | undefined => {
  const v = toNumber(value)
  if (v !== undefined) return v
  const d = toNumber(tracker.default)
  if (d !== undefined) return d
  return !tracker.type || tracker.type === 'tick' ? 1 : undefined
}

/** A tick (or a tracker without a type): its value is a count of items */
const isTick = (t: IncludeTracker): boolean => !t.type || t.type === 'tick'

/** A tracker's include has fixed numbers only (no {…} at all): #rice(180) would add them once */
export const isFixedInclude = (include: string | undefined): boolean => {
  if (!include || include.includes('{')) return false
  return scanInclude(include).some((s) => s.t === 'tag' && s.inner !== undefined && NUMBER.test(s.inner))
}

export type AmountMode = 'always' | 'per1' | 'per100' | 'none'
/** The amount sheet's result as include text */
export const amountToken = (tag: string, mode: AmountMode, amount?: number | string): string => {
  const a = `${amount ?? ''}`.trim().replace(',', '.')
  if (mode === 'none' || !a) return `#${tag}`
  if (mode === 'per1') return `#${tag}({value}*${a})`
  if (mode === 'per100') return `#${tag}({value}/100*${a})`
  return `#${tag}(${a})`
}

/** The tracker tags an include names (lowercase), for "recently included" lists */
export const includedTags = (include: string | undefined): Array<string> =>
  include ? scanInclude(include).flatMap((s) => (s.t === 'tag' ? [s.key] : [])) : []

const expand = (
  tracker: IncludeTracker,
  value: any,
  ctx: IncludeContext,
  depth: number,
  path: Array<string>,
  chained: boolean,
  problems: Array<IncludeProblem>,
  /** A tick included with a count (#egg(2)): its fixed amounts are per item (round 22) */
  count = 1
): Array<Seg> => {
  let include = tracker.include || ''
  if (!include.trim()) return []
  // As before: the old '*' placeholder (only in includes without any {…}), and {value} in text
  const legacy = value ? `${value}` : ''
  if (!include.includes('{')) include = include.replace(/\*/, legacy)
  const v = resolveValue(tracker, value)
  const out: Array<Seg> = []
  // Included trackers' own includes come after this tracker's parts: foods first, then nutrients
  const after: Array<Seg> = []

  for (const seg of scanInclude(include)) {
    if (seg.t === 'text') {
      out.push({ t: 'text', s: seg.s.replace(/\{value\}/gi, legacy) })
      continue
    }
    seg.chained = chained
    if (seg.inner !== undefined) {
      // A formula may use a decimal comma (0,027): new syntax, so nothing old changes
      const tpl = seg.inner.includes('{') ? seg.inner.replace(/(\d),(\d)/g, '$1.$2') : seg.inner
      if (tpl.includes('{') || /[+*/()]|\d\s*-|^\s*-\s*\D/.test(tpl)) {
        let missing: string | null = null
        if (/\{value\}/i.test(tpl) && v === undefined) missing = 'value'
        // In brackets for the maths ((-2)*3); as bare numbers when the result stays text
        // (#water({value}ml) is 250ml, as Preview 19 wrote it, not "(250)ml", read as 1)
        const fill = (wrap: boolean) =>
          tpl
            .replace(/\{value\}/gi, v === undefined ? '0' : wrap ? `(${v})` : `${v}`)
            .replace(REF, (_m, ref: string, which: string) => {
              const k = ref.toLowerCase()
              const n = which.toLowerCase() === 'last' ? ctx.last?.(k) : (ctx.today?.(k) ?? 0)
              if (n === undefined || !Number.isFinite(n)) {
                missing = missing || `#${ref}.${which.toLowerCase()}`
                return '0'
              }
              return wrap ? `(${n})` : `${n}`
            })
        const expr = fill(true)
        if (missing) {
          problems.push({ kind: 'missing', tag: seg.tag, ref: missing })
          seg.drop = true
        } else if (NUMBER.test(expr.replace(/^\s*\((-?[\d.]+)\)\s*$/, '$1'))) {
          // only a value ({value} alone): written as it is, not rounded
          seg.out = expr.replace(/^\s*\((-?[\d.]+)\)\s*$/, '$1').trim()
          seg.num = parseFloat(seg.out)
        } else if (ARITH.test(expr)) {
          let n: number
          try {
            if (!mexp) mexp = new Mexp()
            n = Number(mexp.eval(expr))
          } catch (e) {
            n = NaN
          }
          if (Number.isFinite(n)) {
            seg.num = n
            seg.computed = true
          } else {
            problems.push({ kind: 'math', tag: seg.tag })
            seg.drop = true
          }
        } else {
          // text Nomie can still read (250ml, 80kg, 1:30, …) or an unknown {…}: kept as it is,
          // with bare numbers. Maths mixed with text can't be worked out: said in the editor
          const text = fill(false)
          if (text.includes('{') || (/[+*/()]/.test(text) && !/^[\d\s.:]+$/.test(text))) problems.push({ kind: 'math', tag: seg.tag })
          seg.out = text
          seg.num = toNumber(text)
        }
      } else {
        seg.out = tpl
        seg.num = NUMBER.test(tpl) ? parseFloat(tpl) : undefined
        // Nomie reads #protein(2,5) as 2: kept as written (old notes), but said in the editor
        if (/^\s*-?\d+,\d+\s*$/.test(tpl)) problems.push({ kind: 'comma', tag: seg.tag, value: tpl.trim() })
        // Two eggs: each fixed amount twice. Only for trackers that add up (a rating stays)
        if (count !== 1 && seg.num !== undefined && (ctx.tracker?.(seg.key)?.math || 'sum') !== 'mean') {
          seg.num = seg.num * count
          seg.computed = true
        }
      }
    }
    // A tracker already in this chain (the tapped one, or one including this): it is in the note
    // already, so it is left out and not expanded again
    if (ctx.tracker && path.includes(seg.key)) {
      problems.push({ kind: 'loop', tag: seg.tag })
      seg.drop = true
    }
    out.push(seg)
    if (seg.drop) continue

    // Chaining: the included tracker's own include, with this tag's value
    const child = ctx.tracker?.(seg.key)
    if (!child) {
      if (ctx.tracker) problems.push({ kind: 'unknown', tag: seg.tag })
      continue
    }
    if (!child.include || !child.include.trim()) continue
    if (depth >= MAX_DEPTH) {
      problems.push({ kind: 'depth', tag: seg.tag })
      continue
    }
    const childValue = seg.inner === undefined ? undefined : seg.num
    // A tick's value is a count, so its fixed amounts are per item. A value tracker's is grams,
    // minutes…: whether its fixed amounts are per serving is unclear, so they stay as written
    const childCount = isTick(child) && childValue !== undefined ? childValue : 1
    if (!isTick(child) && childValue !== undefined && childValue !== 1 && isFixedInclude(child.include)) {
      problems.push({ kind: 'fixed', tag: seg.tag, label: child.label })
    }
    const sub = expand(child, childValue, ctx, depth + 1, [...path, seg.key], true, problems, childCount)
    if (sub.length) after.push({ t: 'text', s: ' ' }, ...sub)
  }
  return [...out, ...after]
}

/**
 * What `tracker`'s Also Include adds to a note for `value` (the tracker's own #tag(value) is
 * written by the caller, as before).
 */
export const expandInclude = (tracker: IncludeTracker, value?: any, ctx: IncludeContext = currentIncludeContext()): IncludeResult => {
  const problems: Array<IncludeProblem> = []
  if (!tracker || !tracker.include || !tracker.include.trim()) return { text: '', problems }
  const segs = expand(tracker, value, ctx, 1, [`${tracker.tag || ''}`.toLowerCase()], false, problems)

  // The same sum tracker from a chain: written once, with the total (average ones stay apart)
  let changed = segs.some((s) => s.t === 'tag' && (s.drop || s.chained))
  const tags = segs.filter((s) => s.t === 'tag' && !s.drop) as Array<Extract<Seg, { t: 'tag' }>>
  const groups = new Map<string, Array<Extract<Seg, { t: 'tag' }>>>()
  for (const s of tags) {
    if (s.num === undefined) continue
    if (!groups.has(s.key)) groups.set(s.key, [])
    groups.get(s.key)!.push(s)
  }
  for (const [key, list] of groups) {
    if (list.length < 2 || !list.some((s) => s.chained)) continue
    if ((ctx.tracker?.(key)?.math || 'sum') === 'mean') continue
    const keep = list[0]
    keep.num = list.reduce((a, s) => a + (s.num as number), 0)
    keep.computed = true
    list.slice(1).forEach((s) => (s.drop = true))
    changed = true
  }

  let text = segs
    .map((s) => {
      if (s.t === 'text') return s.s
      if (s.drop) return ''
      if (s.inner === undefined) return `#${s.tag}`
      return `#${s.tag}(${s.computed ? round1(s.num as number) : s.out})`
    })
    .join('')
  if (changed) text = text.replace(/[ \t]{2,}/g, ' ')
  const seen = new Set<string>()
  return {
    text: text.trim(),
    problems: problems.filter((p) => {
      const k = JSON.stringify(p)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    }),
  }
}
