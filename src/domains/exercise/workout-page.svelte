<svelte:options runes={true} />

<script lang="ts">
  /**
   * Workout: start, elapsed time (from the stored start, refreshed once a second while
   * visible), add exercises (the normal exercise logger, offered for this workout), review,
   * pause/resume, finish (optionally recording the duration in a Time tracker), history.
   */
  import dayjs from 'dayjs'
  import { onMount } from 'svelte'
  import Layout from '../layout/layout.svelte'
  import Avatar from '../../components/avatar/avatar.svelte'
  import { showToast } from '../../components/toast/ToastStore'
  import { Interact } from '../../store/interact'
  import TrackerClass from '../../modules/tracker/TrackerClass'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { TrackableStore } from '../trackable/TrackableStore'
  import { onTrackerTap } from '../tracker/input/TrackerInputStore'
  import { openTrackableEditor } from '../trackable/trackable-editor/TrackableEditorStore'
  import { ExerciseStore, loadExercise, readLogAt } from './ExerciseStore'
  import { activeSession, elapsedMs, isPaused, pastSessions, type WorkoutSession } from './workout-model'
  import {
    discardActiveWorkout,
    finishActiveWorkout,
    linkTimeTracker,
    pauseActiveWorkout,
    recordWorkoutTime,
    resumeActiveWorkout,
    settlePendingTimes,
    startActiveWorkout,
    timeTrackers,
  } from './workout-actions'
  import { formatClock, readEntry, summaryText } from './exercise-model'
  import { trackerOfEntry } from './exercise-actions'

  let now = $state(Date.now())
  let busy = $state(false)
  let expanded: string | undefined = $state(undefined)
  let shownHistory = $state(10)
  const logs: Record<string, any> = $state({})

  const file = $derived($ExerciseStore.file)
  const active = $derived(activeSession(file))
  const paused = $derived(active ? isPaused(active) : false)
  const exercises = $derived(Object.values($TrackerStore || {}).filter((t: any) => t?.type === 'exercise') as Array<any>)
  const timers = $derived(timeTrackers($TrackerStore as any))
  const linked = $derived(timers.find((t) => t.id === file.settings.timeTrackerId))
  const history = $derived(pastSessions(file))

  onMount(() => {
    loadExercise()
      .then(() => settlePendingTimes())
      .catch(() => undefined)
    const tick = () => (now = Date.now())
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') tick()
    }, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  })

  // The logs of the sessions on screen (one book read each, cached)
  $effect(() => {
    const ids: Array<{ id: string; at: number }> = []
    if (active) ids.push(...active.entries)
    if (expanded && file.sessions[expanded]) ids.push(...file.sessions[expanded].entries)
    ids.forEach(async (e) => {
      if (logs[e.id] !== undefined) return
      logs[e.id] = null
      logs[e.id] = (await readLogAt(e.id, e.at)) || false
    })
  })

  const run = async (fn: () => Promise<any>) => {
    if (busy) return
    busy = true
    try {
      await fn()
    } catch (e: any) {
      Interact.error(e?.message || String(e))
    } finally {
      busy = false
      now = Date.now()
    }
  }

  const start = () => run(() => startActiveWorkout())
  const togglePause = () => run(() => (paused ? resumeActiveWorkout() : pauseActiveWorkout()))
  const finish = () =>
    run(async () => {
      if (!active) return
      const n = active.entries.length
      const ok = await Interact.confirm(
        'Finish the workout?',
        `${formatClock(elapsedMs(active, Date.now()) / 1000)} · ${n} ${n === 1 ? 'exercise' : 'exercises'}${linked ? ` · the time is recorded in ${linked.label}` : ''}`,
        'Finish'
      )
      if (!ok) return
      const r = await finishActiveWorkout()
      const mins = Math.round(elapsedMs(r.session, Date.now()) / 60000)
      const extra =
        r.time === 'saved' ? ` · time saved in ${linked?.label || 'your Time tracker'}` : r.time === 'failed' ? ' · the time could not be saved (Try again below)' : ''
      showToast({ message: `Workout finished · ${mins} min${extra}` })
    })
  const discard = () =>
    run(async () => {
      const ok = await Interact.confirm('Discard this workout?', 'Its timer is dropped. Exercises you recorded stay in Nomie.', 'Discard')
      if (ok) await discardActiveWorkout()
    })
  const addExercise = (t: any) => onTrackerTap(new TrackerClass(t), $TrackableStore.trackables)
  const newExercise = () => openTrackableEditor(new TrackerClass({ type: 'exercise', emoji: '🏋️' }).toTrackable())
  const retry = (s: WorkoutSession) => run(async () => showToast({ message: (await recordWorkoutTime(s.id)) === 'saved' ? 'Time saved' : 'The time could not be saved' }))

  const entryLine = (e: { id: string; trackerId: string }) => {
    const log = logs[e.id]
    if (log === undefined || log === null) return { label: '…', text: '' }
    if (log === false) return { label: 'Removed', text: 'This entry was deleted', missing: true }
    const entry = readEntry(log.exercise)
    const t = entry ? trackerOfEntry($TrackerStore as any, entry) : undefined
    return { tracker: t, label: t?.label || (entry ? `#${entry.tag}` : 'Exercise'), text: entry ? summaryText(entry) : log.note, at: log.end }
  }
  const durationOf = (s: WorkoutSession) => formatClock(elapsedMs(s, now) / 1000)
</script>

<Layout pageTitle="Workout" className="workout-layout bg-gray-100 dark:bg-gray-800">
  <div slot="header" class="px-4 pt-2 pb-2">
    <h1 class="text-xl font-bold leading-tight text-gray-900 dark:text-white">Workout</h1>
    <p class="text-xs text-gray-500 dark:text-gray-400">{active ? `Started ${dayjs(active.startedAt).format('HH:mm')}` : 'Group exercises and time them'}</p>
  </div>

  <div class="workout-body px-3 pt-3 pb-10 space-y-4">
    {#if $ExerciseStore.status === 'error'}
      <div class="wk-card" role="alert">
        <p class="font-semibold text-gray-900 dark:text-white">Workouts could not be loaded</p>
        <p class="text-sm text-gray-600 dark:text-gray-400 mt-1">{$ExerciseStore.error}</p>
      </div>
    {:else if active}
      <section class="wk-card text-center">
        <div class="wk-clock tabular-nums {paused ? 'paused' : ''}" aria-live="off" data-workout-clock>{formatClock(elapsedMs(active, now) / 1000)}</div>
        <div class="text-sm text-gray-500 dark:text-gray-400 mb-3">{paused ? 'Paused' : 'Running'} · {active.entries.length} {active.entries.length === 1 ? 'exercise' : 'exercises'}</div>
        <div class="flex justify-center space-x-3">
          <button type="button" class="wk-btn" disabled={busy} onclick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
          <button type="button" class="wk-btn wk-primary" disabled={busy} onclick={finish}>Finish</button>
        </div>
      </section>

      <section>
        <h2 class="wk-title">Add an exercise</h2>
        {#if exercises.length}
          <div class="grid grid-cols-2 gap-2">
            {#each exercises as t (t.tag)}
              <button type="button" class="wk-exercise" onclick={() => addExercise(t)}>
                <Avatar size={30} emoji={t.emoji} src={t.avatar} label={t.label} color={t.color} />
                <span class="truncate font-semibold text-gray-900 dark:text-white">{t.label}</span>
              </button>
            {/each}
            <button type="button" class="wk-exercise wk-new" onclick={newExercise}>+ New exercise</button>
          </div>
        {:else}
          <button type="button" class="wk-exercise wk-new w-full" onclick={newExercise}>+ Create an Exercise tracker</button>
        {/if}
      </section>

      <section>
        <h2 class="wk-title">In this workout</h2>
        {#if active.entries.length}
          <ul class="wk-card divide-y divide-gray-200 dark:divide-gray-800 py-0">
            {#each active.entries as e (e.id)}
              {@const line = entryLine(e)}
              <li class="py-2 flex items-center space-x-3" data-workout-entry={e.id}>
                {#if line.tracker}<Avatar size={28} emoji={line.tracker.emoji} label={line.tracker.label} color={line.tracker.color} />{/if}
                <div class="min-w-0 flex-grow">
                  <div class="font-semibold text-gray-900 dark:text-white truncate {line.missing ? 'line-through opacity-60' : ''}">{line.label}</div>
                  <div class="text-sm text-gray-600 dark:text-gray-400 truncate">{line.text}</div>
                </div>
                <span class="text-xs text-gray-500 tabular-nums">{dayjs(e.at).format('HH:mm')}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="text-sm text-gray-500 dark:text-gray-400 px-1">Tap an exercise above. Its sets start from your last session.</p>
        {/if}
      </section>
      <div class="text-center">
        <button type="button" class="text-sm font-medium text-gray-500 dark:text-gray-400 py-2 px-4" disabled={busy} onclick={discard}>Discard workout</button>
      </div>
    {:else}
      <section class="wk-card text-center py-6">
        <button type="button" class="wk-start" disabled={busy || $ExerciseStore.status !== 'ready'} onclick={start} aria-label="Start a workout">
          <svg viewBox="0 0 24 24" width="34" height="34"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>
        </button>
        <div class="font-semibold text-gray-900 dark:text-white mt-3">Start a workout</div>
        <p class="text-sm text-gray-500 dark:text-gray-400">The timer keeps running when Nomie is closed.</p>
      </section>
    {/if}

    <section class="wk-card">
      <h2 class="font-semibold text-gray-900 dark:text-white">Workout time</h2>
      <p class="text-xs text-gray-500 dark:text-gray-400 mb-2">
        Record each finished workout's duration in one of your Time trackers, as a normal timer entry. Optional.
      </p>
      {#if timers.length}
        <select
          class="wk-select w-full"
          aria-label="Time tracker for workout durations"
          value={linked?.id || ''}
          onchange={(e) => run(() => linkTimeTracker((e.target as HTMLSelectElement).value || undefined))}
        >
          <option value="">Don't record</option>
          {#each timers as t (t.id)}
            <option value={t.id}>{t.emoji || '⏲'} {t.label}</option>
          {/each}
        </select>
        {#if file.settings.timeTrackerId && !linked}
          <p class="text-xs text-red-500 mt-1">The chosen Time tracker no longer exists; nothing is recorded.</p>
        {/if}
      {:else}
        <p class="text-sm text-gray-600 dark:text-gray-400">No Time trackers yet. Create a tracker of type Timer to use this.</p>
      {/if}
    </section>

    {#if history.length}
      <section>
        <h2 class="wk-title">Past workouts</h2>
        <ul class="wk-card divide-y divide-gray-200 dark:divide-gray-800 py-0">
          {#each history.slice(0, shownHistory) as s (s.id)}
            <li data-workout-session={s.id}>
              <button type="button" class="w-full flex items-center justify-between py-3 text-left" onclick={() => (expanded = expanded === s.id ? undefined : s.id)} aria-expanded={expanded === s.id}>
                <span>
                  <span class="block font-semibold text-gray-900 dark:text-white">{dayjs(s.startedAt).format('ddd D MMM, HH:mm')}</span>
                  <span class="block text-sm text-gray-500 dark:text-gray-400">{s.entries.length} {s.entries.length === 1 ? 'exercise' : 'exercises'}</span>
                </span>
                <span class="text-right">
                  <span class="block font-semibold tabular-nums text-gray-900 dark:text-white">{durationOf(s)}</span>
                  {#if s.time?.state === 'saved'}<span class="block text-xs text-gray-500">✓ Time saved</span>{/if}
                </span>
              </button>
              {#if s.time && s.time.state !== 'saved'}
                <div class="flex items-center justify-between pb-2 text-sm">
                  <span class="text-red-500">The time was not saved</span>
                  <button type="button" class="text-primary-500 font-semibold px-2 py-1" disabled={busy} onclick={() => retry(s)}>Try again</button>
                </div>
              {/if}
              {#if expanded === s.id}
                <ul class="pb-2 space-y-1">
                  {#each s.entries as e (e.id)}
                    {@const line = entryLine(e)}
                    <li class="text-sm"><span class="font-semibold text-gray-800 dark:text-gray-200">{line.label}</span> <span class="text-gray-600 dark:text-gray-400">{line.text}</span></li>
                  {:else}
                    <li class="text-sm text-gray-500">No exercises recorded.</li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
        {#if history.length > shownHistory}
          <button type="button" class="w-full py-3 text-sm font-semibold text-primary-500" onclick={() => (shownHistory += 20)}>Show more</button>
        {/if}
      </section>
    {/if}
  </div>
</Layout>

<style global lang="postcss">
  .workout-layout .wk-card {
    @apply bg-white dark:bg-gray-950 rounded-xl shadow-sm px-4 py-3;
  }
  .workout-layout .wk-title {
    @apply text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-2 px-1;
  }
  .workout-layout .wk-clock {
    @apply text-5xl font-bold text-gray-900 dark:text-white pt-2;
    letter-spacing: -0.02em;
  }
  .workout-layout .wk-clock.paused {
    @apply text-gray-400 dark:text-gray-500;
  }
  .workout-layout .wk-btn {
    @apply px-6 py-2 rounded-full font-semibold bg-gray-200 text-gray-900 dark:bg-gray-800 dark:text-white;
    min-height: 44px;
    min-width: 110px;
  }
  .workout-layout .wk-primary {
    @apply bg-primary-500 text-white;
  }
  .workout-layout .wk-start {
    @apply w-20 h-20 rounded-full bg-primary-500 text-white inline-flex items-center justify-center shadow-lg;
  }
  .workout-layout .wk-exercise {
    @apply flex items-center space-x-2 rounded-xl bg-white dark:bg-gray-950 px-3 py-2 shadow-sm text-left;
    min-height: 52px;
  }
  .workout-layout .wk-new {
    @apply justify-center font-semibold text-primary-500 border border-dashed border-primary-300 dark:border-gray-600 bg-transparent shadow-none;
  }
  .workout-layout .wk-select {
    @apply rounded-xl px-3 py-2 bg-white dark:bg-gray-900 text-gray-900 dark:text-white border border-gray-300 dark:border-gray-700;
    min-height: 44px;
  }
</style>
