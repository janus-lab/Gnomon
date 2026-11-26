<svelte:options runes={true} />

<script lang="ts">
  /**
   * Workout: routines (a Timer tracker + its exercises), start one or a quick workout,
   * elapsed time (from the stored start, refreshed once a second while visible), the
   * routine's exercises to log (the normal exercise logger, offered for this workout),
   * pause/resume, finish (the time is recorded on the routine's Timer), history.
   */
  import { secondClock } from '../../modules/clock/clock'
  import { RunningTimers } from '../tracker/TrackerStore'
  import dayjs from 'dayjs'
  import { onMount } from 'svelte'
  import Layout from '../layout/layout.svelte'
  import Spinner, { PAGE_LOADER_DELAY } from '../../components/spinner/spinner.svelte'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import Avatar from '../../components/avatar/avatar.svelte'
  import IonIcon from '../../components/icon/ion-icon.svelte'
  import { ChevronDownOutline, ChevronForwardOutline } from '../../components/icon/nicons'
  import { showToast } from '../../components/toast/ToastStore'
  import { Interact } from '../../store/interact'
  import TrackerClass from '../../modules/tracker/TrackerClass'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { TrackableStore } from '../trackable/TrackableStore'
  import { onTrackerTap } from '../tracker/input/TrackerInputStore'
  import { openTrackableEditor } from '../trackable/trackable-editor/TrackableEditorStore'
  import { openModal } from '../../components/backdrop/BackdropStore2'
  import RoutineEditor from './routine-editor.svelte'
  import { ExerciseStore, loadExercise, readLogAt } from './ExerciseStore'
  import { activeSession, elapsedMs, isPaused, lastRoutineSession, pastSessions, routineList, type WorkoutRoutine, type WorkoutSession } from './workout-model'
  import {
    discardActiveWorkout,
    finishActiveWorkout,
    linkTimeTracker,
    pauseActiveWorkout,
    recordWorkoutTime,
    resolveRef,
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
  const routines = $derived(routineList(file))
  const routine = $derived(active?.routineId ? file.routines[active.routineId] : undefined)
  // The Timer this workout runs on (routine's, or the quick workout's Time tracker)
  const activeTimer = $derived(active?.timer ? resolveRef(active.timer, $TrackerStore as any) : undefined)
  const routineExercises = $derived(
    (routine?.exercises || []).map((ref) => ({ ref, tracker: resolveRef(ref, $TrackerStore as any) })).filter((x) => x.tracker && x.tracker.type === 'exercise')
  )
  const otherExercises = $derived(exercises.filter((t) => !routineExercises.some((r) => r.tracker?.tag === t.tag)))
  let showOthers = $state(false)
  const timerOf = (r: WorkoutRoutine) => resolveRef(r.timer, $TrackerStore as any)
  // What starting the routine will list: its exercises that still exist as Exercise trackers
  const exerciseCount = (r: WorkoutRoutine) => r.exercises.filter((ref) => resolveRef(ref, $TrackerStore as any)?.type === 'exercise').length
  const sessionName = (s: WorkoutSession) => {
    const r = s.routineId ? file.routines[s.routineId] : undefined
    const t = r ? timerOf(r) : s.timer ? resolveRef(s.timer, $TrackerStore as any) : undefined
    return r ? t?.label || 'Routine (deleted Timer)' : s.routineId ? 'Deleted routine' : 'Quick workout'
  }
  // The latest entry of an exercise in the running workout ("done" in the routine list)
  const doneIn = (s: WorkoutSession, t: any) => [...s.entries].reverse().find((e) => e.trackerId === t.id || logs[e.id]?.exercise?.tag === t.tag)

  onMount(() => {
    loadExercise()
      .then(() => settlePendingTimes())
      .catch(() => undefined)
  })
  // Nomie's shared clock (modules/clock/clock.ts): once a second while the screen is on and
  // something here is running (the workout, or a routine's Timer); otherwise still
  const needsClock = $derived(!!active || $RunningTimers.length > 0)
  $effect(() => {
    if (!needsClock) return
    return secondClock.subscribe((t) => (now = t))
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

  const start = (routineId?: string) => run(() => startActiveWorkout(routineId))
  const editRoutine = (r?: WorkoutRoutine) =>
    openModal({
      id: `routine-editor-${r?.id || 'new'}`,
      component: RoutineEditor,
      componentProps: { payload: { routine: r, onDone: () => undefined } },
      position: window.document.body.clientWidth > 500 ? 'center' : 'bottom',
    } as any)
  const runningFor = (t: any) => (t?.started ? Math.max(0, (Number(t.timeTracked) || 0) + (now - t.started) / 1000) : 0)
  const togglePause = () => run(() => (paused ? resumeActiveWorkout() : pauseActiveWorkout()))
  const finish = () =>
    run(async () => {
      if (!active) return
      const n = active.entries.length
      const ok = await Interact.confirm(
        'Finish the workout?',
        `${formatClock(elapsedMs(active, Date.now()) / 1000)} · ${n} ${n === 1 ? 'exercise' : 'exercises'}${activeTimer || (!active.timer && linked) ? ` · the time is recorded in ${(activeTimer || linked)?.label}` : ''}`,
        'Finish'
      )
      if (!ok) return
      const timerLabel = (activeTimer || linked)?.label
      const r = await finishActiveWorkout()
      const mins = Math.round(elapsedMs(r.session, Date.now()) / 60000)
      const extra =
        r.time === 'saved'
          ? ` · time saved in ${timerLabel || 'your Timer'}`
          : r.time === 'failed'
            ? ' · the time could not be saved (Try again below)'
            : r.time === 'missing-tracker'
              ? ' · its Timer tracker no longer exists, so no time was recorded'
              : ''
      showToast({ message: `Workout finished · ${mins} min${extra}`, ...(r.time === 'saved' || r.time === 'not-linked' ? {} : { timeout: 5000 }) })
    })
  const discard = () =>
    run(async () => {
      const ok = await Interact.confirm('Discard this workout?', 'Its timer is reset and no time is recorded. Exercises you recorded stay in Nomie.', 'Discard')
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
  <!-- Section header like Nomie's (Goals): title in the middle -->
  <header slot="header" class="workout-header">
    <ToolbarGrid>
      <div class="min-w-0 text-center">
        <h1 class="ntitle truncate">Workout</h1>
        <p class="text-xs text-gray-500 dark:text-gray-400 truncate">{active ? `Started ${dayjs(active.startedAt).format('HH:mm')}` : 'Group exercises and time them'}</p>
      </div>
    </ToolbarGrid>
  </header>

  <div class="workout-body px-3 pt-3 pb-10 space-y-4">
    {#if $ExerciseStore.status === 'error'}
      <div class="wk-card" role="alert">
        <p class="font-semibold text-gray-900 dark:text-white">Workouts could not be loaded</p>
        <p class="text-sm text-gray-600 dark:text-gray-400 mt-1">{$ExerciseStore.error}</p>
      </div>
    {:else if $ExerciseStore.status !== 'ready'}
      <!-- Like the other sections: nothing for a quick load, Nomie's loader if it is slow -->
      <div class="flex justify-center py-10"><Spinner size={32} delay={PAGE_LOADER_DELAY} /></div>
    {:else if active}
      <section class="wk-card text-center" style={activeTimer?.color ? `--wk-accent: ${activeTimer.color}` : ''}>
        <div class="flex items-center justify-center space-x-2 pt-1">
          {#if activeTimer}<Avatar size={26} emoji={activeTimer.emoji} label={activeTimer.label} color={activeTimer.color} />{/if}
          <span class="font-semibold text-gray-900 dark:text-white" data-workout-name>{sessionName(active)}</span>
        </div>
        <div class="wk-clock tabular-nums {paused ? 'paused' : ''}" aria-live="off" data-workout-clock>{formatClock(elapsedMs(active, now) / 1000)}</div>
        <div class="text-sm text-gray-500 dark:text-gray-400 mb-3">
          {paused ? 'Paused' : 'Running'} · {active.entries.length} {active.entries.length === 1 ? 'exercise' : 'exercises'}{activeTimer ? ` · on ${activeTimer.label}` : ''}
        </div>
        <div class="flex justify-center space-x-3">
          <button type="button" class="wk-btn" disabled={busy} onclick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
          <button type="button" class="wk-btn wk-primary" disabled={busy} onclick={finish}>Finish</button>
        </div>
      </section>

      {#if routineExercises.length}
        <section>
          <h2 class="wk-title">{sessionName(active)}</h2>
          <ul class="wk-card divide-y divide-gray-200 dark:divide-gray-800 py-0">
            {#each routineExercises as x, i (x.ref.tag)}
              {@const done = doneIn(active, x.tracker)}
              <li>
                <button type="button" class="w-full flex items-center space-x-3 py-2 text-left" onclick={() => addExercise(x.tracker)} data-routine-step={x.ref.tag}>
                  <span class="wk-step {done ? 'done' : ''}" aria-hidden="true">{done ? '✓' : i + 1}</span>
                  <Avatar size={30} emoji={x.tracker.emoji} label={x.tracker.label} color={x.tracker.color} />
                  <span class="min-w-0 flex-grow">
                    <span class="block font-semibold text-gray-900 dark:text-white truncate">{x.tracker.label}</span>
                    <span class="block text-sm text-gray-600 dark:text-gray-400 truncate">{done ? entryLine(done).text : 'Tap to log'}</span>
                  </span>
                  <span class="text-primary-500 font-semibold text-sm">{done ? 'Again' : 'Log'}</span>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <section>
        {#if routineExercises.length}
          <button type="button" class="wk-title wk-toggle flex items-center space-x-1" onclick={() => (showOthers = !showOthers)} aria-expanded={showOthers}>
            <IonIcon icon={showOthers ? ChevronDownOutline : ChevronForwardOutline} size={14} />
            <span>Another exercise</span>
          </button>
        {:else}
          <h2 class="wk-title">Add an exercise</h2>
        {/if}
        {#if !routineExercises.length || showOthers}
          {#if otherExercises.length}
            <div class="grid grid-cols-2 gap-2">
              {#each otherExercises as t (t.tag)}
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
          <p class="text-sm text-gray-500 dark:text-gray-400 px-1">Tap an exercise. Its sets start from your last session.</p>
        {/if}
      </section>
      <div class="text-center">
        <button type="button" class="text-sm font-medium text-gray-500 dark:text-gray-400 py-2 px-4" disabled={busy} onclick={discard}>Discard workout</button>
      </div>
    {:else}
      <section>
        <h2 class="wk-title">Routines</h2>
        <div class="space-y-2">
          {#each routines as r (r.id)}
            {@const t = timerOf(r)}
            {@const last = lastRoutineSession(file, r.id)}
            <div class="wk-card wk-routine flex items-center space-x-3" data-routine={r.id}>
              <button type="button" class="flex items-center space-x-3 min-w-0 flex-grow text-left" onclick={() => editRoutine(r)} aria-label="Edit {t?.label || 'routine'}">
                {#if t}<Avatar size={40} emoji={t.emoji} src={t.avatar} label={t.label} color={t.color} />{/if}
                <span class="min-w-0">
                  <span class="block font-semibold text-gray-900 dark:text-white truncate">{t?.label || 'Routine (its Timer was deleted)'}</span>
                  <span class="block text-sm text-gray-500 dark:text-gray-400 truncate">
                    {#if t?.started}
                      <span class="text-primary-600 dark:text-primary-300 font-semibold tabular-nums">Timer running {formatClock(runningFor(t))}</span>
                    {:else}
                      {exerciseCount(r)} {exerciseCount(r) === 1 ? 'exercise' : 'exercises'}{last ? ` · last ${dayjs(last.endedAt).format('ddd D MMM')}` : ''}
                    {/if}
                  </span>
                </span>
                <!-- Tapping the name opens the routine's settings (like a list row's ›) -->
                <span class="flex-grow"></span>
                <IonIcon icon={ChevronForwardOutline} size={18} className="text-gray-400 dark:text-gray-500 flex-shrink-0" />
              </button>
              <button type="button" class="wk-play" disabled={busy || $ExerciseStore.status !== 'ready'} onclick={() => start(r.id)} aria-label="Start {t?.label || 'routine'}" data-routine-start={r.id}>
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>
              </button>
            </div>
          {/each}
          <button type="button" class="wk-exercise wk-new w-full" onclick={() => editRoutine()} data-routine-new>+ New routine</button>
        </div>
      </section>

      <section class="wk-card">
        <div class="flex items-center space-x-3">
          <div class="min-w-0 flex-grow">
            <div class="font-semibold text-gray-900 dark:text-white">Quick workout</div>
            <p class="text-xs text-gray-500 dark:text-gray-400">Any exercises, no routine. The timer keeps running when Nomie is closed.</p>
          </div>
          <button type="button" class="wk-play" disabled={busy || $ExerciseStore.status !== 'ready'} onclick={() => start()} aria-label="Start a workout">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>
          </button>
        </div>
        {#if timers.length}
          <label class="block text-xs text-gray-500 dark:text-gray-400 mt-3 mb-1" for="wk-quick-timer">Time it on a Timer tracker (optional)</label>
          <select
            id="wk-quick-timer"
            class="wk-select w-full"
            aria-label="Time tracker for workout durations"
            value={linked?.id || ''}
            onchange={(e) => run(() => linkTimeTracker((e.target as HTMLSelectElement).value || undefined))}
          >
            <option value="">No timer</option>
            {#each timers as t (t.id)}
              <option value={t.id}>{t.emoji || '⏲'} {t.label}</option>
            {/each}
          </select>
          {#if file.settings.timeTrackerId && !linked}
            <p class="text-xs text-red-500 mt-1">The chosen Timer tracker no longer exists; nothing is recorded.</p>
          {/if}
        {/if}
      </section>
    {/if}

    {#if history.length}
      <section>
        <h2 class="wk-title">Past workouts</h2>
        <ul class="wk-card divide-y divide-gray-200 dark:divide-gray-800 py-0">
          {#each history.slice(0, shownHistory) as s (s.id)}
            <li data-workout-session={s.id}>
              <button type="button" class="w-full flex items-center justify-between py-3 text-left" onclick={() => (expanded = expanded === s.id ? undefined : s.id)} aria-expanded={expanded === s.id}>
                <span>
                  <span class="block font-semibold text-gray-900 dark:text-white">{sessionName(s)}</span>
                  <span class="block text-sm text-gray-500 dark:text-gray-400">{dayjs(s.startedAt).format('ddd D MMM, HH:mm')} · {s.entries.length} {s.entries.length === 1 ? 'exercise' : 'exercises'}</span>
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
  /* Same surface as Nomie's List cards (bg-white / dark:bg-gray-900, shadow-md) */
  .workout-layout .wk-card {
    @apply bg-white dark:bg-gray-900 rounded-xl shadow-md px-4 py-3;
  }
  .workout-layout .wk-toggle {
    min-height: 40px;
    @apply mb-0;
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
  .workout-layout .wk-play {
    @apply w-12 h-12 flex-shrink-0 rounded-full bg-primary-500 text-white inline-flex items-center justify-center shadow;
  }
  .workout-layout .wk-step {
    @apply w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300;
  }
  .workout-layout .wk-step.done {
    @apply bg-primary-500 text-white;
  }
  .workout-layout .wk-exercise {
    @apply flex items-center space-x-2 rounded-xl bg-white dark:bg-gray-900 px-3 py-2 shadow-md text-left;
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
