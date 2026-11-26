<svelte:options runes={true} />

<script lang="ts">
  /**
   * Tracker editor → Exercise: which measurements, sets or one activity, units, defaults.
   * Writes tracker.exercise (saved with the tracker in trackers.json).
   */
  import { Lang } from '../../store/lang'
  import NToggle from '../../components/toggle-switch/toggle-switch.svelte'
  import ExNumber from './exercise-number.svelte'
  import ExDuration from './exercise-duration.svelte'
  import { EXERCISE_PRESETS, MEASURES, normalizeExerciseConfig, describeConfig, primaryMath, primaryUom, type ExerciseConfig, type ExerciseMeasure } from './exercise-model'

  const { tracker, onchange } = $props<{ tracker: any; onchange: () => void }>()

  // A tracker just switched to Exercise gets a full config (and the date it started)
  const initial = (): ExerciseConfig => {
    const c = normalizeExerciseConfig(tracker.exercise)
    return c.since ? c : { ...c, since: Date.now() }
  }
  let config: ExerciseConfig = $state(initial())
  // The note value's unit and tally follow the main measurement. Set here, where the config
  // changes: the editor's own effect does not see changes inside tracker.exercise, so a
  // Timed exercise used to be stored with uom 'num' (shown as 70 instead of 1m 10s).
  const syncUnit = () => {
    tracker.uom = primaryUom(config)
    tracker.math = primaryMath(config)
  }
  $effect.pre(() => {
    if (!tracker.exercise || !tracker.exercise.since) tracker.exercise = config
    syncUnit()
  })

  const commit = (next: ExerciseConfig) => {
    config = normalizeExerciseConfig(next)
    tracker.exercise = config
    syncUnit()
    onchange()
  }
  const NAMES: Record<ExerciseMeasure, string> = { reps: 'Reps', weight: 'Weight', distance: 'Distance', duration: 'Time' }

  const toggleMeasure = (m: ExerciseMeasure) => {
    const on = config.measures.includes(m)
    if (on && config.measures.length === 1) return // at least one
    const measures = on ? config.measures.filter((x) => x !== m) : MEASURES.filter((x) => x === m || config.measures.includes(x))
    commit({ ...config, measures })
  }
  const preset = (p: (typeof EXERCISE_PRESETS)[number]) => commit({ ...config, measures: [...p.measures], sets: p.sets })
  const isPreset = (p: (typeof EXERCISE_PRESETS)[number]) =>
    p.sets === config.sets && p.measures.length === config.measures.length && p.measures.every((m) => config.measures.includes(m))
  const setDefault = (k: keyof ExerciseConfig['defaults'], v: number | undefined) => {
    const defaults = { ...config.defaults }
    if (v === undefined) delete defaults[k]
    else defaults[k] = v
    commit({ ...config, defaults })
  }
</script>

<!-- Same card as the tracker editor's List cards above and below it (mx-2, gray-900, shadow-md) -->
<div class="exercise-logger ex-config mx-2 rounded-xl bg-white dark:bg-gray-900 shadow-md px-4 py-3 space-y-4">
  <section>
    <div class="ex-config-label">{Lang.t('exercise.kind', 'Kind of exercise')}</div>
    <div class="grid grid-cols-2 gap-2">
      {#each EXERCISE_PRESETS as p (p.id)}
        <button type="button" class="ex-preset {isPreset(p) ? 'selected' : ''}" aria-pressed={isPreset(p)} onclick={() => preset(p)}>
          <span class="font-semibold">{p.label}</span>
          <span class="text-xs opacity-75">{p.example}</span>
        </button>
      {/each}
    </div>
  </section>

  <section>
    <div class="ex-config-label">{Lang.t('exercise.measure', 'Measure')}</div>
    <div class="flex flex-wrap gap-2">
      {#each MEASURES as m (m)}
        <button type="button" class="ex-chip {config.measures.includes(m) ? 'selected' : ''}" aria-pressed={config.measures.includes(m)} onclick={() => toggleMeasure(m)}>
          {config.measures.includes(m) ? '✓ ' : ''}{NAMES[m]}
        </button>
      {/each}
    </div>
    <div class="flex items-center justify-between mt-3">
      <div>
        <div class="text-sm font-semibold text-gray-900 dark:text-white">{Lang.t('exercise.in-sets', 'In sets')}</div>
        <div class="text-xs text-gray-500 dark:text-gray-400">
          {config.sets ? Lang.t('exercise.in-sets-on', 'Each set on its own row') : Lang.t('exercise.in-sets-off', 'One activity, e.g. a run')}
        </div>
      </div>
      <NToggle value={config.sets} on:change={(e) => commit({ ...config, sets: e.detail })} />
    </div>
    <p class="text-xs text-gray-500 dark:text-gray-400 mt-2">{describeConfig(config)}</p>
  </section>

  {#if config.measures.includes('weight') || config.measures.includes('distance')}
    <section class="flex flex-wrap gap-4">
      {#if config.measures.includes('weight')}
        <div>
          <div class="ex-config-label">{Lang.t('exercise.weight-unit', 'Weight in')}</div>
          <div class="ex-seg">
            {#each ['kg', 'lb'] as u (u)}
              <button type="button" class={config.weightUnit === u ? 'selected' : ''} aria-pressed={config.weightUnit === u} onclick={() => commit({ ...config, weightUnit: u as any })}>{u}</button>
            {/each}
          </div>
        </div>
      {/if}
      {#if config.measures.includes('distance')}
        <div>
          <div class="ex-config-label">{Lang.t('exercise.distance-unit', 'Distance in')}</div>
          <div class="ex-seg">
            {#each ['km', 'mi'] as u (u)}
              <button type="button" class={config.distanceUnit === u ? 'selected' : ''} aria-pressed={config.distanceUnit === u} onclick={() => commit({ ...config, distanceUnit: u as any })}>{u}</button>
            {/each}
          </div>
        </div>
      {/if}
    </section>
  {/if}

  <section>
    <div class="ex-config-label">{Lang.t('exercise.defaults', 'Defaults')}</div>
    <p class="text-xs text-gray-500 dark:text-gray-400 mb-2">
      {Lang.t('exercise.defaults-hint', 'Used the first time. After that the logger starts from your last session.')}
    </p>
    <div class="space-y-2">
      {#if config.sets}
        <div class="flex items-center justify-between"><span class="ex-label">Sets</span><ExNumber value={config.defaults.sets} label="Default sets" onchange={(v) => setDefault('sets', v)} /></div>
      {/if}
      {#if config.measures.includes('reps')}
        <div class="flex items-center justify-between"><span class="ex-label">Reps</span><ExNumber value={config.defaults.reps} unit="reps" label="Default reps" onchange={(v) => setDefault('reps', v)} /></div>
      {/if}
      {#if config.measures.includes('weight')}
        <div class="flex items-center justify-between">
          <span class="ex-label">Weight</span><ExNumber value={config.defaults.weight} step={config.weightUnit === 'kg' ? 2.5 : 5} decimals={2} unit={config.weightUnit} label="Default weight" onchange={(v) => setDefault('weight', v)} />
        </div>
      {/if}
      {#if config.measures.includes('distance')}
        <div class="flex items-center justify-between">
          <span class="ex-label">Distance</span><ExNumber value={config.defaults.distance} step={0.5} decimals={2} unit={config.distanceUnit} label="Default distance" onchange={(v) => setDefault('distance', v)} />
        </div>
      {/if}
      {#if config.measures.includes('duration')}
        <div class="flex items-center justify-between"><span class="ex-label">Time</span><ExDuration value={config.defaults.duration} step={config.sets ? 5 : 60} label="Default time" onchange={(v) => setDefault('duration', v)} /></div>
      {/if}
    </div>
  </section>
</div>

<style global lang="postcss">
  .ex-config .ex-config-label {
    @apply text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-2;
  }
  .ex-config .ex-preset {
    @apply flex flex-col items-start text-left rounded-xl px-3 py-2 border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200;
    min-height: 52px;
  }
  .ex-config .ex-preset.selected {
    @apply border-primary-500 bg-primary-50 text-primary-700 dark:bg-gray-900 dark:text-primary-300;
  }
  .ex-config .ex-chip {
    @apply rounded-full px-3 py-1 text-sm font-medium border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200;
    min-height: 36px;
  }
  .ex-config .ex-chip.selected {
    @apply bg-primary-500 border-primary-500 text-white;
  }
  .ex-config .ex-seg {
    @apply inline-flex rounded-lg bg-gray-200 dark:bg-gray-800 p-1;
  }
  .ex-config .ex-seg button {
    @apply px-4 py-1 rounded-md text-sm font-semibold text-gray-700 dark:text-gray-300;
    min-height: 32px;
  }
  .ex-config .ex-seg button.selected {
    @apply bg-white dark:bg-black text-primary-500 shadow;
  }
</style>
