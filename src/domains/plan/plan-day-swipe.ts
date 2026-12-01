/**
 * Swipe between days in Plan (ready build), as between tabs on Track: the day follows the
 * finger, and letting go past a quarter of the width (or with a quick flick) moves one day.
 * Finger to the left = the next day, to the right = the day before.
 *
 * - Touch and pen only; a mouse keeps the arrows and dates.
 * - `touch-action: pan-y` leaves vertical scrolling to the browser: when it scrolls, it
 *   cancels the pointer and nothing moves. Only a mostly sideways move is taken.
 * - A swipe never also taps the card under the finger (the click after it is swallowed).
 * - The slide is a CSS transition, ended by transitionend (a 400 ms backstop only while it
 *   runs; at once with reduced motion). Nothing runs when the finger is not on the screen.
 */

/** Pixels before a move counts as a swipe, and how much more sideways than vertical it must be */
export const SWIPE_SLOP = 12
export const SWIPE_SIDEWAYS = 1.2

/** -1 (the day before), 1 (the next day) or 0 (snap back) for a finished drag */
export const swipeStep = (dx: number, ms: number, width: number): -1 | 0 | 1 => {
  if (!width || Math.abs(dx) < 30) return 0
  const fast = Math.abs(dx) / Math.max(ms, 1) > 0.45 // a flick
  if (Math.abs(dx) < width * 0.25 && !fast) return 0
  return dx < 0 ? 1 : -1
}

/** Whether a move so far is a sideways swipe (true), a scroll (false) or not yet known (undefined) */
export const swipeIntent = (dx: number, dy: number): boolean | undefined => {
  if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return undefined
  return Math.abs(dx) > Math.abs(dy) * SWIPE_SIDEWAYS
}

type Options = {
  onstep: (step: -1 | 1) => void | Promise<void>
  enabled?: boolean
  /** Where a swipe may start (closest ancestor matching it), when larger than the moving
   * content: on a short day the empty screen below it takes the swipe too */
  surface?: string
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Svelte action for the day's content */
export const daySwipe = (node: HTMLElement, options: Options) => {
  let opts = options
  let id: number | undefined
  let x0 = 0
  let y0 = 0
  let t0 = 0
  let dx = 0
  let sideways: boolean | undefined
  let busy = false // sliding to the other day
  let swallowClick = false

  const area: HTMLElement = (options.surface && (node.closest(options.surface) as HTMLElement)) || node
  // On both: touch-action stops at a scroll container between them
  const touchActionBefore = area.style.touchAction
  area.style.touchAction = 'pan-y'
  node.style.touchAction = 'pan-y'

  const offset = () => Number(/translate3d\((-?[\d.]+)px/.exec(node.style.transform)?.[1] || 0)
  const place = (x: number, animate: boolean): Promise<void> =>
    new Promise((resolve) => {
      let safety: ReturnType<typeof setTimeout> | undefined
      const done = () => {
        clearTimeout(safety)
        node.removeEventListener('transitionend', done)
        node.removeEventListener('transitioncancel', done)
        resolve()
      }
      if (!animate || reducedMotion() || Math.abs(offset() - x) < 1) {
        node.style.transition = 'none'
        node.style.transform = x ? `translate3d(${x}px,0,0)` : ''
        return resolve()
      }
      node.addEventListener('transitionend', done)
      node.addEventListener('transitioncancel', done)
      node.style.transition = 'transform 160ms ease-out'
      node.style.transform = `translate3d(${x}px,0,0)`
      // Only during a swipe the finger just made: ends the slide if no transitionend comes
      safety = setTimeout(done, 400)
    })

  const reset = () => {
    id = undefined
    sideways = undefined
    dx = 0
  }

  const down = (e: PointerEvent) => {
    swallowClick = false // only the click that ends a swipe, never a later tap or click
    if (busy || opts.enabled === false || e.pointerType === 'mouse' || id !== undefined || !e.isPrimary) return
    id = e.pointerId
    x0 = e.clientX
    y0 = e.clientY
    t0 = e.timeStamp
  }
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    const mx = e.clientX - x0
    const my = e.clientY - y0
    if (sideways === undefined) {
      sideways = swipeIntent(mx, my)
      if (sideways === false) return reset() // a scroll
      if (sideways === undefined) return
      area.setPointerCapture?.(e.pointerId)
    }
    dx = mx
    node.style.transition = 'none'
    node.style.transform = `translate3d(${dx}px,0,0)`
  }
  const up = async (e: PointerEvent) => {
    if (e.pointerId !== id) return
    const wasSideways = sideways === true
    const moved = dx
    const ms = e.timeStamp - t0
    reset()
    if (!wasSideways) return
    swallowClick = true
    const width = node.clientWidth || window.innerWidth
    const step = e.type === 'pointerup' ? swipeStep(moved, ms, width) : 0
    if (!step) {
      await place(0, true)
      node.style.transition = ''
      node.style.transform = ''
      return
    }
    busy = true
    try {
      await place(step === 1 ? -width : width, true)
      await opts.onstep(step)
      await place(step === 1 ? width : -width, false) // the new day comes in from the other side
      node.getBoundingClientRect() // start the slide from there
      await place(0, true)
    } finally {
      node.style.transition = ''
      node.style.transform = ''
      busy = false
    }
  }
  // The click a browser may still send after a swipe ended over a card
  const click = (e: MouseEvent) => {
    if (!swallowClick) return
    swallowClick = false
    e.stopPropagation()
    e.preventDefault()
  }

  area.addEventListener('pointerdown', down)
  area.addEventListener('pointermove', move)
  area.addEventListener('pointerup', up)
  area.addEventListener('pointercancel', up)
  area.addEventListener('click', click, true)
  return {
    update(next: Options) {
      opts = next
    },
    destroy() {
      area.removeEventListener('pointerdown', down)
      area.removeEventListener('pointermove', move)
      area.removeEventListener('pointerup', up)
      area.removeEventListener('pointercancel', up)
      area.removeEventListener('click', click, true)
      area.style.touchAction = touchActionBefore
    },
  }
}
