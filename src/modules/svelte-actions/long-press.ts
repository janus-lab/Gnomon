/**
 * Long press for buttons, without a gesture library.
 *
 * Dispatches a cancelable `press` CustomEvent on the node when one pointer stays down
 * for LONG_PRESS_MS without moving more than LONG_PRESS_MOVE_PX (the same values the
 * Hammer.js `press` recognizer used before).
 *
 * Why not svelte-hammer: its `press` action built a full Hammer manager per button with
 * horizontal pan and swipe recognizers, which set `touch-action: pan-y` on every button.
 * A horizontal swipe that started on a tracker button then never scrolled the Track tabs
 * (only swipes starting between buttons did), and every button added window-wide
 * pointer listeners that ran on every finger movement.
 *
 * This action does not touch `touch-action`: the browser keeps native scrolling in both
 * directions. When the browser starts scrolling it sends pointercancel, which cancels
 * the long press, so a swipe never turns into a long press.
 */
export const LONG_PRESS_MS = 251
export const LONG_PRESS_MOVE_PX = 9

type Options = { ms?: number; movePx?: number } | undefined

export default function longPress(node: HTMLElement, options?: Options) {
  let ms = options?.ms ?? LONG_PRESS_MS
  let movePx = options?.movePx ?? LONG_PRESS_MOVE_PX
  let timer: ReturnType<typeof setTimeout> | undefined
  let pointerId: number | undefined
  let startX = 0
  let startY = 0

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    pointerId = undefined
  }

  const down = (e: PointerEvent) => {
    // A second finger, or a mouse button other than the main one: no long press
    if (timer !== undefined || (e.pointerType === 'mouse' && e.button !== 0) || e.isPrimary === false) {
      cancel()
      return
    }
    pointerId = e.pointerId
    startX = e.clientX
    startY = e.clientY
    timer = setTimeout(() => {
      timer = undefined
      pointerId = undefined
      node.dispatchEvent(new CustomEvent('press', { cancelable: true, detail: { clientX: startX, clientY: startY } }))
    }, ms)
  }

  const move = (e: PointerEvent) => {
    if (timer === undefined || e.pointerId !== pointerId) return
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > movePx) cancel()
  }

  node.addEventListener('pointerdown', down)
  node.addEventListener('pointermove', move, { passive: true })
  node.addEventListener('pointerup', cancel)
  node.addEventListener('pointercancel', cancel)
  node.addEventListener('pointerleave', cancel)

  return {
    update(next?: Options) {
      ms = next?.ms ?? LONG_PRESS_MS
      movePx = next?.movePx ?? LONG_PRESS_MOVE_PX
    },
    destroy() {
      cancel()
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', cancel)
      node.removeEventListener('pointercancel', cancel)
      node.removeEventListener('pointerleave', cancel)
    },
  }
}
