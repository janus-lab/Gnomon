/**
 * Which items of a combo (note) tracker's input are saved (ready build review).
 *
 * - Toggles (ticks, people, context, pointers): on.
 * - Range, value and timer items: touched with any value, 0 included (a pain of 0 is a
 *   value). Range and value items also untouched at a non-zero default, unless the combo is
 *   "touch only". An untouched timer never (it starts at 1, "no value").
 * - An emptied value field saves nothing.
 *
 * Before: 0 never counted, even when typed or slid to; a timer never counted as touched.
 */
export type ComboItem = { tag?: string; value?: any; tracker?: { type?: string } }

export const isAmountItem = (t: ComboItem): boolean => ['range', 'value', 'timer'].includes(`${t.tracker?.type}`)

export const isComboItemSelected = (t: ComboItem, touched: Set<string>, touchOnly: boolean): boolean => {
  if (t.value === true) return true
  if (t.value === '' || t.value === null || t.value === undefined) return false
  const n = Number(t.value)
  if (isNaN(n)) return false
  const wasTouched = !!t.tag && touched.has(t.tag)
  if (wasTouched && isAmountItem(t)) return true
  if (n === 0) return false
  if (wasTouched) return true
  return touchOnly !== true && ['range', 'value'].includes(`${t.tracker?.type}`)
}
