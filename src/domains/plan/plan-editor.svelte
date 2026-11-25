<svelte:options runes={true} />

<script lang="ts">
  /**
   * Create a planned activity, change its schedule, or change one day only.
   * The tracker is chosen from the existing trackers; nothing of it is copied.
   */
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import Avatar from '../../components/avatar/avatar.svelte'
  import { Lang } from '../../store/lang'
  import { Prefs } from '../preferences/Preferences'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { selectTrackable } from '../trackable/trackable-selector/TrackableSelectorStore'
  import { PlanStore } from './PlanStore'
  import { DAYS, describeDays, hasDay, dayBit, occurrencesOn, validateSchedule, MIN_DURATION, MAX_DURATION } from './plan-schedule'
  import type { PlanTrackerRef } from './plan-schedule'
  import { formatDuration, formatTime, fromDateKey, parseTime, toTimeInput, MINUTES_IN_DAY } from './plan-dates'
  import { resolveTracker, trackerIndex } from './plan-trackers'

  import type { PlanEditorPayload } from './plan-actions'

  const { id, payload } = $props<{ id: string; payload: PlanEditorPayload }>()

  const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
  const DURATION_CHIPS = [15, 30, 45, 60, 90, 120, 180]

  const init = payload.initial || {}
  let tracker: PlanTrackerRef | undefined = $state(init.tracker)
  let start: number = $state(Number.isFinite(init.start) ? (init.start as number) : nextQuarter())
  let duration: number = $state(init.duration || 30)
  let days: number = $state(init.days ?? dayBit(fromDateKey(payload.date).getDay()))
  let saving = $state(false)
  let error: string | undefined = $state(undefined)

  function nextQuarter() {
    const now = new Date()
    return Math.min(MINUTES_IN_DAY - 15, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15)
  }

  const weekOrder = $derived($Prefs.weekStarts === 'monday' ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6])
  const use24 = $derived(!!$Prefs.use24hour)
  const index = $derived(trackerIndex($TrackerStore))
  const resolved = $derived(tracker ? resolveTracker({ trackerId: tracker.id, trackerTag: tracker.tag }, index) : undefined)
  const preset = $derived(days === DAYS.every ? 'every' : days === DAYS.weekdays ? 'weekdays' : days === DAYS.weekends ? 'weekends' : 'custom')
  const end = $derived(start + duration)
  const hours = $derived(Math.floor(duration / 60))
  const minutes = $derived(duration % 60)

  const title = $derived(
    payload.mode === 'create'
      ? Lang.t('plan.new-activity', 'Plan an activity')
      : payload.mode === 'schedule'
        ? Lang.t('plan.edit-schedule', 'Change the schedule')
        : `${fromDateKey(payload.date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })} only`
  )

  // Other activities on this day that this one would overlap. Shown, never moved.
  const overlaps = $derived.by(() => {
    const plan = $PlanStore.plan
    return occurrencesOn(plan, payload.date)
      .filter((o) => o.activityId !== payload.activityId)
      .filter((o) => o.start < end && o.end > start)
      .map((o) => {
        const t = resolveTracker(o, index)
        return `${t?.label || o.trackerTag} ${formatTime(o.start, use24)}–${formatTime(o.end, use24)}`
      })
  })

  async function chooseTracker() {
    const picked = await selectTrackable('tracker')
    if (picked && picked.tracker) {
      tracker = { id: picked.tracker.id, tag: picked.tracker.tag }
      error = undefined
    }
  }

  function setStart(value: string) {
    const parsed = parseTime(value)
    if (parsed !== undefined) start = parsed
  }
  function nudge(by: number) {
    start = Math.min(MINUTES_IN_DAY - 5, Math.max(0, start + by))
  }
  function setHours(h: number) {
    duration = Math.min(MAX_DURATION, Math.max(MIN_DURATION, (Number.isFinite(h) ? h : 0) * 60 + minutes))
  }
  function setMinutes(m: number) {
    duration = Math.min(MAX_DURATION, Math.max(MIN_DURATION, hours * 60 + (Number.isFinite(m) ? m : 0)))
  }
  function setPreset(p: 'every' | 'weekdays' | 'weekends' | 'custom') {
    if (p === 'custom') return
    days = DAYS[p]
  }
  function toggleDay(w: number) {
    days = hasDay(days, w) ? days & ~dayBit(w) : days | dayBit(w)
  }

  async function save() {
    if (saving) return
    const values = { tracker: tracker as PlanTrackerRef, start, duration, days: payload.mode === 'day' ? DAYS.every : days }
    error = validateSchedule(values)
    if (error) return
    saving = true
    try {
      await payload.onSave(values)
      closeModal(id)
    } catch (e: any) {
      error = e?.message || `${e}`
    } finally {
      saving = false
    }
  }
</script>

<BackdropModal className="plan-editor">
  <header slot="header" class="px-4 pt-4 pb-2 text-center">
    <h2 class="text-lg font-semibold text-gray-900 dark:text-white leading-tight">{title}</h2>
    {#if payload.mode === 'day'}
      <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">
        {Lang.t('plan.day-only-hint', 'The schedule stays as it is on other days.')}
      </p>
    {/if}
  </header>

  <div class="px-4 pb-2 space-y-4">
    <!-- Tracker -->
    <section>
      <div class="plan-label">{Lang.t('plan.tracker', 'Tracker')}</div>
      {#if payload.mode === 'day'}
        <div class="plan-field flex items-center space-x-3">
          {#if resolved}
            <Avatar size={32} emoji={resolved.emoji} src={resolved.avatar} label={resolved.label} color={resolved.color} />
            <span class="font-medium text-gray-900 dark:text-white truncate">{resolved.label}</span>
          {:else}
            <span class="text-gray-500">#{tracker?.tag}</span>
          {/if}
        </div>
      {:else}
        <button type="button" class="plan-field w-full flex items-center space-x-3 text-left" onclick={chooseTracker}>
          {#if resolved}
            <Avatar size={32} emoji={resolved.emoji} src={resolved.avatar} label={resolved.label} color={resolved.color} />
            <span class="font-medium text-gray-900 dark:text-white truncate flex-grow">{resolved.label}</span>
            <span class="text-sm text-primary-500 flex-shrink-0">{Lang.t('general.change', 'Change')}</span>
          {:else}
            <span class="w-8 h-8 rounded-full border-2 border-dashed border-gray-400 flex-shrink-0"></span>
            <span class="text-primary-500 font-medium flex-grow">
              {tracker ? `#${tracker.tag} ${Lang.t('plan.unavailable-short', '(unavailable)')}` : Lang.t('plan.choose-tracker', 'Choose a tracker')}
            </span>
          {/if}
        </button>
      {/if}
    </section>

    <!-- Start -->
    <section>
      <div class="plan-label">{Lang.t('plan.starts', 'Starts at')}</div>
      <div class="flex items-center space-x-2">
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
    </section>

    <!-- Duration -->
    <section>
      <div class="plan-label flex justify-between">
        <span>{Lang.t('plan.duration', 'Duration')}</span>
        <span class="normal-case font-normal text-gray-500">
          {formatDuration(duration)} · {Lang.t('plan.ends', 'ends')} {formatTime(end, use24)}{end > MINUTES_IN_DAY ? ' +1' : ''}
        </span>
      </div>
      <div class="flex flex-wrap gap-2 mb-2">
        {#each DURATION_CHIPS as chip}
          <button type="button" class="plan-chip {duration === chip ? 'selected' : ''}" onclick={() => (duration = chip)}>
            {formatDuration(chip)}
          </button>
        {/each}
      </div>
      <div class="flex items-center space-x-2">
        <label class="plan-field flex items-center flex-1">
          <input
            type="number"
            inputmode="numeric"
            min="0"
            max="24"
            class="w-full bg-transparent text-right outline-none"
            value={hours}
            onchange={(e) => setHours(parseInt((e.target as HTMLInputElement).value, 10))}
            aria-label="Hours"
          />
          <span class="ml-2 text-gray-500">h</span>
        </label>
        <label class="plan-field flex items-center flex-1">
          <input
            type="number"
            inputmode="numeric"
            min="0"
            max="55"
            step="5"
            class="w-full bg-transparent text-right outline-none"
            value={minutes}
            onchange={(e) => setMinutes(parseInt((e.target as HTMLInputElement).value, 10))}
            aria-label="Minutes"
          />
          <span class="ml-2 text-gray-500">min</span>
        </label>
      </div>
    </section>

    <!-- Days -->
    {#if payload.mode !== 'day'}
      <section>
        <div class="plan-label flex justify-between">
          <span>{Lang.t('plan.repeats', 'Repeats')}</span>
          <span class="normal-case font-normal text-gray-500">{describeDays(days, WEEKDAY_SHORT, $Prefs.weekStarts)}</span>
        </div>
        <div class="grid grid-cols-4 gap-1 p-1 rounded-xl bg-gray-200 dark:bg-gray-900 mb-2" role="radiogroup" aria-label="Repeat preset">
          {#each [['every', 'Every day'], ['weekdays', 'Mon–Fri'], ['weekends', 'Weekends'], ['custom', 'Custom']] as [key, label]}
            <button
              type="button"
              role="radio"
              aria-checked={preset === key}
              class="plan-segment {preset === key ? 'selected' : ''}"
              onclick={() => setPreset(key as any)}>{label}</button
            >
          {/each}
        </div>
        <div class="flex justify-between">
          {#each weekOrder as w}
            <button
              type="button"
              class="plan-daydot {hasDay(days, w) ? 'on' : ''}"
              aria-pressed={hasDay(days, w)}
              aria-label={WEEKDAY_SHORT[w]}
              onclick={() => toggleDay(w)}>{WEEKDAY_LETTER[w]}</button
            >
          {/each}
        </div>
      </section>
    {/if}

    {#if overlaps.length}
      <p class="text-xs text-gray-600 dark:text-gray-400 leading-snug">
        {Lang.t('plan.overlaps', 'Overlaps')}: {overlaps.join(', ')}. {Lang.t('plan.overlaps-ok', 'Both stay at their times.')}
      </p>
    {/if}
    {#if error}
      <p class="text-sm text-red-500 font-medium" role="alert">{error}</p>
    {/if}
  </div>

  <footer slot="footer" class="flex items-center justify-between px-4 pt-3" style="padding-bottom: calc(12px + var(--nomie-safe-bottom, 0px))">
    <button type="button" class="px-4 py-2 text-lg font-medium text-gray-800 dark:text-gray-200" onclick={() => closeModal(id)}>
      {Lang.t('general.cancel', 'Cancel')}
    </button>
    <button
      type="button"
      class="px-8 py-2 rounded-full bg-primary-500 text-white text-lg font-semibold disabled:opacity-60"
      disabled={saving}
      onclick={save}>{saving ? Lang.t('general.saving', 'Saving…') : Lang.t('general.save', 'Save')}</button
    >
  </footer>
</BackdropModal>

<style global lang="postcss">
  .plan-editor .plan-label {
    @apply text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1;
  }
  .plan-editor .plan-field {
    @apply rounded-xl px-3 py-2 bg-white dark:bg-gray-900 text-gray-900 dark:text-white;
    @apply border border-gray-300 dark:border-gray-700;
    min-height: 44px;
  }
  .plan-editor .plan-time {
    @apply text-xl font-semibold;
  }
  .plan-editor .plan-chip {
    @apply rounded-full px-3 py-1 text-sm font-medium;
    @apply bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700;
    min-height: 36px;
  }
  .plan-editor .plan-chip.selected {
    @apply bg-primary-500 border-primary-500 text-white;
  }
  .plan-editor .plan-segment {
    @apply rounded-lg py-1 text-sm font-medium text-gray-700 dark:text-gray-300;
    min-height: 34px;
  }
  .plan-editor .plan-segment.selected {
    @apply bg-white dark:bg-black text-primary-500 shadow;
  }
  .plan-editor .plan-daydot {
    @apply w-10 h-10 rounded-full font-semibold text-sm;
    @apply bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-700;
  }
  .plan-editor .plan-daydot.on {
    @apply bg-primary-500 border-primary-500 text-white;
  }
</style>
