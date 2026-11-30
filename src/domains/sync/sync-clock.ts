/**
 * Hybrid logical clock (docs/specs/SYNC.md §6).
 *
 * A clock value is a string that sorts in time order: 9 base-36 digits of wall time (ms),
 * 4 of a counter, then the device id. It never goes backwards on one device, and after
 * seeing another device's change, the next local change is always later than it, even when
 * the two devices' clocks disagree.
 */
export type ClockValue = string

const WALL = 9
const COUNTER = 4
const MAX_COUNTER = 36 ** COUNTER - 1

/**
 * A change whose clock is more than this ahead of this device's time comes from a device whose
 * date is wrong. It still wins or loses by its own clock, but this device's clock doesn't follow
 * it (round 19): otherwise one wrong date would push every device's clocks forward for good.
 * An edit of that same item still gets a later clock (clockAfter).
 */
export const MAX_AHEAD_MS = 60 * 60 * 1000

export const parseClock = (c: ClockValue): { wall: number; counter: number; device: string } => ({
  wall: parseInt(c.slice(0, WALL), 36),
  counter: parseInt(c.slice(WALL + 1, WALL + 1 + COUNTER), 36),
  device: c.slice(WALL + COUNTER + 2),
})

export const formatClock = (wall: number, counter: number, device: string): ClockValue =>
  `${wall.toString(36).padStart(WALL, '0')}-${counter.toString(36).padStart(COUNTER, '0')}-${device}`

export const compareClocks = (a?: ClockValue | null, b?: ClockValue | null): number => {
  if (a === b) return 0
  if (!a) return -1
  if (!b) return 1
  return a < b ? -1 : 1
}

export class HybridClock {
  wall = 0
  counter = 0
  constructor(public device: string, last?: ClockValue | null) {
    if (last) this.observe(last, 0)
  }

  /** The clock for a new local change */
  tick(now: number = Date.now()): ClockValue {
    if (now > this.wall) {
      this.wall = now
      this.counter = 0
    } else {
      this.counter++
      if (this.counter > MAX_COUNTER) {
        this.wall++
        this.counter = 0
      }
    }
    return formatClock(this.wall, this.counter, this.device)
  }

  /** Take another device's change into account, so later local changes sort after it */
  observe(remote: ClockValue, now: number = Date.now()) {
    const r = parseClock(remote)
    if (!Number.isFinite(r.wall)) return
    // (now = 0: restoring this device's own saved clock, always taken as it is)
    if (now > 0 && r.wall > now + MAX_AHEAD_MS) return
    const wall = Math.max(this.wall, r.wall, now)
    if (wall === this.wall && wall === r.wall) this.counter = Math.max(this.counter, r.counter)
    else if (wall === r.wall) this.counter = r.counter
    else if (wall !== this.wall) this.counter = 0
    this.wall = wall
  }

  /** A clock just after `prev` (another device's, far ahead), without moving this clock */
  clockAfter(prev: ClockValue): ClockValue {
    const p = parseClock(prev)
    return p.counter >= MAX_COUNTER ? formatClock(p.wall + 1, 0, this.device) : formatClock(p.wall, p.counter + 1, this.device)
  }

  /** The latest value handed out or seen (persisted, so a restart never goes back) */
  current(): ClockValue {
    return formatClock(this.wall, this.counter, this.device)
  }
}
