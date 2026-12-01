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

describe('formulas with units and decimal commas (ready build review)', () => {
  it('a unit after {value} is written with the bare number, as Preview 19 did', () => {
    // Preview 20-22 wrote "#water((250)ml)", which Nomie reads as 1
    const r = expandInclude(t({ tag: 'glass', type: 'value', include: '#water({value}ml)' }), 250, ctxOf([{ tag: 'water' }]))
    expect(r.text).toBe('#water(250ml)')
    expect(r.problems).toEqual([])
  })
  it('a decimal comma works in a formula', () => {
    expect(t({ tag: 'rice', type: 'value', include: '#protein({value}*0,027)' }).getIncluded(180)).toBe('#protein(4.9)')
  })
  it('maths mixed with text stays text and is reported', () => {
    const r = expandInclude(t({ tag: 'x', type: 'value', include: '#water({value}/2 ml)' }), 250, ctxOf([{ tag: 'water' }]))
    expect(r.text).toBe('#water(250/2 ml)')
    expect(r.problems).toContainEqual({ kind: 'math', tag: 'water' })
  })
  it('a fixed amount with a comma stays as written, and the editor says it reads as 2', () => {
    const r = expandInclude(t({ tag: 'x', include: '#protein(2,5)' }), undefined, ctxOf([{ tag: 'protein' }]))
    expect(r.text).toBe('#protein(2,5)')
    expect(r.problems).toEqual([{ kind: 'comma', tag: 'protein', value: '2,5' }])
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
  // Round 22 (the owner's decision): a tick's value is a count, so its fixed amounts are per
  // item. Preview 20/21 added them once ("#egg(2) #protein(6)") and asked to "Make Egg per item"
  it("a food tick's fixed amounts count per item in a meal, with nothing to fix", () => {
    use(ctxOf([{ tag: 'egg', label: 'Egg', type: 'tick', include: '#protein(6) #calories(78)' }, { tag: 'protein', type: 'value' }, { tag: 'calories', type: 'value' }]))
    const r = expandInclude(t({ tag: 'breakfast', include: '#egg(2)' }), undefined)
    expect(r.text).toBe('#egg(2) #protein(12) #calories(156)')
    expect(r.problems).toEqual([])
  })
  it('the owner\'s breakfast: fixed egg, per-item toast, half portions', () => {
    use(ctxOf([
      { tag: 'egg', include: '#protein(6) #calories(78)' },
      { tag: 'toast', include: '#protein({value}*3) #calories({value}*80)' },
      { tag: 'protein', type: 'value' },
      { tag: 'calories', type: 'value' },
    ]))
    expect(t({ tag: 'breakfast', include: '#egg(2) #toast(1)' }).getIncluded(undefined)).toBe('#egg(2) #toast(1) #protein(15) #calories(236)')
    expect(t({ tag: 'snack', include: '#egg(0.5)' }).getIncluded(undefined)).toBe('#egg(0.5) #protein(3) #calories(39)')
  })
  it('counts multiply down a chain (2 breakfasts of 2 eggs: 4 eggs)', () => {
    use(ctxOf([{ tag: 'egg', include: '#protein(6)' }, { tag: 'breakfast', include: '#egg(2)' }, { tag: 'protein', type: 'value' }]))
    expect(t({ tag: 'feast', include: '#breakfast(2)' }).getIncluded(undefined)).toBe('#breakfast(2) #egg(4) #protein(24)')
  })
  it('a fixed rating, people and context stay as written', () => {
    use(ctxOf([{ tag: 'headache', math: 'mean' }, { tag: 'bad', include: '#headache(8) @anna +home' }]))
    expect(t({ tag: 'day', include: '#bad(2)' }).getIncluded(undefined)).toBe('#bad(2) #headache(8) @anna +home')
  })
  it('a tick on its own, or included without a count or with 1, is unchanged', () => {
    use(ctxOf([{ tag: 'egg', include: '#protein(6)' }, { tag: 'protein', type: 'value' }]))
    expect(t({ tag: 'egg', include: '#protein(6)' }).getIncluded(undefined)).toBe('#protein(6)')
    expect(t({ tag: 'egg', include: '#protein(6)' }).getIncluded(3)).toBe('#protein(6)')
    expect(t({ tag: 'a', include: '#egg' }).getIncluded(undefined)).toBe('#egg #protein(6)')
    expect(t({ tag: 'b', include: '#egg(1)' }).getIncluded(undefined)).toBe('#egg(1) #protein(6)')
  })
  it('a value tracker with fixed numbers adds them once, and says so', () => {
    use(ctxOf([{ tag: 'rice', label: 'Rice', type: 'value', include: '#protein(5)' }, { tag: 'protein', type: 'value' }]))
    const r = expandInclude(t({ tag: 'bowl', include: '#rice(180)' }), undefined)
    expect(r.text).toBe('#rice(180) #protein(5)')
    expect(r.problems).toContainEqual({ kind: 'fixed', tag: 'rice', label: 'Rice' })
  })
  it('an unknown tag is written and reported', () => {
    const r = expandInclude(t({ tag: 'x', include: '#protien(3)' }), undefined, ctxOf([{ tag: 'protein' }]))
    expect(r.text).toBe('#protien(3)')
    expect(r.problems).toEqual([{ kind: 'unknown', tag: 'protien' }])
  })
})

describe('editor helpers', () => {
  it('fixed includes', () => {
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
