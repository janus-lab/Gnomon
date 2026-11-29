<svelte:options runes={true} />

<script lang="ts">
  /**
   * Add or edit a one-time task, or pick a new day/time for one (Delay → Custom).
   * Nomie's editor frame: Cancel · title · Save at the top, no footer (CLAUDE.md I34).
   * - What: a text field in Nomie note syntax with the note box's suggestions (# @ + ^);
   *   choosing a tracker only inserts its tag (the value is known when it is done).
   *   Or "Record with a tracker…": the tracker's own input when it is done.
   * - Day: Today, Tomorrow or a date. Time: Anytime (default) or a time and duration.
   * - Edit: "Delete task" at the bottom (no record in the timeline).
   * - Look (text tasks): the square next to the text opens Nomie's emoji and colour picker,
   *   as in a tracker's editor; a new task starts with a random emoji and colour, as a new
   *   tracker does (from a pointer: the pointer's).
   */
  import { onMount } from 'svelte'
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import Avatar from '../../components/avatar/avatar.svelte'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import Button from '../../components/button/button.svelte'
  import CaptureTextarea from '../capture-log/capture-textarea.svelte'
  import { Lang } from '../../store/lang'
  import { Prefs } from '../preferences/Preferences'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { selectTrackable } from '../trackable/trackable-selector/TrackableSelectorStore'
  import { openTrackableVisuals } from '../trackable/trackable-editor/TrackableVisualStore'
  import { randomEmoji } from '../tracker/editor/TrackerEditorStore'
  import { randomColor } from '../../modules/colors/colors'
  import { MIN_DURATION, MAX_DURATION, type PlanTrackerRef } from './plan-schedule'
  import { addDays, formatDuration, formatTime, isDateKey, parseTime, toTimeInput, todayKey, MINUTES_IN_DAY, type DateKey } from './plan-dates'
  import { resolveTracker, trackerIndex } from './plan-trackers'
  import { DEFAULT_TASK_DURATION, validateTask, type TaskInput } from './plan-tasks'
  import type { TaskEditorPayload } from './plan-task-actions'

  const { id, payload } = $props<{ id: string; payload: TaskEditorPayload }>()

  const DURATION_CHIPS = [15, 30, 45, 60, 90, 120]
  const init = payload.initial || {}
  const today = todayKey()
  const textId = `task-text-${Math.random().toString(36).slice(2, 8)}`

  let text: string = $state(init.text || '')
  let tracker: PlanTrackerRef | undefined = $state(init.text ? undefined : init.tracker)
  let on: DateKey = $state(isDateKey(init.on) ? (init.on as DateKey) : today)
  let timed: boolean = $state(Number.isFinite(init.start))
  let start: number = $state(Number.isFinite(init.start) ? (init.start as number) : nextQuarter())
  let duration: number = $state(init.duration || DEFAULT_TASK_DURATION)
  let emoji: string = $state(init.emoji ?? (payload.mode === 'create' ? randomEmoji() : ''))
  let color: string = $state(init.color ?? (payload.mode === 'create' ? randomColor() : ''))
  let saving = $state(false)
  let error: string | undefined = $state(undefined)

  function nextQuarter() {
    const now = new Date()
    return Math.min(MINUTES_IN_DAY - 15, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15)
  }

  const use24 = $derived(!!$Prefs.use24hour)
  const index = $derived(trackerIndex($TrackerStore))
  const resolved = $derived(tracker ? resolveTracker({ trackerId: tracker.id, trackerTag: tracker.tag }, index) : undefined)
  const tomorrow = addDays(today, 1)
  const dayChoice = $derived(on === today ? 'today' : on === tomorrow ? 'tomorrow' : 'date')
  const title = $derived(
    payload.mode === 'create' ? Lang.t('plan.new-task', 'New Task') : payload.mode === 'edit' ? Lang.t('plan.edit-task', 'Edit Task') : Lang.t('plan.delay-to', 'Delay to…')
  )
  const values = (): TaskInput => ({
    ...(tracker && !text.trim() ? { tracker } : { text, emoji, color }),
    on,
    ...(timed ? { start, duration } : {}),
  })

  async function chooseTracker() {
    const picked = await selectTrackable('tracker')
    if (picked && picked.tracker) {
      tracker = { id: picked.tracker.id, tag: picked.tracker.tag }
      text = ''
      error = undefined
    }
  }
  async function chooseLook() {
    const visuals = await openTrackableVisuals({ tag: `task-${textId}`, label: text.trim() || '?', emoji, color } as any, { image: false })
    if (visuals) {
      if (visuals.emoji) emoji = visuals.emoji
      if (visuals.color) color = visuals.color
    }
  }

  function useText() {
    tracker = undefined
    setTimeout(() => document.getElementById(textId)?.focus(), 50)
  }
  function setStart(value: string) {
    const parsed = parseTime(value)
    if (parsed !== undefined) start = parsed
  }
  function nudge(by: number) {
    start = Math.min(MINUTES_IN_DAY - 5, Math.max(0, start + by))
  }

  async function save() {
    if (saving) return
    const v = payload.mode === 'when' ? { ...(init as TaskInput), text: init.text, tracker: init.tracker, on, ...(timed ? { start, duration } : { start: undefined, duration: undefined }) } : values()
    error = validateTask(v)
    if (error) return
    saving = true
    try {
      await payload.onSave(v)
      closeModal(id)
    } catch (e: any) {
      error = e?.message || `${e}`
    } finally {
      saving = false
    }
  }

  async function remove() {
    if (!payload.onDelete || saving) return
    saving = true
    try {
      const done = await payload.onDelete()
      if (done !== false) closeModal(id)
    } catch (e: any) {
      error = e?.message || `${e}`
    } finally {
      saving = false
    }
  }

  onMount(() => {
    // Ready to type when adding (the keyboard follows the focus where Android allows it)
    if (payload.mode === 'create' && !tracker) {
      const t = setTimeout(() => document.getElementById(textId)?.focus(), 150)
      return () => clearTimeout(t)
    }
  })
</script>

<BackdropModal className="plan-editor task-editor">
  <div slot="header" class="w-full">
    <ToolbarGrid>
      <Button slot="left" clear primary on:click={() => closeModal(id)}>{Lang.t('general.cancel', 'Cancel')}</Button>
      <h1 class="ntitle line-clamp-1">{title}</h1>
      <div slot="right">
        <Button clear primary disabled={saving} on:click={save}>{Lang.t('general.save', 'Save')}</Button>
      </div>
    </ToolbarGrid>
  </div>

  <div class="px-4 pb-4 space-y-4">
    {#if payload.mode !== 'when'}
      <section>
        <div class="plan-label">{Lang.t('plan.task', 'Task')}</div>
        {#if tracker}
          <button type="button" class="plan-field w-full flex items-center space-x-3 text-left" onclick={chooseTracker}>
            {#if resolved}
              <Avatar size={32} emoji={resolved.emoji} src={resolved.avatar} label={resolved.label} color={resolved.color} />
              <span class="font-medium text-gray-900 dark:text-white truncate flex-grow">{resolved.label}</span>
            {:else}
              <span class="text-gray-500 flex-grow">#{tracker.tag} {Lang.t('plan.unavailable-short', '(unavailable)')}</span>
            {/if}
            <span class="text-sm text-primary-500 flex-shrink-0">{Lang.t('general.change', 'Change')}</span>
          </button>
          <button type="button" class="task-link mt-2" onclick={useText}>{Lang.t('plan.write-instead', 'Write it instead')}</button>
        {:else}
          <div class="flex items-start space-x-3">
            <button
              type="button"
              class="task-look stiff"
              style={color ? `background-color:${color} !important;` : ''}
              onclick={chooseLook}
              aria-label={Lang.t('plan.task-look', 'Emoji and colour')}
            >
              <Avatar size={40} {emoji} label={text.trim().replace(/[#@+^]/g, '') || '?'} color={emoji ? undefined : color || 'rgb(var(--nomie-primary-700))'} />
            </button>
            <div class="plan-field task-text-field flex-grow min-w-0">
              <CaptureTextarea id={textId} bind:value={text} askValues={false} placeholder={Lang.t('plan.task-placeholder', 'What is there to do? #tracker @person +context ^pointer')} class="task-textarea" />
            </div>
          </div>
          <button type="button" class="task-link mt-2" onclick={chooseTracker}>{Lang.t('plan.with-tracker', 'Record with a tracker instead…')}</button>
        {/if}
      </section>
    {/if}

    <section>
      <div class="plan-label">{Lang.t('plan.day', 'Day')}</div>
      <div class="flex items-center flex-wrap gap-2">
        <button type="button" class="plan-chip {dayChoice === 'today' ? 'selected' : ''}" aria-pressed={dayChoice === 'today'} onclick={() => (on = today)}>{Lang.t('general.today', 'Today')}</button>
        <button type="button" class="plan-chip {dayChoice === 'tomorrow' ? 'selected' : ''}" aria-pressed={dayChoice === 'tomorrow'} onclick={() => (on = tomorrow)}>{Lang.t('general.tomorrow', 'Tomorrow')}</button>
        <input
          type="date"
          class="plan-field task-date flex-grow {dayChoice === 'date' ? 'selected' : ''}"
          value={on}
          onchange={(e) => {
            const v = (e.target as HTMLInputElement).value
            if (isDateKey(v)) on = v
          }}
          aria-label={Lang.t('plan.pick-day', 'Pick a day')}
        />
      </div>
    </section>

    <section>
      <div class="plan-label">{Lang.t('plan.time', 'Time')}</div>
      <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-gray-200 dark:bg-gray-900 mb-2" role="radiogroup" aria-label={Lang.t('plan.time', 'Time')}>
        <button type="button" role="radio" aria-checked={!timed} class="plan-segment {!timed ? 'selected' : ''}" onclick={() => (timed = false)}>{Lang.t('plan.anytime', 'Anytime')}</button>
        <button type="button" role="radio" aria-checked={timed} class="plan-segment {timed ? 'selected' : ''}" onclick={() => (timed = true)}>{Lang.t('plan.at-a-time', 'At a time')}</button>
      </div>
      {#if timed}
        <div class="flex items-center space-x-2 mb-2">
          <button type="button" class="plan-chip" onclick={() => nudge(-15)} aria-label="15 minutes earlier">−15</button>
          <input
            type="time"
            step="300"
            class="plan-field plan-time flex-grow text-center"
            value={toTimeInput(start)}
            onchange={(e) => setStart((e.target as HTMLInputElement).value)}
            oninput={(e) => setStart((e.target as HTMLInputElement).value)}
            aria-label="Start time"
          />
          <button type="button" class="plan-chip" onclick={() => nudge(15)} aria-label="15 minutes later">+15</button>
        </div>
        <div class="flex flex-wrap gap-2 items-center">
          {#each DURATION_CHIPS as chip}
            <button type="button" class="plan-chip {duration === chip ? 'selected' : ''}" onclick={() => (duration = Math.min(MAX_DURATION, Math.max(MIN_DURATION, chip)))}>
              {formatDuration(chip)}
            </button>
          {/each}
          <span class="text-xs text-gray-600 dark:text-gray-400">{Lang.t('plan.ends', 'ends')} {formatTime(start + duration, use24)}</span>
        </div>
      {/if}
    </section>

    {#if error}
      <p class="text-sm text-red-600 dark:text-red-400 font-medium" role="alert">{error}</p>
    {/if}

    {#if payload.mode === 'edit' && payload.onDelete}
      <button type="button" class="plan-field task-delete w-full" onclick={remove} disabled={saving}>{Lang.t('plan.delete-task', 'Delete task')}</button>
    {/if}
  </div>
</BackdropModal>

<style global lang="postcss">
  .task-editor .task-text-field {
    @apply py-1;
  }
  /* The tracker editor's visuals square (trackable-editor-modal), at the text field's size */
  .task-editor .task-look {
    @apply bg-primary-500 flex items-center justify-center flex-shrink-0 shadow-sm;
    width: 3.5rem;
    height: 3.5rem;
    border-radius: 33%;
  }
  .task-editor .task-look:active {
    opacity: 0.7;
  }
  .task-editor .task-textarea {
    @apply w-full bg-transparent outline-none text-base text-gray-900 dark:text-white;
    min-height: 2.6rem;
    resize: none;
  }
  .task-editor .task-link {
    @apply text-sm font-medium text-primary-700 dark:text-primary-300;
  }
  .task-editor .task-link:active {
    opacity: 0.6;
  }
  .task-editor .task-date {
    min-width: 9rem;
  }
  .task-editor .task-date.selected {
    @apply border-primary-500;
  }
  .task-editor .task-delete {
    @apply text-red-600 dark:text-red-400 font-semibold text-center;
  }
  .task-editor .task-delete:active {
    background-color: rgba(var(--nomie-gray-500), 0.15);
  }
</style>
