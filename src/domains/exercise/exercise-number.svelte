<svelte:options runes={true} />

<script lang="ts">
  /** A number with − / + buttons; empty means "not entered" */
  const {
    value,
    step = 1,
    decimals = 0,
    unit = '',
    label = '',
    wide = false,
    onchange,
  } = $props<{ value: number | undefined; step?: number; decimals?: number; unit?: string; label?: string; wide?: boolean; onchange: (v: number | undefined) => void }>()

  const round = (n: number) => Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals)
  const bump = (dir: number) => {
    const base = Number.isFinite(value) ? (value as number) : 0
    onchange(Math.max(0, round(base + dir * step)))
  }
  const typed = (raw: string) => {
    const t = raw.trim().replace(',', '.')
    if (t === '') return onchange(undefined)
    const n = parseFloat(t)
    if (Number.isFinite(n) && n >= 0) onchange(round(n))
  }
</script>

<div class="ex-num {wide ? 'ex-num-wide' : ''}" role="group" aria-label={label}>
  <button type="button" class="ex-step" aria-label="{label} less" onclick={() => bump(-1)}>−</button>
  <label class="ex-num-field">
    <input
      type="text"
      inputmode={decimals ? 'decimal' : 'numeric'}
      enterkeyhint="done"
      value={Number.isFinite(value) ? String(value) : ''}
      placeholder="–"
      aria-label={label}
      onchange={(e) => typed((e.target as HTMLInputElement).value)}
      onfocus={(e) => (e.target as HTMLInputElement).select()}
    />
    {#if unit}<span class="ex-unit">{unit}</span>{/if}
  </label>
  <button type="button" class="ex-step" aria-label="{label} more" onclick={() => bump(1)}>+</button>
</div>
