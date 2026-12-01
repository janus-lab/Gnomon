import { Trackable } from '../../domains/trackable/Trackable.class'
import { uomFormat } from '../../domains/uom/uom-utils'
import { normalizeExerciseConfig, primaryMath, primaryUom, type ExerciseConfig } from '../../domains/exercise/exercise-model'
import math from '../../utils/math/math'
import { expandInclude } from './include-expand'
import { parseNumber } from '../../utils/parseNumber/parseNumber'
import nid from '../nid/nid'
import ScoreTracker from '../scoring/score-tracker'
import type { ICondition } from '../scoring/score-tracker'
import type { Token } from '../tokenizer/lite'
import type { IFocusUnit } from '../../domains/focus/focus-utils'

export type ITrackerType = 'tick' | 'habit' | 'value' | 'range' | 'picker' | 'note' | 'timer' | 'exercise'
export type ITrackerMath = 'sum' | 'mean'

export function toTag(str: string) {
  return (str || '')
    .replace(/('|"|\?|-|\)|\(|\*|\&|\||\$|\@|\+|\#)/gi, '')
    .trim()
    .replace(/( )/g, '_')
    .toLowerCase()
}

export const isTrackableType = (payload: any): Boolean => {
  if (!payload.id) return false
  if (!payload.tag) return false
  return true
}

export type ITracker = {
  id?: string // Id of Tracker
  tag?: string // Tag of Tracker
  label?: string // Label of the Tracker
  type?: ITrackerType // Type of Tracker
  color?: string // Color of Tracker
  math?: ITrackerMath // Sum Mean?
  ignore_zeros?: boolean // Ignore Zeros when doing maths
  uom?: string // Unit of Measure KEY
  emoji?: string // Emoji for the Tracker
  default?: number // Default value for a tracker
  max?: number // Max of a Range
  min?: number // Min of a Range
  minLabel?: string;
  maxLabel?: string;
  step?: number // number of steps for a range
  score?: number // Current Score?
  score_calc?: any // Positivity Score calc
  goal?: any // NOT USED
  one_tap?: boolean // One tapper?
  combo_touch_only?: boolean // Combo: range and value items are only logged once touched
  include?: string // Content to always include when tracking this tracker
  /** Quick amounts in the value input, e.g. [{label: 'My bowl', value: 180}] (spec ALSO_INCLUDE §6) */
  portions?: Array<{ label: string; value: number }>
  note?: string // Content to include when a note tracker
  hidden?: boolean // Hidden from All Board
  started?: number // If its started (and a timer based tracker)
  timeTracked?: number
  picks?: Array<string> // Picks for a Picker type of tracker
  exercise?: any // Exercise trackers: measurements, units, defaults (domains/exercise)
  focus?: Array<IFocusUnit>
  habitChoice?: Array<string> // i.e, yes/no or done/failed etc
}

export default class TrackerClass {
  public id?: string // Id of Tracker
  public tag: string // Tag of Tracker
  public label?: string // Label of the Tracker
  public type?: ITrackerType // Type of Tracker
  public color?: string // Color of Tracker
  public math?: ITrackerMath // Sum Mean?
  public ignore_zeros?: boolean // Ignore Zeros when doing maths
  public uom?: string // Unit of Measure KEY
  public emoji?: string // Emoji for the Tracker
  public avatar?: string
  public default?: number // Default value for a tracker
  public max?: number // Max of a Range
  public min?: number // Min of a Range
  public maxLabel?: string // Max of a Range
  public minLabel?: string // Min of a Range
  public step?: number // Steps for Range
  public score?: number | 'custom' // Current Score?
  public score_calc?: Array<ICondition> // Positivity Score calc
  public goal?: any // NOT USED
  public one_tap?: boolean // One tapper?
  public combo_touch_only?: boolean // Combo: range and value items are only logged once touched
  public include?: string // Content to always include when tracking this tracker
  public portions?: Array<{ label: string; value: number }>
  public note?: string // Content to include when a note tracker
  public hidden?: boolean // Hidden from All Board
  public started?: number // If its started (and a timer based tracker)
  public timeTracked?: number // amount of time previously tracker if paused (and a timer based tracker)
  public picks?: Array<string> // Picks for a Picker type of tracker
  public exercise?: ExerciseConfig // Exercise trackers: measurements, units, defaults
  public habitChoice?: Array<string> // i.e, yes/no or done/failed etc
  public _dirty?: boolean
  public focus?: Array<IFocusUnit>

  constructor(starter) {
    // Starter is generic object with params
    starter = starter || {}
    // The tracker name
    this.tag = this.toTag(starter.tag || '')
    //
    if (!this.tag.length) {
      this._dirty = true
    } else {
      this._dirty = undefined
    }
    this.id = starter.id || nid()
    // Set the Type of the Input
    this.type = starter.type || 'tick'
    // Set the color if it's passed
    this.color = starter.color || '#369DD3'
    // Set Math if it's passed
    this.math = starter.math || 'sum'
    // Set Zeros is its passed
    this.ignore_zeros = starter.ignore_zeros || false
    // Set UOM or default to num
    this.uom = starter.uom || 'num'
    // Set the Mind Body Spirit focus
    this.focus = starter.focus || []
    // Set if encrypt
    // this.always_encrypt = starter.always_encrypt === true ? true : false
    // SEt Emoji
    this.emoji = starter.emoji || null
    this.avatar = starter.avatar || null
    // set Default value
    this.default = starter.default
    // max
    if (this.type === 'range') {
      // Each end on its own: the minimum used to depend on the maximum (a range with a maximum
      // and no minimum threw on null.toString(), and a maximum of 0 became 10)
      const given = (v: any) => v !== undefined && v !== null && `${v}`.trim() !== ''
      this.max = given(starter.max) ? `${starter.max}` : '10'
      this.min = given(starter.min) ? `${starter.min}` : '1'
      // step
      this.step = starter.step || '1'
      this.minLabel = starter.minLabel;
      this.maxLabel = starter.maxLabel;
    }
    // score
    this.score = starter.score
    // Dynamic Score
    this.score_calc = starter.score_calc
    // Goal Config
    this.goal = starter.goal
    // one tap
    this.one_tap = starter.one_tap === true ? true : false
    // combo: off by default, so range and value items log their default when not touched
    this.combo_touch_only = starter.combo_touch_only === true ? true : false
    // include
    this.include = starter.include || ''
    // Quick amounts: kept only when set, so trackers without them are stored exactly as before
    if (Array.isArray(starter.portions) && starter.portions.length) {
      this.portions = starter.portions
        .filter((p: any) => p && `${p.label || ''}`.trim() && Number.isFinite(Number(p.value)))
        .map((p: any) => ({ label: `${p.label}`.trim(), value: Number(p.value) }))
    }
    // Primary NOte
    this.note = starter.note

    // Hide from All Board
    this.hidden = starter.hidden === true ? true : false

    // If it's a timer, set if started else null
    if (this.type === 'timer') {
      this.started = starter.started
      this.timeTracked = starter.timeTracked || 0
    }

    // Exercise trackers: which measurements, units, defaults (kept if the type changes back)
    if (this.type === 'exercise') {
      this.exercise = normalizeExerciseConfig(starter.exercise)
      // The note value is the exercise's main measurement, so its unit and math always follow
      // the config (a Timed exercise saved with uom 'num' showed 70 instead of 1m 10s; a
      // weight-only exercise summed top weights: primaryMath)
      this.uom = primaryUom(this.exercise)
      this.math = primaryMath(this.exercise)
    } else if (starter.exercise) this.exercise = starter.exercise

    this.picks = starter.picks || undefined
    this.habitChoice = starter.habitChoice || ["Done","Failed"]

    if (starter.label) {
      this.label = starter.label
    } else {
      this.label = this.displayTag()
    }
  }

  getUID() {
    return nid(this.tag)
  }

  toTrackable(value?: string | number): Trackable {
    return new Trackable({
      type: 'tracker',
      id: this.id,
      tracker: this,
      value: parseNumber(value),
    })
  }

  /**
   * Generate a Note Chunk for this Tracker
   * @param value
   */
  /**
   * The note a long press (or a timer's stop) saves: #tag(value), else #tag(default), else #tag,
   * plus Also Include, as a tap saves it. (Before: without a default the include was left out,
   * so a long press on Egg saved "#egg" without its nutrients, and a default of 0 was lost.)
   */
  toNoteString(value: number | undefined = undefined) {
    const hasDefault = this.default !== undefined && this.default !== null && `${this.default}` !== ''
    const v = value !== undefined ? value : hasDefault ? this.default : undefined
    const head = v !== undefined ? `#${this.tag}(${v})` : `#${this.tag}`
    const included = this.include && this.include.trim() ? this.getIncluded(v) : ''
    return `${head} ${included}`.trim()
  }

  /** What Also Include adds for this value: formulas worked out, chains expanded (include-expand.ts) */
  getIncluded(value) {
    return expandInclude(this, value).text
  }

  toToken(value?: number | string): Token {
    const raw = value ? `#${this.tag}(${value})` : `#${this.tag}`
    return {
      id: this.tag,
      type: 'tracker',
      raw,
      prefix: '#',
      value: parseNumber(value),
    }
  }

  // Make the tag look good if no label is provided
  displayTag() {
    return this.tag
      .replace(/_/g, ' ')
      .split(' ')
      .map((word) => {
        return word.charAt(0).toUpperCase() + word.slice(1)
      })
      .join(' ')
  }

  toTag(str) {
    // TODO : make this replace special characters too
    return toTag(str)
  }

  displayValue(value, unit = true) {
    let v = parseNumber(value) || 0
    //return value;
    return uomFormat(Math.round(v * 100) / 100, this.uom, unit)
  }

  calculateScore(value: number, date: Date) {
    return ScoreTracker(value, this, date)
  }

  displayValues(values: Array<number>, displayUnitText: boolean = true) {
    const total = this.math === 'sum' ? math.sum(values) : math.average(values)
    return this.displayValue(total, displayUnitText)
  }

  get asObject() {
    return JSON.parse(JSON.stringify(this))
  }
}
