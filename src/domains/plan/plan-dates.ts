/**
 * Plan dates and times.
 *
 * Everything in the planner is local wall-clock time:
 * - a day is a local calendar date, kept as a "YYYY-MM-DD" key (never toISOString, which is UTC);
 * - a time of day is minutes after local midnight (0..1439);
 * - days are stepped with the Date(y, m, d + n) constructor, never by adding 24 h,
 *   so a daylight-saving change (23 h or 25 h day) cannot move a day or a time.
 * A 07:00 activity stays at 07:00 on DST days and after a time zone change.
 */

export type DateKey = string // YYYY-MM-DD, local

export const MINUTES_IN_DAY = 24 * 60

const pad = (n: number) => `${n}`.padStart(2, '0')

export const toDateKey = (date: Date): DateKey => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const isDateKey = (value: any): value is DateKey => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

/** Local noon of that date: far from midnight, so DST changes never move it to another day */
export const fromDateKey = (key: DateKey): Date => {
  const [y, m, d] = key.split('-').map((p) => parseInt(p, 10))
  return new Date(y, m - 1, d, 12, 0, 0, 0)
}

export const addDays = (key: DateKey, days: number): DateKey => {
  const d = fromDateKey(key)
  return toDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12))
}

/** 0 = Sunday ... 6 = Saturday, as Date.getDay */
export const weekdayOf = (key: DateKey): number => fromDateKey(key).getDay()

export const todayKey = (now: Date = new Date()): DateKey => toDateKey(now)

/** Minutes since local midnight, by the wall clock (correct on DST days) */
export const minutesOfDay = (date: Date): number => date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60

/** The seven dates of the week holding `key`, starting on Sunday or Monday */
export const weekOf = (key: DateKey, weekStarts: 'sunday' | 'monday' = 'sunday'): Array<DateKey> => {
  const first = weekStarts === 'monday' ? 1 : 0
  const back = (weekdayOf(key) - first + 7) % 7
  const start = addDays(key, -back)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

/**
 * The day strip's arrows: the next week's first day, or the previous week's last day.
 * So from Sunday (weeks starting Monday) → is Monday, the next day, never a week later;
 * from Monday ← is the Sunday before. From any other day the arrow still turns the week.
 */
export const stepWeek = (key: DateKey, direction: 1 | -1, weekStarts: 'sunday' | 'monday' = 'sunday'): DateKey => {
  const week = weekOf(key, weekStarts)
  return direction > 0 ? addDays(week[6], 1) : addDays(week[0], -1)
}

export const formatTime = (minutes: number, use24hour: boolean = true): string => {
  const m = ((Math.round(minutes) % MINUTES_IN_DAY) + MINUTES_IN_DAY) % MINUTES_IN_DAY
  const h = Math.floor(m / 60)
  const min = m % 60
  if (use24hour) return `${pad(h)}:${pad(min)}`
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${pad(min)} ${h < 12 ? 'am' : 'pm'}`
}

/** 45 min, 1 h, 1 h 30 min */
export const formatDuration = (minutes: number): string => {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  const rest = m % 60
  if (!h) return `${rest} min`
  if (!rest) return `${h} h`
  return `${h} h ${rest} min`
}

/** "07:30" -> 450; invalid -> undefined */
export const parseTime = (value: string): number | undefined => {
  const match = /^(\d{1,2}):(\d{2})/.exec(value || '')
  if (!match) return undefined
  const h = parseInt(match[1], 10)
  const m = parseInt(match[2], 10)
  if (h > 23 || m > 59) return undefined
  return h * 60 + m
}

/** For <input type="time">: always HH:MM */
export const toTimeInput = (minutes: number): string => formatTime(minutes, true)
