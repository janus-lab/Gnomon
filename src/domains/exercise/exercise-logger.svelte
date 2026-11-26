<svelte:options runes={true} />

<script lang="ts">
  /**
   * The exercise logging screen. Shows only the measurements the tracker uses; sets for
   * set-based exercises, one activity for continuous ones (running). Starts from the
   * previous session (or the tracker's defaults). It does not save by itself: it hands the
   * sets back, and the caller saves them the normal way (or, in edit mode, updates the log).
   */
  import { everyWhileVisible, secondClock } from '../../modules/clock/clock'
  import dayjs from 'dayjs'
  import { tick } from 'svelte'
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import Button from '../../components/button/button.svelte'
  import IonIcon from '../../components/icon/ion-icon.svelte'
  import { CloseOutline, MoreVertical } from '../../components/icon/nicons'
  import { openTrackableEditor } from '../trackable/trackable-editor/TrackableEditorStore'
  import NToggle from '../../components/toggle-switch/toggle-switch.svelte'
  import { Lang } from '../../store/lang'
  import ExNumber from './exercise-number.svelte'
  import ExDuration from './exercise-duration.svelte'
  import {
    cleanSets,
    describeConfig,
    entryTotals,
    formatClock,
    formatNumber,
    nextSet,
    startingSets,
    summaryText,
    weightStep,
    type ExerciseMeasure,
    type ExerciseSet,
  } from './exercise-model'
  import { elapsedMs } from './workout-model'
  import type { ExerciseLoggerPayload } from './exercise-input'

  const { id, payload } = $props<{ id: string; payload: ExerciseLoggerPayload }>()

  const config = payload.config
  const tracker = payload.tracker
  const measures: Array<ExerciseMeasure> = payload.entry?.measures || config.measures
  const units = payload.entry?.units || { weight: config.weightUnit, distance: config.distanceUnit }
  const setsMode: boolean = payload.entry ? payload.entry.sets : config.sets

  let items: Array<ExerciseSet> = $state(payload.entry ? payload.entry.items.map((s) => ({ ...s })) : startingSets(config, payload.previous))
  let source: 'previous' | 'defaults' | 'entry' = $state(payload.entry ? 'entry' : payload.previous ? 'previous' : 'defaults')
  let inWorkout = $state(!!payload.workout && payload.mode !== 'edit')
  let saving = $state(false)
  let error: string | undefined = $state(undefined)

  const clean = $derived(cleanSets(items, { measures, sets: setsMode }))
  const totals = $derived(entryTotals({ measures, items: clean }))
  const previousText = payload.previous ? summaryText(payload.previous) : ''

  // Stopwatch for a time field (one at a time): ▶ starts from zero, ■ puts the time in the
  // field. It is computed from its start, so it stays right while the phone is locked.
  let watch: { index: number; startedAt: number } | undefined = $state(undefined)
  const watchSeconds = (w: { startedAt: number }, at: number) => Math.max(0, Math.floor((at - w.startedAt) / 1000))
  const stopWatch = () => {
    if (!watch) return
    const w = watch
    watch = undefined
    setValue(w.index, 'duration', watchSeconds(w, Date.now()))
  }
  const toggleWatch = (i: number) => {
    const same = watch?.index === i
    stopWatch()
    if (!same) {
      now = Date.now()
      watch = { index: i, startedAt: now }
    }
  }
  const durationOf = (i: number, v: number | undefined) => (watch?.index === i ? watchSeconds(watch, now) : v)

  const setValue = (i: number, m: ExerciseMeasure, v: number | undefined) => {
    items = items.map((s, idx) => (idx === i ? { ...s, [m]: v } : s))
    error = undefined
  }
  const addSet = () => (items = [...items, nextSet(config, items)])
  const removeSet = (i: number) => {
    if (watch?.index === i) watch = undefined
    else if (watch && watch.index > i) watch = { ...watch, index: watch.index - 1 }
    items = items.filter((_, idx) => idx !== i)
  }
  const useDefaults = () => {
    items = startingSets(config, undefined, true)
    source = 'defaults'
  }
  const usePrevious = () => {
    items = startingSets(config, payload.previous)
    source = 'previous'
  }

  const label = (m: ExerciseMeasure) =>
    m === 'reps' ? 'Reps' : m === 'weight' ? units.weight || 'kg' : m === 'distance' ? units.distance || 'km' : 'Time'

  // As in Nomie's tracker input: ⋮ opens the tracker's editor above this one
  const editTracker = () => openTrackableEditor(tracker.toTrackable())

  const cancel = () => {
    watch = undefined
    payload.onDone(undefined)
    closeModal(id)
  }

  const save = async () => {
    stopWatch()
    // A number still being typed is committed on blur (its change event)
    const active = document.activeElement as HTMLElement | null
    if (active && active.tagName === 'INPUT') {
      active.blur()
      await tick()
    }
    if (!clean.length) {
      error = setsMode
        ? Lang.t('exercise.need-set', 'Enter at least one set.')
        : Lang.t('exercise.need-value', 'Enter a distance or a time.')
      return
    }
    if (payload.mode === 'edit' && payload.onSave) {
      saving = true
      try {
        await payload.onSave(clean)
        payload.onDone({ items: clean })
        closeModal(id)
      } catch (e: any) {
        error = e?.message || 'Not saved'
      } finally {
        saving = false
      }
      return
    }
    payload.onDone({ items: clean, workout: inWorkout && payload.workout ? payload.workout.id : undefined })
    closeModal(id)
  }

  let now = $state(Date.now())
  $effect(() => {
    if (!payload.workout && !watch) return
    // The workout clock: Nomie's shared one-second clock. A running stopwatch shows tenths:
    // its own 250 ms timer, which stops while the screen is off (modules/clock/clock.ts).
    // The times come from timestamps, so nothing is lost while it sleeps.
    if (!watch) return secondClock.subscribe((t) => (now = t))
    return everyWhileVisible(() => (now = Date.now()), 250)
  })

  const step = (m: ExerciseMeasure) => (m === 'weight' ? weightStep(units.weight || 'kg') : m === 'distance' ? (units.distance === 'mi' ? 0.1 : 0.1) : 1)
  const decimals = (m: ExerciseMeasure) => (m === 'weight' ? 2 : m === 'distance' ? 2 : 0)
</script>

{#snippet watchButton(i: number, what: string)}
  <button
    type="button"
    class="ex-watch {watch?.index === i ? 'running' : ''}"
    aria-label={watch?.index === i ? `Stop the stopwatch (${what})` : `Start a stopwatch (${what})`}
    aria-pressed={watch?.index === i}
    onclick={() => toggleWatch(i)}
  >
    {#if watch?.index === i}
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
    {:else}
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>
    {/if}
  </button>
{/snippet}

<BackdropModal className="exercise-logger">
  <!-- Same header and footer as Nomie's tracker input (input-modal.svelte, input-modal-footer.svelte) -->
  <header slot="header">
    <ToolbarGrid>
      <span class="line-clamp-1 text-md ntitle">{tracker.label}</span>
      <div slot="right">
        <Button icon ariaLabel="Edit {tracker.label}" on:click={editTracker}>
          <IonIcon icon={MoreVertical} size={26} className="text-primary-500" />
        </Button>
      </div>
    </ToolbarGrid>
  </header>

  <div class="px-4 pb-2 space-y-3">
    <p class="ex-subtitle text-xs text-center text-gray-500 dark:text-gray-400 line-clamp-2 -mt-1">
      {#if payload.mode === 'edit'}
        {Lang.t('exercise.editing', 'Change this entry')}
      {:else if source === 'previous' && payload.previous}
        {Lang.t('exercise.last-time', 'Last time')}{payload.previousAt ? ` (${dayjs(payload.previousAt).format('ddd D MMM')})` : ''}: {previousText}
      {:else}
        {describeConfig(config)}
      {/if}
    </p>
    {#if payload.workout && payload.mode !== 'edit'}
      <div class="ex-workout flex items-center justify-between rounded-xl px-3 py-2">
        <div class="text-sm">
          <div class="font-semibold text-gray-900 dark:text-white">{Lang.t('exercise.in-workout', 'Add to the current workout')}</div>
          <div class="text-gray-500 dark:text-gray-400 tabular-nums">{formatClock(elapsedMs(payload.workout, now) / 1000)}</div>
        </div>
        <NToggle value={inWorkout} on:change={(e) => (inWorkout = e.detail)} />
      </div>
    {/if}

    {#if setsMode}
      <div class="ex-sets space-y-2">
        {#each items as set, i (i)}
          <div class="ex-set-row flex items-center">
            <div class="ex-set-no" aria-label="Set {i + 1}">{i + 1}</div>
            <div class="ex-set-fields flex-grow min-w-0 measures-{measures.length}">
              {#each measures as m (m)}
                {#if m === 'duration'}
                  <div class="flex items-center min-w-0">
                    <div class="flex-grow min-w-0"><ExDuration value={durationOf(i, set.duration)} label="Set {i + 1} time" onchange={(v) => setValue(i, 'duration', v)} /></div>
                    {@render watchButton(i, `Set ${i + 1}`)}
                  </div>
                {:else}
                  <ExNumber
                    value={set[m]}
                    step={step(m)}
                    decimals={decimals(m)}
                    unit={m === 'reps' ? 'reps' : label(m)}
                    label="Set {i + 1} {m}"
                    onchange={(v) => setValue(i, m, v)}
                  />
                {/if}
              {/each}
            </div>
            <button type="button" class="ex-remove" aria-label="Remove set {i + 1}" onclick={() => removeSet(i)}><IonIcon icon={CloseOutline} size={18} /></button>
          </div>
        {/each}
      </div>
      <button type="button" class="ex-add w-full" onclick={addSet}>+ {Lang.t('exercise.add-set', 'Add set')}</button>
    {:else}
      <div class="space-y-3">
        {#each measures as m (m)}
          <div class="flex items-center justify-between">
            <div class="ex-label">{m === 'duration' ? Lang.t('exercise.time', 'Time') : m === 'reps' ? 'Reps' : m === 'weight' ? 'Weight' : 'Distance'}</div>
            {#if m === 'duration'}
              <div class="flex items-center">
                {@render watchButton(0, 'Time')}
                <ExDuration value={durationOf(0, items[0]?.duration)} step={60} label="Time" onchange={(v) => setValue(0, 'duration', v)} />
              </div>
            {:else}
              <ExNumber value={items[0]?.[m]} step={step(m)} decimals={decimals(m)} unit={m === 'reps' ? 'reps' : label(m)} label={m} wide onchange={(v) => setValue(0, m, v)} />
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    <div class="ex-totals text-sm text-gray-600 dark:text-gray-300 flex flex-wrap gap-x-3">
      {#if setsMode}<span>{totals.sets} {totals.sets === 1 ? 'set' : 'sets'}</span>{/if}
      {#if totals.reps !== undefined}<span>{totals.reps} reps</span>{/if}
      {#if totals.volume}<span>{formatNumber(totals.volume, 1)} {units.weight} {Lang.t('exercise.volume', 'volume')}</span>{/if}
      {#if totals.distance && setsMode}<span>{formatNumber(totals.distance)} {units.distance}</span>{/if}
      {#if totals.duration && setsMode}<span>{formatClock(totals.duration)}</span>{/if}
      {#if totals.pace}<span>{formatClock(totals.pace)} /{units.distance}</span>{/if}
    </div>

    {#if payload.mode !== 'edit'}
      <div class="flex justify-end text-sm">
        {#if source === 'previous'}
          <button type="button" class="text-primary-500 font-medium" onclick={useDefaults}>{Lang.t('exercise.use-defaults', 'Start from my defaults')}</button>
        {:else if payload.previous}
          <button type="button" class="text-primary-500 font-medium" onclick={usePrevious}>{Lang.t('exercise.use-previous', 'Same as last time')}</button>
        {/if}
      </div>
    {/if}
    {#if payload.mode === 'add'}
      <p class="text-xs text-gray-500 dark:text-gray-400">
        {Lang.t('exercise.add-hint', 'Adds the summary to the note. Sets are kept as sets when you record from Track, Plan or a workout.')}
      </p>
    {/if}
    {#if error}
      <p class="text-sm text-red-500 font-medium" role="alert">{error}</p>
    {/if}
  </div>

  <footer slot="footer" class="tracker-input-footer py-3 stiff glass-lite z-50 w-full rounded-b-2xl">
    <ToolbarGrid>
      <div slot="left" class="pr-2">
        <Button type="clear" size="lg" className="px-2 -ml-2 text-lg md:text-xl text-gray-900 dark:text-white" on:click={cancel}>
          {Lang.t('general.close', 'Close')}
        </Button>
      </div>
      <div class="flex items-center justify-center w-full px-2">
        <button type="button" aria-label="Save" class="ex-save action-button bg-primary-500 text-white" disabled={saving} onclick={save}>
          {saving ? Lang.t('general.saving', 'Saving…') : payload.mode === 'add' ? payload.nextLabel || Lang.t('general.add', 'Add') : Lang.t('general.save', 'Save')}
        </button>
      </div>
      <div slot="right" class="w-16"></div>
    </ToolbarGrid>
  </footer>
</BackdropModal>

<style global lang="postcss">
  .exercise-logger .ex-label {
    @apply text-sm font-semibold text-gray-700 dark:text-gray-300;
  }
  .exercise-logger .ex-workout {
    @apply bg-primary-50 dark:bg-gray-900 border border-primary-200 dark:border-gray-700;
  }
  .exercise-logger .ex-set-no {
    @apply w-6 h-6 mr-2 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-bold;
    @apply bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300;
  }
  .exercise-logger .ex-remove {
    @apply w-9 h-10 flex-shrink-0 rounded-full text-gray-500 dark:text-gray-400 inline-flex items-center justify-center;
  }
  .exercise-logger .ex-watch {
    @apply w-9 h-9 mx-1 flex-shrink-0 rounded-full inline-flex items-center justify-center;
    @apply bg-primary-50 text-primary-600 dark:bg-gray-800 dark:text-primary-300;
  }
  .exercise-logger .ex-watch.running {
    @apply bg-primary-500 text-white;
  }
  .exercise-logger .ex-add {
    @apply rounded-xl py-2 font-semibold text-primary-500 border border-dashed border-primary-300 dark:border-gray-600;
    min-height: 44px;
  }
  /* One row per set: the fields share the width (two fit side by side on a phone; more wrap) */
  .exercise-logger .ex-set-fields {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .exercise-logger .ex-set-fields.measures-1 {
    grid-template-columns: minmax(0, 1fr);
  }
  .exercise-logger .ex-num {
    @apply flex items-center rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700;
    height: 44px;
    min-width: 0;
  }
  .exercise-logger .ex-step {
    @apply w-8 h-full flex-shrink-0 text-xl font-semibold text-primary-500;
  }
  .exercise-logger .ex-num-field {
    @apply flex flex-grow items-baseline justify-center;
    min-width: 0;
  }
  .exercise-logger .ex-num-field input {
    @apply bg-transparent text-center text-lg font-semibold text-gray-900 dark:text-white tabular-nums;
    width: 100%;
    min-width: 1.5rem;
    max-width: 4.5rem;
    outline: none;
  }
  .exercise-logger .ex-num-wide .ex-num-field input {
    width: 5rem;
  }
  .exercise-logger .ex-dur .ex-num-field input {
    max-width: 2.4rem;
  }
  .exercise-logger .ex-dur .ex-min {
    text-align: right;
  }
  .exercise-logger .ex-dur .ex-sec {
    text-align: left;
  }
  .exercise-logger .ex-colon {
    @apply font-semibold text-gray-500;
  }
  .exercise-logger .ex-unit {
    @apply text-xs text-gray-500 dark:text-gray-400 pr-1;
  }
</style>
