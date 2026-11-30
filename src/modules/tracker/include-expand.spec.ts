/**
 * Also Include 2 (docs/specs/ALSO_INCLUDE.md §4): formulas worked out when saving, references
 * to other trackers, chaining, merging, and byte-for-byte compatibility for old includes.
 * The behaviour tests go through TrackerClass.getIncluded, the function every save path uses.
 */
import { afterEach, describe, expect, it } from 'vitest'
import TrackerClass from './TrackerClass'
import {
  amountToken,
  expandInclude,
  includedTags,
  isFixedInclude,
  makePerItem,
  round1,
  setIncludeContextProvider,
  type IncludeContext,
} from './include-expand'

/** Preview 19's getIncluded, to compare old includes against */
const oldGetIncluded = (include: string, value: any) => {
  let s = include || ''
  if (s.search('{value}') > -1) s = s.replace(/\{value\}/gi, value || '')
  else s = s.replace(/\*/, value || '')
  return s.trim()
}

const t = (o: any) => new TrackerClass({ type: 'tick', ...o })
const ctxOf = (trackers: Array<any>, last: Record<string, number> = {}, today: Record<string, number> = {}): IncludeContext => {
  const map = new Map(trackers.map((x) => [x.tag.toLowerCase(), x instanceof TrackerClass ? x : t(x)]))
  return { tracker: (k) => map.get(k), last: (k) => last[k], today: (k) => today[k] }
}
const use = (ctx: IncludeContext) => setIncludeContextProvider(() => ctx)

afterEach(() => setIncludeContextProvider(() => ({})))

describe('old includes come out exactly as before', () => {
  const cases: Array<[string, any]> = [
    ['#water @anna +home', undefined],
    ['#protein(6) #calories(78) #fat(5) #carbs(0.6)', undefined],
    ['  #a(1)   some text,  ^later  ', 3],
    ['#dose({value})', 2],
    ['#dose({value})', 12.25],
    ['#x(*)', 5],
    ['#x(*)', undefined],
    ['Drank {value} beers', 3],
    ['#weight(80kg) #run(1:30:00)', 1],
    ['#mood(3) #mood(4)', undefined],
    ['#unbalanced(3 text', 1],
    ['#καφές(2) #χ', undefined],
  ]
  it.each(cases)('%s (value %s): same text with and without the app\'s trackers', (include, value) => {
    const tr = t({ tag: 'root', include })
    expect(tr.getIncluded(value)).toBe(oldGetIncluded(include, value))
    use(ctxOf([{ tag: 'water' }, { tag: 'protein' }, { tag: 'a' }, { tag: 'mood', math: 'mean' }]))
    expect(tr.getIncluded(value)).toBe(oldGetIncluded(include, value))
  })
})

describe('formulas are worked out when saving (1 decimal)', () => {
  it('per gram: 180 g of rice', () => {
    const rice = new TrackerClass({ type: 'value', tag: 'rice', include: '#protein({value}*0.027) #calories({value}/100*130)' })
    // Preview 19 stored the formula: "#protein(180*0.027) #calories(180/100*130)"
    expect(rice.getIncluded(180)).toBe('#protein(4.9) #calories(234)')
  })
  it("the tip's own example now saves a number", () => {
    expect(t({ tag: 'beer', type: 'value', include: '#alcohol({value}*0.5)' }).getIncluded(12)).toBe('#alcohol(6)')
  })
  it('a tick counts as 1, or its default', () => {
    expect(t({ tag: 'egg', include: '#protein({value}*6)' }).getIncluded(undefined)).toBe('#protein(6)')
    expect(t({ tag: 'egg', include: '#protein({value}*6)', default: 2 }).getIncluded(2)).toBe('#protein(12)')
  })
  it('timers in seconds, value 0 is a value, spaces inside brackets are fine', () => {
    expect(t({ tag: 'walk', type: 'timer', include: '#minutes({value} / 60)' }).getIncluded(5400)).toBe('#minutes(90)')
    expect(t({ tag: 'x', type: 'value', include: '#y({value}*3+1)' }).getIncluded(0)).toBe('#y(1)')
  })
  it('rounding', () => {
    expect(round1(4.86)).toBe('4.9')
    expect(round1(6.0)).toBe('6')
    expect(round1(-0.01)).toBe('0')
    expect(round1(1234.56)).toBe('1234.6')
  })
  it('a result that is not a number leaves that tag out (never a wrong number)', () => {
    const r = expandInclude(t({ tag: 'x', type: 'value', include: '#a({value}/0) #b(2)' }), 5, {})
    expect(r.text).toBe('#b(2)')
    expect(r.problems).toEqual([{ kind: 'math', tag: 'a' }])
  })
  it('a value tracker without a value leaves {value} tags out', () => {
    const r = expandInclude(t({ tag: 'x', type: 'value', include: '#a({value}*2) @anna' }), undefined, {})
    expect(r.text).toBe('@anna')
    expect(r.problems[0]).toMatchObject({ kind: 'missing', ref: 'value' })
  })
})

describe('values of other trackers', () => {
  const ctx = () => ctxOf([{ tag: 'protein' }, { tag: 'weight', type: 'value' }, { tag: 'ppk', type: 'value' }], { weight: 80 }, { protein: 120 })
  it('{#tag.last} and {#tag.today}', () => {
    use(ctx())
    expect(t({ tag: 'check', include: '#ppk({#protein.today}/{#weight.last})' }).getIncluded(undefined)).toBe('#ppk(1.5)')
  })
  it('today with nothing tracked yet is 0', () => {
    use(ctx())
    expect(t({ tag: 'check', include: '#ppk({#carbs.today}+1)' }).getIncluded(undefined)).toBe('#ppk(1)')
  })
  it('a last value that does not exist leaves the tag out, the rest stays', () => {
    const r = expandInclude(t({ tag: 'check', include: '#ppk({#height.last}*2) #protein(1)' }), undefined, ctx())
    expect(r.text).toBe('#protein(1)')
    expect(r.problems).toContainEqual({ kind: 'missing', tag: 'ppk', ref: '#height.last' })
  })
})

describe('chaining', () => {
  const egg = { tag: 'egg', include: '#protein({value}*6) #calories({value}*78)' }
  const toast = { tag: 'toast', include: '#protein({value}*3) #calories({value}*80)' }
  const foods = () => [egg, toast, { tag: 'protein', type: 'value' }, { tag: 'calories', type: 'value' }]

  it("a meal adds its foods' nutrients, each nutrient once with the total, foods stay in the note", () => {
    use(ctxOf(foods()))
    // Preview 19: "#egg(2) #toast(1)"
    expect(t({ tag: 'breakfast', include: '#egg(2) #toast(1)' }).getIncluded(undefined)).toBe('#egg(2) #toast(1) #protein(15) #calories(236)')
  })
  it('a meal of meals, and other text along the way', () => {
    use(ctxOf([...foods(), { tag: 'breakfast', include: '#egg(2) #toast(1) +home' }]))
    expect(t({ tag: 'brunch', include: '#breakfast #coffee @anna' }).getIncluded(undefined)).toBe(
      '#breakfast #coffee @anna #egg(2) #toast(1) +home #protein(15) #calories(236)'
    )
  })
  it('average trackers are not added up', () => {
    use(ctxOf([{ tag: 'mood', math: 'mean' }, { tag: 'nap', include: '#mood(4)' }]))
    expect(t({ tag: 'sunday', include: '#mood(2) #nap' }).getIncluded(undefined)).toBe('#mood(2) #nap #mood(4)')
  })
  it('loops stop: each tracker appears once', () => {
    use(ctxOf([{ tag: 'a', include: '#b' }, { tag: 'b', include: '#a #c' }, { tag: 'c' }]))
    const r = expandInclude(t({ tag: 'a', include: '#b' }), undefined)
    expect(r.text).toBe('#b #c')
    expect(r.problems).toContainEqual({ kind: 'loop', tag: 'a' })
  })
  it(`chains stop after 4 levels`, () => {
    use(ctxOf(['l1', 'l2', 'l3', 'l4', 'l5', 'l6'].map((tag, i, a) => ({ tag, include: a[i + 1] ? `#${a[i + 1]}` : '' }))))
    const r = expandInclude(t({ tag: 'root', include: '#l1' }), undefined)
    expect(r.text).toBe('#l1 #l2 #l3 #l4')
    expect(r.problems).toContainEqual({ kind: 'depth', tag: 'l4' })
  })
  it('a food with fixed numbers adds them once, and says so', () => {
    use(ctxOf([{ tag: 'egg', label: 'Egg', include: '#protein(6)' }, { tag: 'protein', type: 'value' }]))
    const r = expandInclude(t({ tag: 'breakfast', include: '#egg(2)' }), undefined)
    expect(r.text).toBe('#egg(2) #protein(6)')
    expect(r.problems).toContainEqual({ kind: 'fixed', tag: 'egg', label: 'Egg' })
  })
  it('an unknown tag is written and reported', () => {
    const r = expandInclude(t({ tag: 'x', include: '#protien(3)' }), undefined, ctxOf([{ tag: 'protein' }]))
    expect(r.text).toBe('#protien(3)')
    expect(r.problems).toEqual([{ kind: 'unknown', tag: 'protien' }])
  })
})

describe('editor helpers', () => {
  it('make it per item', () => {
    expect(makePerItem('#protein(6) #calories(78) @anna #mood')).toBe('#protein({value}*6) #calories({value}*78) @anna #mood')
    expect(isFixedInclude('#protein(6) @anna')).toBe(true)
    expect(isFixedInclude('#protein({value}*6)')).toBe(false)
    expect(isFixedInclude('#water @anna')).toBe(false)
  })
  it('amount sheet', () => {
    expect(amountToken('protein', 'always', 6)).toBe('#protein(6)')
    expect(amountToken('protein', 'per1', '6')).toBe('#protein({value}*6)')
    expect(amountToken('protein', 'per100', '2,7')).toBe('#protein({value}/100*2.7)')
    expect(amountToken('protein', 'none')).toBe('#protein')
  })
  it('included tags', () => {
    expect(includedTags('#Protein({value}*6) @anna #carbs')).toEqual(['protein', 'carbs'])
  })
})
