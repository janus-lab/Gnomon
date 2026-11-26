<svelte:options runes={true} />

<script lang="ts">
  /**
   * Create or change a routine: its Timer tracker (a new one named after the routine, or an
   * existing Timer) and its exercises, in order. Name, icon and colour belong to the Timer
   * tracker (changed in the tracker editor), so they are only asked for a new one.
   */
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import Avatar from '../../components/avatar/avatar.svelte'
  import { Interact } from '../../store/interact'
  import TrackerClass from '../../modules/tracker/TrackerClass'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { openTrackableEditor } from '../trackable/trackable-editor/TrackableEditorStore'
  import { deleteRoutine, resolveRef, saveRoutine, timeTrackers } from './workout-actions'
  import { describeConfig, normalizeExerciseConfig } from './exercise-model'
  import type { TrackerRef, WorkoutRoutine } from './workout-model'

  const { id, payload } = $props<{ id: string; payload: { routine?: WorkoutRoutine; onDone: (r?: WorkoutRoutine) => void } }>()
  const routine = payload.routine

  const all = $derived($TrackerStore as any)
  const timers = $derived(timeTrackers(all))
  const exercises = $derived(Object.values(all || {}).filter((t: any) => t?.type === 'exercise') as Array<TrackerClass>)
  const currentTimer = routine ? resolveRef(routine.timer, $TrackerStore as any) : undefined

  let name = $state('')
  let emoji = $state('🏋️')
  let timerId = $state(currentTimer?.id || '')
  let chosen: Array<TrackerRef> = $state(routine ? routine.exercises.map((e) => ({ ...e })) : [])
  let saving = $state(false)
  let error: string | undefined = $state(undefined)

  const refOf = (t: TrackerClass): TrackerRef => ({ trackerId: t.id, tag: t.tag })
  const isChosen = (t: TrackerClass) => chosen.findIndex((c) => c.trackerId === t.id || c.tag === t.tag)
  const toggle = (t: TrackerClass) => {
    const i = isChosen(t)
    chosen = i > -1 ? chosen.filter((_, k) => k !== i) : [...chosen, refOf(t)]
    error = undefined
  }
  const move = (i: number, dir: number) => {
    const j = i + dir
    if (j < 0 || j >= chosen.length) return
    const next = [...chosen]
    ;[next[i], next[j]] = [next[j], next[i]]
    chosen = next
  }
  const chosenTrackers = $derived(chosen.map((c) => ({ ref: c, tracker: resolveRef(c, all) })))
  const others = $derived(exercises.filter((t) => isChosen(t) === -1).sort((a, b) => (a.label || '').localeCompare(b.label || '')))

  const newExercise = () => openTrackableEditor(new TrackerClass({ type: 'exercise', emoji: '🏋️' } as any).toTrackable())
  const editTimer = () => {
    const t = timers.find((x) => x.id === timerId)
    if (t) openTrackableEditor(t.toTrackable())
  }

  const close = (r?: WorkoutRoutine) => {
    payload.onDone(r)
    closeModal(id)
  }
  const save = async () => {
    if (!timerId && !name.trim()) return (error = 'Give the routine a name.')
    if (!chosen.length) return (error = 'Choose at least one exercise.')
    saving = true
    error = undefined
    try {
      const r = await saveRoutine({ id: routine?.id, name, emoji: [...emoji.trim()][0] ? emoji.trim() : '🏋️', timerId: timerId || undefined, exercises: chosen })
      close(r)
    } catch (e: any) {
      error = e?.message || 'Not saved'
    } finally {
      saving = false
    }
  }
  const remove = async () => {
    if (!routine) return
    const ok = await Interact.confirm('Delete this routine?', 'Its Timer and Exercise trackers, their entries and past workouts stay in Nomie.', 'Delete')
    if (!ok) return
    try {
      await deleteRoutine(routine.id)
      close(undefined)
    } catch (e: any) {
      error = e?.message || 'Not deleted'
    }
  }
</script>

<BackdropModal className="routine-editor">
  <header slot="header" class="px-4 pt-4 pb-2">
    <h2 class="text-lg font-semibold text-gray-900 dark:text-white">{routine ? 'Edit routine' : 'New routine'}</h2>
    <p class="text-xs text-gray-500 dark:text-gray-400">A routine is a Timer tracker with its exercises. Starting it times the workout live.</p>
  </header>

  <div class="px-4 pb-4 space-y-4">
    <section class="space-y-2">
      <label class="rt-label" for="routine-timer">Timer</label>
      <select id="routine-timer" class="rt-select w-full" bind:value={timerId}>
        <option value="">New Timer tracker{name.trim() ? `: ${name.trim()}` : ''}</option>
        {#each timers as t (t.id)}
          <option value={t.id}>{t.emoji || '⏱'} {t.label}</option>
        {/each}
      </select>
      {#if !timerId}
        <div class="flex items-center space-x-2">
          <input class="rt-input rt-emoji" aria-label="Icon" maxlength="4" bind:value={emoji} />
          <input class="rt-input flex-grow w-0 min-w-0" placeholder="Name, e.g. Upper body" aria-label="Routine name" bind:value={name} data-routine-name />
        </div>
      {:else}
        <button type="button" class="text-sm font-medium text-primary-500" onclick={editTimer}>Change its name, icon or colour</button>
      {/if}
    </section>

    <section>
      <div class="rt-label mb-2">Exercises, in order</div>
      {#if chosenTrackers.length}
        <ul class="rt-list divide-y divide-gray-200 dark:divide-gray-800 mb-3">
          {#each chosenTrackers as c, i (c.ref.tag)}
            <li class="flex items-center py-2 space-x-2" data-routine-exercise={c.ref.tag}>
              <span class="rt-no">{i + 1}</span>
              {#if c.tracker}<Avatar size={28} emoji={c.tracker.emoji} label={c.tracker.label} color={c.tracker.color} />{/if}
              <div class="min-w-0 flex-grow">
                <div class="font-semibold text-gray-900 dark:text-white truncate">{c.tracker?.label || `#${c.ref.tag} (deleted)`}</div>
                {#if c.tracker}<div class="text-xs text-gray-500 dark:text-gray-400 truncate">{describeConfig(normalizeExerciseConfig(c.tracker.exercise))}</div>{/if}
              </div>
              <button type="button" class="rt-icon" aria-label="Move up" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
              <button type="button" class="rt-icon" aria-label="Move down" disabled={i === chosenTrackers.length - 1} onclick={() => move(i, 1)}>↓</button>
              <button type="button" class="rt-icon" aria-label="Remove {c.tracker?.label || c.ref.tag}" onclick={() => (chosen = chosen.filter((_, k) => k !== i))}>✕</button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if others.length}
        <div class="grid grid-cols-2 gap-2">
          {#each others as t (t.tag)}
            <button type="button" class="rt-pick" onclick={() => toggle(t)} data-routine-pick={t.tag}>
              <Avatar size={24} emoji={t.emoji} label={t.label} color={t.color} />
              <span class="truncate">+ {t.label}</span>
            </button>
          {/each}
        </div>
      {/if}
      <button type="button" class="rt-new w-full mt-2" onclick={newExercise}>+ New Exercise tracker</button>
    </section>

    {#if error}<p class="text-sm text-red-500 font-medium" role="alert">{error}</p>{/if}
    {#if routine}
      <button type="button" class="text-sm font-medium text-red-500" onclick={remove}>Delete routine</button>
    {/if}
  </div>

  <footer slot="footer" class="flex items-center justify-between px-4 pt-3" style="padding-bottom: calc(12px + var(--nomie-safe-bottom, 0px))">
    <button type="button" class="px-4 py-2 text-lg font-medium text-gray-800 dark:text-gray-200" onclick={() => close(undefined)}>Cancel</button>
    <button type="button" class="px-8 py-2 rounded-full bg-primary-500 text-white text-lg font-semibold disabled:opacity-60" disabled={saving} onclick={save} data-routine-save>
      {saving ? 'Saving…' : 'Save'}
    </button>
  </footer>
</BackdropModal>

<style global lang="postcss">
  .routine-editor .rt-label {
    @apply block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400;
  }
  .routine-editor .rt-select,
  .routine-editor .rt-input {
    @apply rounded-xl px-3 py-2 bg-white dark:bg-gray-900 text-gray-900 dark:text-white border border-gray-300 dark:border-gray-700;
    min-height: 44px;
  }
  .routine-editor .rt-emoji {
    @apply text-center text-xl;
    width: 3.25rem;
  }
  .routine-editor .rt-list {
    @apply rounded-xl bg-white dark:bg-gray-900 px-3;
  }
  .routine-editor .rt-no {
    @apply w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300;
  }
  .routine-editor .rt-icon {
    @apply w-8 h-8 flex-shrink-0 rounded-full text-gray-500 dark:text-gray-400;
  }
  .routine-editor .rt-icon:disabled {
    opacity: 0.3;
  }
  .routine-editor .rt-pick {
    @apply flex items-center space-x-2 rounded-xl bg-white dark:bg-gray-900 px-3 py-2 text-left font-medium text-gray-900 dark:text-white border border-gray-200 dark:border-gray-800;
    min-height: 44px;
  }
  .routine-editor .rt-new {
    @apply rounded-xl py-2 font-semibold text-primary-500 border border-dashed border-primary-300 dark:border-gray-600;
    min-height: 44px;
  }
</style>
