<svelte:options runes={true} />

<script lang="ts">
  /** Minutes and seconds (minutes may go past 60); value in seconds */
  const { value, step = 5, label = 'Time', onchange } = $props<{ value: number | undefined; step?: number; label?: string; onchange: (v: number | undefined) => void }>()

  const mins = $derived(Number.isFinite(value) ? Math.floor((value as number) / 60) : undefined)
  const secs = $derived(Number.isFinite(value) ? Math.round((value as number) % 60) : undefined)

  const set = (m: number | undefined, s: number | undefined) => {
    if (m === undefined && s === undefined) return onchange(undefined)
    onchange(Math.max(0, Math.round((m || 0) * 60 + (s || 0))))
  }
  const parse = (raw: string) => {
    const t = raw.trim()
    if (t === '') return undefined
    const n = parseInt(t, 10)
    return Number.isFinite(n) && n >= 0 ? n : undefined
  }
  const bump = (dir: number) => onchange(Math.max(0, (Number.isFinite(value) ? (value as number) : 0) + dir * step))
</script>

<div class="ex-num ex-dur" role="group" aria-label={label}>
  <button type="button" class="ex-step" aria-label="{label} less" onclick={() => bump(-1)}>−</button>
  <div class="ex-num-field">
    <input
      type="text"
      inputmode="numeric"
      class="ex-min"
      value={mins === undefined ? '' : String(mins)}
      placeholder="0"
      aria-label="{label} minutes"
      onchange={(e) => set(parse((e.target as HTMLInputElement).value), secs)}
      onfocus={(e) => (e.target as HTMLInputElement).select()}
    />
    <span class="ex-colon">:</span>
    <input
      type="text"
      inputmode="numeric"
      class="ex-sec"
      value={secs === undefined ? '' : String(secs).padStart(2, '0')}
      placeholder="00"
      aria-label="{label} seconds"
      onchange={(e) => set(mins, parse((e.target as HTMLInputElement).value))}
      onfocus={(e) => (e.target as HTMLInputElement).select()}
    />
  </div>
  <button type="button" class="ex-step" aria-label="{label} more" onclick={() => bump(1)}>+</button>
</div>
