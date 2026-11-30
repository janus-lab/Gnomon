#!/usr/bin/env node
/**
 * Builds the built-in templates in public/templates/ (round 14).
 *
 *   node scripts/build-templates.mjs          write the files
 *   node scripts/build-templates.mjs --check  fail if a file differs from what this script makes
 *
 * Every template is written here in a readable form, then turned into Nomie's template
 * format (trackables, boards, dashboards, goals, routines). Trackers that appear in more than
 * one template are defined once (SHARED), with the same id, so templates combine: installing
 * a second template that has #water uses the #water already on the phone.
 *
 * Ids are stable (derived from the tag or the template), so installing a template twice
 * adds nothing the second time. To change a template: edit it below, run this script, and
 * run `node scripts/template-check.mjs dist` after a build.
 *
 * Numbers are typical values, meant as a start: caffeine per drink (EFSA/USDA averages),
 * standard drinks (10 g alcohol), protein per portion. Each lives in the button's
 * "Also include" field, so it can be changed in the app.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public/templates')
const VERSION = '6.8.0'
const CREATED = '2026-11-30T00:00:00.000Z'

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 32)
const trackerId = (tag) => hash(`nomie-template-tracker:${tag}`)

// --- tracker builders -----------------------------------------------------------------
const base = (tag, label, emoji, color, extra = {}) => ({
  id: trackerId(tag),
  tag,
  label,
  emoji,
  color,
  math: 'sum',
  ignore_zeros: false,
  uom: 'num',
  one_tap: false,
  include: '',
  hidden: false,
  ...extra,
})
/** A one-tap button; `include` is what it adds to the note (e.g. "#caffeine(63)") */
const button = (tag, label, emoji, color, include = '', extra = {}) => base(tag, label, emoji, color, { type: 'tick', one_tap: true, include, ...extra })
const tick = (tag, label, emoji, color, extra = {}) => base(tag, label, emoji, color, { type: 'tick', ...extra })
const value = (tag, label, emoji, color, uom, extra = {}) => base(tag, label, emoji, color, { type: 'value', uom, ...extra })
const range = (tag, label, emoji, color, min, max, minLabel, maxLabel, extra = {}) =>
  base(tag, label, emoji, color, { type: 'range', math: 'mean', ignore_zeros: true, min, max, minLabel, maxLabel, step: 1, default: Math.round((min + max) / 2), ...extra })
const timer = (tag, label, emoji, color, extra = {}) => base(tag, label, emoji, color, { type: 'timer', uom: 'timer', ...extra })
const combo = (tag, label, emoji, color, note, extra = {}) => base(tag, label, emoji, color, { type: 'note', note, ...extra })
const picker = (tag, label, emoji, color, picks, extra = {}) => base(tag, label, emoji, color, { type: 'picker', picks, ...extra })
const exercise = (tag, label, emoji, color, measures, sets, defaults) =>
  base(tag, label, emoji, color, { type: 'exercise', exercise: { measures, sets, weightUnit: 'kg', distanceUnit: 'km', defaults } })
const weights = (tag, label, sets, reps, weight, emoji = '🏋️', color = '#5B6CFF') => exercise(tag, label, emoji, color, ['reps', 'weight'], true, { sets, reps, weight })
const bodyweight = (tag, label, sets, reps, emoji, color) => exercise(tag, label, emoji, color, ['reps'], true, { sets, reps })
const hold = (tag, label, sets, seconds, emoji, color) => exercise(tag, label, emoji, color, ['duration'], true, { sets, duration: seconds })
const distance = (tag, label, km, minutes, emoji, color) => exercise(tag, label, emoji, color, ['distance', 'duration'], false, { distance: km, duration: minutes * 60 })
const context = (tag, label, emoji, color) => ({ tag, label, emoji, color })

// --- shared trackers: one definition everywhere ---------------------------------------
const SHARED = {
  water: value('water', 'Water', '💧', '#2196F3', 'milliliter', { default: 250 }),
  mood: range('mood', 'Mood', '😊', '#FFB300', 1, 5, 'Low', 'Great', { default: 3 }),
  energy: range('energy', 'Energy', '🔋', '#64DD17', 1, 5, 'Low', 'High', { default: 3 }),
  headache: range('headache', 'Headache', '🤯', '#FF6900', 1, 10, 'Slight', 'Awful', { default: 4, score: '-1' }),
  sleep_quality: range('sleep_quality', 'Sleep quality', '🛌', '#7E57C2', 0, 100, 'Awful', 'Perfect', { uom: 'percent', default: 80, step: 5 }),
  focus: range('focus', 'Focus', '🔍', '#26A69A', 1, 5, 'Scattered', 'Locked in', { default: 3 }),
}

// --- widgets ----------------------------------------------------------------------------
const token = (tag) => ({ id: tag, type: 'tracker', value: null, raw: `#${tag}`, prefix: '#' })
const w = (type, tag, timeRange, size = 'sm', extra = {}) => ({ type, ...(tag ? { token: token(tag), tokens: [] } : { tokens: [] }), timeRange, size, includeAvg: false, timeFormat: 'HH:mm', ...extra })
const W = {
  value: (tag, range = 'today', extra) => w('value', tag, range, 'sm', extra),
  bars: (tag, range = 'last-30', extra) => w('barchart', tag, range, 'md', extra),
  line: (tag, range = 'last-30', extra) => w('linechart', tag, range, 'md', extra),
  minmax: (tag, range = 'last-30') => w('min-max', tag, range, 'sm'),
  last: (tag) => w('last-used', tag, undefined, 'sm'),
  workouts: (range = 'last-30', routineId) => w('workouts', undefined, range, 'md', routineId ? { data: { routineId } } : {}),
  text: (description) => ({ type: 'text', tokens: [], size: 'md', description }),
}

// --- the templates ------------------------------------------------------------------------
const C = { red: '#E53935', orange: '#FB8C00', amber: '#FFB300', green: '#43A047', teal: '#00897B', blue: '#1E88E5', indigo: '#3949AB', purple: '#8E24AA', pink: '#D81B60', brown: '#6D4C41', grey: '#546E7A' }

const TEMPLATES = [
  {
    file: 'push-pull-legs',
    name: 'Push · Pull · Legs',
    description:
      'A 3-day strength split. Start a day from the Workout page: its timer runs while you log each exercise, and Nomie fills in your previous sets next time. The weights are a first guess, so change them once and Nomie remembers yours. Goal: at least 30 minutes of each day every week.',
    trackers: [
      timer('push_day', 'Push day', '🔺', C.red),
      timer('pull_day', 'Pull day', '🔻', C.blue),
      timer('leg_day', 'Leg day', '🦵', C.green),
      weights('bench_press', 'Bench press', 3, 8, 40, '🏋️', C.red),
      weights('overhead_press', 'Overhead press', 3, 8, 25, '🙌', C.red),
      weights('incline_db_press', 'Incline dumbbell press', 3, 10, 14, '📐', C.red),
      bodyweight('dips', 'Dips', 3, 8, '⤵️', C.red),
      weights('barbell_row', 'Barbell row', 3, 8, 40, '🚣', C.blue),
      weights('lat_pulldown', 'Lat pulldown', 3, 10, 35, '⬇️', C.blue),
      bodyweight('pull_ups', 'Pull-ups', 3, 5, '🧗', C.blue),
      weights('biceps_curl', 'Biceps curl', 3, 10, 10, '💪', C.blue),
      weights('squat', 'Squat', 3, 5, 50, '🏋️', C.green),
      weights('romanian_deadlift', 'Romanian deadlift', 3, 8, 50, '🪝', C.green),
      weights('calf_raise', 'Calf raise', 3, 15, 20, '🦶', C.green),
      hold('plank', 'Plank', 3, 45, '🪵', C.amber),
    ],
    routines: [
      ['ppl-push', 'push_day', ['bench_press', 'overhead_press', 'incline_db_press', 'dips', 'plank']],
      ['ppl-pull', 'pull_day', ['barbell_row', 'lat_pulldown', 'pull_ups', 'biceps_curl']],
      ['ppl-legs', 'leg_day', ['squat', 'romanian_deadlift', 'calf_raise', 'plank']],
    ],
    board: ['push_day', 'pull_day', 'leg_day'],
    goals: [
      ['push_day', 'week', 'gte', 1800],
      ['pull_day', 'week', 'gte', 1800],
      ['leg_day', 'week', 'gte', 1800],
    ],
    dashboard: [
      W.workouts('last-30'),
      W.value('push_day', 'this-week'),
      W.value('pull_day', 'this-week'),
      W.value('leg_day', 'this-week'),
      W.line('bench_press', 'last-90', { data: { exerciseMetric: 'topWeight' } }),
      W.line('squat', 'last-90', { data: { exerciseMetric: 'topWeight' } }),
      W.line('barbell_row', 'last-90', { data: { exerciseMetric: 'topWeight' } }),
    ],
  },
  {
    file: 'desk-reset',
    name: 'Desk reset',
    description:
      'Ten minutes that undo sitting: squats, push-ups, bridges, a wall sit and three stretches. Start it on the Workout page, between meetings. Rate your neck and back stiffness now and then, and watch the trend fall as the resets add up. Goal: 50 minutes a week (five resets).',
    trackers: [
      timer('desk_reset', 'Desk reset', '🪑', C.teal),
      bodyweight('bodyweight_squats', 'Bodyweight squats', 2, 15, '🧎', C.teal),
      bodyweight('push_ups', 'Push-ups', 2, 10, '🤸', C.teal),
      bodyweight('glute_bridge', 'Glute bridge', 2, 15, '🌉', C.teal),
      hold('wall_sit', 'Wall sit', 2, 45, '🧱', C.teal),
      hold('doorway_stretch', 'Doorway chest stretch', 2, 30, '🚪', C.teal),
      hold('cat_cow', 'Cat-cow', 1, 60, '🐈', C.teal),
      range('stiffness', 'Stiffness', '🦴', C.grey, 0, 5, 'Loose', 'Locked', { default: 2, score: '-1', ignore_zeros: false }),
    ],
    routines: [['desk-reset', 'desk_reset', ['bodyweight_squats', 'push_ups', 'glute_bridge', 'wall_sit', 'doorway_stretch', 'cat_cow']]],
    board: ['desk_reset', 'stiffness'],
    goals: [['desk_reset', 'week', 'gte', 3000]],
    dashboard: [W.value('desk_reset', 'this-week'), W.workouts('last-30', 'desk-reset'), W.line('stiffness', 'last-30'), W.minmax('stiffness', 'last-30')],
  },
  {
    file: 'run-log',
    name: 'Run log',
    description:
      'Runs and rides with distance and time (Nomie shows your pace), strides as timed sets, and how hard it felt. Each morning, log your resting heart rate before getting up: a falling 90-day line is your fitness improving. Goal: 20 km of running a week.',
    trackers: [
      distance('run', 'Run', 5, 30, '🏃', C.orange),
      distance('ride', 'Ride', 20, 60, '🚴', C.blue),
      hold('strides', 'Strides', 6, 20, '⚡', C.amber),
      range('effort', 'Effort', '🥵', C.red, 1, 10, 'Chatting', 'All out', { default: 5 }),
      range('legs', 'Legs', '🦵', C.green, 1, 5, 'Heavy', 'Fresh', { default: 3 }),
      combo('after_run', 'After run', '🏁', C.orange, '#effort #legs'),
      value('resting_hr', 'Resting HR', '❤️', C.red, 'bpm', { math: 'mean', ignore_zeros: true, default: 60 }),
    ],
    board: ['run', 'ride', 'strides', 'after_run', 'resting_hr'],
    goals: [['run', 'week', 'gte', 20]],
    dashboard: [
      W.value('run', 'this-week'),
      W.value('resting_hr', 'last-7'),
      W.bars('run', 'last-90'),
      W.line('resting_hr', 'last-90'),
      W.line('run', 'last-90', { data: { exerciseMetric: 'pace' } }),
      W.minmax('effort', 'last-30'),
    ],
  },
  {
    file: 'protein-water',
    name: 'Protein & water',
    description:
      'One tap per food, and its protein is added to your daily total by itself (each button adds it through its "Also include" field, so change the grams there to match your portions). Anything else: tap Protein and type the grams. Water works the same way: a glass or a bottle in one tap, or tap Water for any amount. Goals: 120 g of protein a day (about 1.6 g per kg of body weight, so set it to yours) and 2 litres of water.',
    trackers: [
      value('protein', 'Protein', '🥩', C.brown, 'gram', { default: 20 }),
      button('eggs', 'Eggs ×2', '🥚', C.amber, '#protein(12)'),
      button('greek_yogurt', 'Greek yogurt 200 g', '🥛', C.blue, '#protein(20)'),
      button('chicken_breast', 'Chicken breast 150 g', '🍗', C.orange, '#protein(46)'),
      button('tuna', 'Tuna (can)', '🐟', C.teal, '#protein(25)'),
      button('lentils', 'Lentils (bowl)', '🥣', C.brown, '#protein(18)'),
      button('feta', 'Feta 50 g', '🧀', C.amber, '#protein(7)'),
      button('protein_shake', 'Protein shake', '🥤', C.purple, '#protein(25)'),
      SHARED.water,
      button('water_glass', 'Glass 250 ml', '🚰', '#2196F3', '#water(250)'),
      button('water_bottle', 'Bottle 500 ml', '🍶', '#2196F3', '#water(500)'),
    ],
    board: ['eggs', 'greek_yogurt', 'chicken_breast', 'tuna', 'lentils', 'feta', 'protein_shake', 'protein', 'water_glass', 'water_bottle', 'water'],
    goals: [
      ['protein', 'day', 'gte', 120],
      ['water', 'day', 'gte', 2000],
    ],
    dashboard: [W.value('protein', 'today'), W.value('water', 'today'), W.bars('protein', 'last-30'), W.bars('water', 'last-30')],
  },
  {
    file: 'sleep-caffeine',
    name: 'Sleep & caffeine lab',
    description:
      'What your coffee does to your nights. Every drink button adds its caffeine in mg (typical amounts, change them in each button\'s "Also include"). "Last caffeine" on the dashboard shows how long ago your last cup was. Caffeine has a half-life of about 5 hours, so try a cut-off and compare. In the morning, Morning check-in records hours slept, quality and energy in one go. Goal: at most 400 mg of caffeine a day (the EFSA safe amount).',
    trackers: [
      value('caffeine', 'Caffeine', '⚡', C.brown, 'mg', { default: 60 }),
      button('espresso', 'Espresso', '☕', C.brown, '#caffeine(63)'),
      button('double_espresso', 'Double / Freddo espresso', '🧊', C.brown, '#caffeine(126)'),
      button('filter_coffee', 'Filter coffee', '☕', C.orange, '#caffeine(95)'),
      button('greek_coffee', 'Greek coffee', '🫖', C.amber, '#caffeine(60)'),
      button('black_tea', 'Black tea', '🍵', C.red, '#caffeine(47)'),
      button('green_tea', 'Green tea', '🍵', C.green, '#caffeine(28)'),
      button('cola', 'Cola 330 ml', '🥤', C.red, '#caffeine(34)'),
      button('energy_drink', 'Energy drink 250 ml', '🔋', C.blue, '#caffeine(80)'),
      value('sleep', 'Sleep', '😴', C.indigo, 'hour', { math: 'mean', ignore_zeros: true, default: 7.5 }),
      SHARED.sleep_quality,
      SHARED.energy,
      combo('morning_check_in', 'Morning check-in', '🌅', C.indigo, '#sleep #sleep_quality #energy'),
      tick('woke_up', 'Woke up at night', '🌙', C.purple, { one_tap: true, score: '-1' }),
      tick('screens_in_bed', 'Screens in bed', '📱', C.grey, { one_tap: true, score: '-1' }),
    ],
    board: ['espresso', 'double_espresso', 'filter_coffee', 'greek_coffee', 'black_tea', 'green_tea', 'cola', 'energy_drink', 'caffeine', 'morning_check_in', 'woke_up', 'screens_in_bed'],
    goals: [['caffeine', 'day', 'lte', 400]],
    dashboard: [
      W.value('caffeine', 'today'),
      W.last('caffeine'),
      W.bars('caffeine', 'last-30'),
      W.line('sleep_quality', 'last-30'),
      W.minmax('sleep', 'last-30'),
      W.line('sleep', 'last-30'),
    ],
  },
  {
    file: 'headache-detective',
    name: 'Headache detective',
    description:
      'When a headache starts, rate it and pick what might have caused it. The triggers are contexts, so searching for one (+short_sleep) shows every headache it came with. Painkiller counts doses: taking painkillers on 10 or more days a month is where medication-overuse headache can begin, so the goal stays under that. Talk to a doctor about frequent headaches.',
    trackers: [
      SHARED.headache,
      picker('possible_trigger', 'Possible trigger', '🔎', C.orange, ['Body:', '+short_sleep', '+skipped_meal', '+dehydrated', '+alcohol', 'Around me:', '+screens', '+bright_light', '+weather', 'Mind:', '+stress']),
      button('painkiller', 'Painkiller', '💊', C.pink),
      SHARED.water,
    ],
    contexts: [
      context('short_sleep', 'Short sleep', '😴', C.indigo),
      context('skipped_meal', 'Skipped meal', '🍽️', C.orange),
      context('dehydrated', 'Dehydrated', '🏜️', C.amber),
      context('alcohol', 'Alcohol', '🍷', C.purple),
      context('screens', 'Long screen time', '🖥️', C.grey),
      context('bright_light', 'Bright light', '🔆', C.amber),
      context('weather', 'Weather change', '🌦️', C.blue),
      context('stress', 'Stress', '😣', C.red),
    ],
    board: ['headache', 'possible_trigger', 'painkiller', 'water'],
    goals: [['painkiller', 'month', 'lte', 9]],
    dashboard: [W.value('painkiller', 'this-month'), W.last('painkiller'), W.line('headache', 'last-90'), W.minmax('headache', 'last-30'), W.bars('water', 'last-30')],
  },
  {
    file: 'deep-work',
    name: 'Deep work',
    description:
      'Start Deep work when you sit down to focus and stop it when you are done; Shallow work is for email and admin. When something pulls you away, pick what it was. A week of them shows your real enemies. Rate your focus at the end of a block. Goal: 2 hours of deep work a day.',
    trackers: [
      timer('deep_work', 'Deep work', '🎯', C.indigo),
      timer('shallow_work', 'Shallow work', '📥', C.grey),
      SHARED.focus,
      picker('pulled_away', 'Pulled away by', '🧲', C.red, ['+phone', '+messages', '+people', '+noise', '+hunger', '+tired']),
      button('phone_away', 'Phone in another room', '📵', C.green, '', { score: '1' }),
    ],
    contexts: [
      context('phone', 'Phone', '📱', C.grey),
      context('messages', 'Messages', '💬', C.blue),
      context('people', 'People', '🗣️', C.orange),
      context('noise', 'Noise', '🔊', C.amber),
      context('hunger', 'Hunger', '🍞', C.brown),
      context('tired', 'Tired', '🥱', C.purple),
    ],
    board: ['deep_work', 'shallow_work', 'focus', 'pulled_away', 'phone_away'],
    goals: [['deep_work', 'day', 'gte', 7200]],
    dashboard: [W.value('deep_work', 'today'), W.value('deep_work', 'this-week'), W.bars('deep_work', 'last-30'), W.line('focus', 'last-30'), W.value('pulled_away', 'this-week')],
  },
  {
    file: 'mindful-drinking',
    name: 'Mindful drinking',
    description:
      'Counts standard drinks (10 g of alcohol each), not "drinks": a pint of beer is 2, a glass of wine 1.4, an ouzo 1.6. Each button adds its amount by itself; change it in the button\'s "Also include" for your usual glass. Tap Alcohol-free day on the days without. Goals: at most 10 standard drinks a week (the Australian guideline) and at least 3 alcohol-free days.',
    trackers: [
      value('drinks', 'Standard drinks', '🧮', C.purple, 'num', { default: 1 }),
      button('beer', 'Beer 330 ml', '🍺', C.amber, '#drinks(1.3)'),
      button('pint', 'Pint 500 ml', '🍻', C.amber, '#drinks(2)'),
      button('wine', 'Glass of wine', '🍷', C.purple, '#drinks(1.4)'),
      button('shot', 'Shot 40 ml', '🥃', C.brown, '#drinks(1.3)'),
      button('ouzo', 'Ouzo / tsipouro 50 ml', '🫗', C.blue, '#drinks(1.6)'),
      button('cocktail', 'Cocktail', '🍸', C.pink, '#drinks(2)'),
      button('alcohol_free_day', 'Alcohol-free day', '🌿', C.green, '', { score: '1' }),
      range('hangover', 'Hangover', '🤢', C.grey, 0, 5, 'None', 'Awful', { default: 1, score: '-1', ignore_zeros: false }),
    ],
    board: ['beer', 'pint', 'wine', 'shot', 'ouzo', 'cocktail', 'drinks', 'alcohol_free_day', 'hangover'],
    goals: [
      ['drinks', 'week', 'lte', 10],
      ['alcohol_free_day', 'week', 'gte', 3],
    ],
    dashboard: [W.value('drinks', 'this-week'), W.value('alcohol_free_day', 'this-week'), W.bars('drinks', 'last-90'), W.line('hangover', 'last-90')],
  },
  {
    file: 'spending-leaks',
    name: 'Spending leaks',
    description:
      'The small spends that add up. Tap a category and type the amount: it is also added to Spent, your running total, with no extra tap. After an impulse buy, tap "Worth it?", and at the end of the month search +regret. Goals: at most €100 a week in total, €30 on takeaway a week and €40 on impulse buys a month.',
    trackers: [
      value('spent', 'Spent', '💶', C.green, 'euro', { default: 0 }),
      value('coffee_out', 'Coffee out', '☕', C.brown, 'euro', { default: 3, include: '#spent({value})' }),
      value('takeaway', 'Takeaway', '🥡', C.orange, 'euro', { default: 12, include: '#spent({value})' }),
      value('eating_out', 'Eating out', '🍽️', C.red, 'euro', { default: 25, include: '#spent({value})' }),
      value('taxi', 'Taxi', '🚕', C.amber, 'euro', { default: 10, include: '#spent({value})' }),
      value('impulse_buy', 'Impulse buy', '🛍️', C.pink, 'euro', { default: 20, include: '#spent({value})' }),
      value('treats', 'Treats', '🍫', C.purple, 'euro', { default: 4, include: '#spent({value})' }),
      value('other_spend', 'Other', '🧾', C.grey, 'euro', { default: 10, include: '#spent({value})' }),
      picker('worth_it', 'Worth it?', '⚖️', C.teal, ['+worth_it', '+meh', '+regret']),
    ],
    contexts: [context('worth_it', 'Worth it', '👍', C.green), context('meh', 'Meh', '😐', C.grey), context('regret', 'Regret', '😬', C.red)],
    board: ['coffee_out', 'takeaway', 'eating_out', 'taxi', 'impulse_buy', 'treats', 'other_spend', 'worth_it'],
    goals: [
      ['spent', 'week', 'lte', 100],
      ['takeaway', 'week', 'lte', 30],
      ['impulse_buy', 'month', 'lte', 40],
    ],
    dashboard: [W.value('spent', 'this-week'), W.value('spent', 'this-month'), W.bars('spent', 'last-30'), W.value('takeaway', 'this-week'), W.value('coffee_out', 'this-week'), W.value('impulse_buy', 'this-month')],
  },
  {
    file: 'when-did-i-last',
    name: 'When did I last…?',
    description:
      'For the things you do every few days or weeks and never remember when. Tap one when you do it; the dashboard shows how long ago each was. Goals: water the plants twice a week, change the sheets twice a month, and call family once a week.',
    trackers: [
      button('changed_sheets', 'Changed the sheets', '🛏️', C.blue),
      button('watered_plants', 'Watered the plants', '🪴', C.green),
      button('cleaned_fridge', 'Cleaned the fridge', '🧊', C.teal),
      button('descaled', 'Descaled the coffee machine', '☕', C.brown),
      button('new_toothbrush', 'New toothbrush', '🪥', C.pink),
      button('haircut', 'Haircut', '💈', C.red),
      button('called_family', 'Called family', '📞', C.orange),
      button('phone_backup', 'Backed up the phone', '💾', C.indigo),
      button('filled_up', 'Filled up the car', '⛽', C.amber),
    ],
    board: ['changed_sheets', 'watered_plants', 'cleaned_fridge', 'descaled', 'new_toothbrush', 'haircut', 'called_family', 'phone_backup', 'filled_up'],
    goals: [
      ['watered_plants', 'week', 'gte', 2],
      ['changed_sheets', 'month', 'gte', 2],
      ['called_family', 'week', 'gte', 1],
    ],
    dashboard: ['changed_sheets', 'watered_plants', 'cleaned_fridge', 'descaled', 'new_toothbrush', 'haircut', 'called_family', 'phone_backup', 'filled_up'].map((t) => W.last(t)),
  },
]

// --- build ------------------------------------------------------------------------------------
const build = (t) => {
  const tags = new Set()
  const trackables = t.trackers.map((tr) => {
    if (tags.has(tr.tag)) throw new Error(`${t.file}: #${tr.tag} twice`)
    tags.add(tr.tag)
    return { type: 'tracker', id: `#${tr.tag}`, tracker: tr }
  })
  ;(t.contexts || []).forEach((c) => trackables.push({ type: 'context', id: `+${c.tag}`, ctx: c }))
  const known = (tag, where) => {
    if (!tags.has(tag)) throw new Error(`${t.file}: ${where} uses #${tag}, which is not in the template`)
  }
  // Every #tag a button includes, a combo lists, or a widget/goal uses must be in the template
  t.trackers.forEach((tr) => [...`${tr.include || ''} ${tr.note || ''}`.matchAll(/#([a-z0-9_]+)/g)].forEach((m) => known(m[1], `#${tr.tag}`)))
  t.board.forEach((tag) => known(tag, 'the tab'))
  const prefix = `tpl-${t.file}`
  const routines = (t.routines || []).map(([id, timerTag, exercises]) => {
    known(timerTag, `routine ${id}`)
    exercises.forEach((e) => known(e, `routine ${id}`))
    return { id: `tpl-${id}`, timer: { trackerId: trackerId(timerTag), tag: timerTag }, exercises: exercises.map((e) => ({ trackerId: trackerId(e), tag: e })) }
  })
  const goals = t.goals.map(([tag, duration, comparison, target], i) => {
    known(tag, 'a goal')
    return { id: `${prefix}-goal-${i + 1}`, tag: `#${tag}`, duration, comparison, target }
  })
  const widgets = t.dashboard.map((wd, i) => {
    if (wd.token) known(wd.token.id, 'a widget')
    const widget = { id: `${prefix}-widget-${i + 1}`, ...wd }
    if (widget.data?.routineId) widget.data = { ...widget.data, routineId: `tpl-${widget.data.routineId}` }
    return widget
  })
  return {
    type: 'template',
    id: `nomie-builtin-${t.file}`,
    name: t.name,
    description: t.description,
    author: 'Nomie (built-in)',
    version: VERSION,
    trackables,
    goals,
    pivots: [],
    boards: [{ id: `${prefix}-tab`, label: t.name.replace(/[·…?]/g, '').replace(/\s+/g, ' ').trim(), elements: t.board.map((tag) => `#${tag}`) }],
    dashboards: [{ id: `${prefix}-dashboard`, label: t.name, widgets, created: CREATED }],
    locations: [],
    plugins: [],
    routines,
  }
}

// Shared trackers must be identical wherever they appear
const seen = {}
TEMPLATES.forEach((t) =>
  t.trackers.forEach((tr) => {
    const s = JSON.stringify(tr)
    if (seen[tr.tag] && seen[tr.tag] !== s) throw new Error(`#${tr.tag} is defined differently in two templates; use SHARED`)
    seen[tr.tag] = s
  })
)

const check = process.argv.includes('--check')
let differs = 0
for (const t of TEMPLATES) {
  const path = join(OUT, `${t.file}-template.json`)
  const json = `${JSON.stringify(build(t), null, 2)}\n`
  if (check) {
    let now = ''
    try {
      now = readFileSync(path, 'utf8')
    } catch {}
    if (now !== json) {
      console.log(`differs: ${path}`)
      differs++
    }
  } else {
    writeFileSync(path, json)
    console.log(`wrote ${path.replace(ROOT + '/', '')} (${t.trackers.length} trackers, ${(t.routines || []).length} routines, ${t.goals.length} goals)`)
  }
}
if (check && differs) process.exit(1)
if (check) console.log(`${TEMPLATES.length} templates match`)
