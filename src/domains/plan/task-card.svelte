<svelte:options runes={true} />

<script lang="ts">
  /**
   * One one-time task, in the Anytime row or on the timeline. It looks like a planned
   * activity (plan-card.svelte) without a repeat line: the task text with Nomie's chips,
   * or a tracker task's tracker (name, emoji and colour read from the tracker).
   * - open, today: a round button finishes it (Done; a tracker task: its input);
   * - overdue (open, from an earlier day): red outline and "from Thu", with Today and ✗;
   * - finished: muted, ✓ (done) or ✗ (didn't do).
   * The rest of the card opens the task's menu.
   * Its look: a text task's own emoji and colour (chosen like a tracker's); without one,
   * the first #tracker's in its text, else its initials, as Nomie shows a tracker
   * without an emoji. Nothing on the left looks like a button (round = Done, right).
   */
  import type TrackerClass from '../../modules/tracker/TrackerClass'
  import Avatar from '../../components/avatar/avatar.svelte'
  import { Lang } from '../../store/lang'
  import { tokenizeLite } from '../../modules/tokenizer/lite'
  import { formatDuration, formatTime, fromDateKey, MINUTES_IN_DAY, type DateKey } from './plan-dates'
  import { isTimed, isTrackerTask, taskEnd, type PlanTask } from './plan-tasks'

  const {
    task,
    tracker,
    today,
    use24 = true,
    saving = false,
    compact = false,
    height = 0,
    onopen,
    ondone,
    ontoday,
    onmiss,
  } = $props<{
    task: PlanTask
    tracker?: TrackerClass // tracker task: its tracker; text task: the first tracker in its text (emoji only)
    today: DateKey
    use24?: boolean
    saving?: boolean
    compact?: boolean // side by side on the timeline
    height?: number // on the timeline; 0 = its own height (Anytime row)
    onopen: () => void
    ondone: () => void
    ontoday: () => void
    onmiss: () => void
  }>()

  const trackerTask = $derived(isTrackerTask(task))
  const state = $derived(task.result ? task.result.kind : task.on < today ? 'overdue' : 'open')
  const ownLook = $derived(!isTrackerTask(task) && !!task.emoji)
  const color = $derived((!isTrackerTask(task) && task.color) || tracker?.color || 'rgb(var(--nomie-primary-500))')
  const title = $derived(trackerTask ? tracker?.label || `#${task.trackerTag}` : task.text || '')
  const words = $derived(trackerTask ? [] : tokenizeLite(task.text || ''))

  const clock = (ms: number) => {
    const d = new Date(ms)
    return formatTime(d.getHours() * 60 + d.getMinutes(), use24)
  }
  const dayLabel = (key: DateKey) => {
    const d = fromDateKey(key)
    const ageDays = Math.round((fromDateKey(today).getTime() - d.getTime()) / 86400000)
    return ageDays <= 6
      ? d.toLocaleDateString(undefined, { weekday: 'short' })
      : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  }
  const when = $derived(
    isTimed(task)
      ? `${formatTime(task.start as number, use24)}–${formatTime(taskEnd(task), use24)}${taskEnd(task) > MINUTES_IN_DAY ? ' +1' : ''}`
      : Lang.t('plan.anytime', 'Anytime')
  )
  const meta = $derived.by(() => {
    const parts: string[] = []
    if (state === 'overdue') parts.push(`${Lang.t('plan.from', 'from')} ${dayLabel(task.on)}`)
    else if (!compact) parts.push(isTimed(task) && !compact ? `${when} · ${formatDuration(task.duration || 30)}` : when)
    else parts.push(isTimed(task) ? formatTime(task.start as number, use24) : when)
    if (task.delays && !compact) parts.push(`${Lang.t('plan.delayed', 'delayed')} ${task.delays}×`)
    return parts.join(' · ')
  })
  const status = $derived(
    task.result
      ? task.result.kind === 'done'
        ? `${Lang.t('plan.done-at', 'Done at')} ${clock(task.result.at)}`
        : `${Lang.t('plan.didnt-do', "Didn't do")} · ${clock(task.result.at)}`
      : ''
  )
  const canFinish = $derived(state === 'open' && task.on === today)
</script>

<div
  class="task-card {state} {compact ? 'compact' : ''} {height ? 'timed' : ''}"
  style="--task-color:{color}; {height ? `height:${height - 4}px` : ''}"
  data-task-id={task.id}
  data-task-state={state}
>
  <button type="button" class="task-card-body" onclick={onopen} aria-label="{title}, {meta}{status ? `, ${status}` : ''}">
    {#if !compact}
      {#if ownLook}
        <Avatar size={30} emoji={task.emoji} label={title} className="flex-shrink-0" />
      {:else if tracker}
        <Avatar size={30} emoji={tracker.emoji} src={tracker.avatar} label={tracker.label} color={tracker.color} className="flex-shrink-0" />
      {:else}
        <!-- primary-700: white initials stay readable (4.5:1) in Light and Dark -->
        <Avatar size={30} label={(task.text || '').replace(/[#@+^]/g, '') || '?'} color={task.color || 'rgb(var(--nomie-primary-700))'} className="flex-shrink-0" />
      {/if}
    {/if}
    <span class="min-w-0 flex-grow text-left">
      <span class="task-card-title">
        {#if trackerTask}
          {title}
        {:else}
          {#each words as w}
            {#if w.type === 'line-break'}{' '}{:else if w.type === 'tracker' || w.type === 'person' || w.type === 'context' || w.type === 'pointer'}<span class="task-token">{w.raw}</span>{' '}{:else}{w.raw}{' '}{/if}
          {/each}
        {/if}
      </span>
      <span class="task-card-meta">{meta}</span>
      {#if status && !compact}
        <span class="task-card-status">{status}</span>
      {/if}
    </span>
  </button>

  {#if state === 'done'}
    <span class="task-badge done" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </span>
  {:else if state === 'missed'}
    <span class="task-badge missed" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg>
    </span>
  {:else if state === 'overdue'}
    <span class="task-overdue-actions">
      <button type="button" class="task-act task-today" disabled={saving} onclick={ontoday} aria-label="{Lang.t('plan.back-today', 'Put back on today')}: {title}">
        {Lang.t('general.today', 'Today')}
      </button>
      <button type="button" class="task-act task-miss" disabled={saving} onclick={onmiss} aria-label="{Lang.t('plan.didnt-do', "Didn't do")}: {title}">
        {#if saving}
          <span class="plan-spinner"></span>
        {:else}
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg>
        {/if}
      </button>
    </span>
  {:else if canFinish}
    <button
      type="button"
      class="task-act task-done"
      disabled={saving}
      onclick={ondone}
      aria-label="{trackerTask ? Lang.t('plan.record', 'Record') : Lang.t('plan.done', 'Done')}: {title}"
    >
      {#if saving}
        <span class="plan-spinner"></span>
      {:else if trackerTask && tracker?.type !== 'tick'}
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
      {/if}
    </button>
  {/if}
</div>

<style global lang="postcss">
  .task-card {
    @apply relative flex items-center rounded-xl overflow-hidden;
    @apply bg-white dark:bg-gray-900 shadow-sm;
    @apply border border-gray-200 dark:border-gray-700;
    border-left: 4px solid var(--task-color);
  }
  .task-card.timed {
    @apply items-start;
  }
  .task-card.overdue {
    @apply border-2 border-red-500 dark:border-red-400;
    border-left-width: 4px;
  }
  .task-card.done,
  .task-card.missed {
    @apply bg-gray-50 dark:bg-gray-900 shadow-none;
  }
  .task-card.done .task-card-title,
  .task-card.missed .task-card-title {
    @apply text-gray-600 dark:text-gray-400;
  }
  .task-card.missed .task-card-title {
    @apply line-through;
  }
  .task-card-body {
    @apply flex items-center flex-grow min-w-0 space-x-3 px-3 py-2 text-left self-stretch;
  }
  .task-card.timed .task-card-body {
    @apply items-start;
  }
  .task-card-title {
    @apply block font-semibold leading-tight text-gray-900 dark:text-white line-clamp-2;
    overflow-wrap: anywhere;
  }
  .task-token {
    @apply text-primary-700 dark:text-primary-300;
  }
  .task-card-meta {
    @apply block text-xs leading-tight mt-1 truncate text-gray-600 dark:text-gray-400;
    font-variant-numeric: tabular-nums;
  }
  .task-card.overdue .task-card-meta {
    @apply text-red-600 dark:text-red-400 font-semibold;
  }
  .task-card-status {
    @apply block text-xs leading-tight mt-1 truncate font-medium text-gray-600 dark:text-gray-400;
  }
  .task-badge,
  .task-done,
  .task-miss {
    @apply flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center;
  }
  .task-badge,
  .task-done {
    @apply mr-2;
  }
  .task-card.timed .task-badge,
  .task-card.timed .task-done,
  .task-card.timed .task-overdue-actions {
    @apply self-start mt-2;
  }
  .task-badge.done {
    @apply text-white bg-primary-500;
  }
  .task-badge.missed {
    @apply text-gray-600 bg-gray-200 dark:text-gray-300 dark:bg-gray-700;
  }
  .task-done {
    @apply border-2 text-gray-700 dark:text-gray-200;
    border-color: var(--task-color);
  }
  .task-overdue-actions {
    @apply flex items-center space-x-1 mr-2 flex-shrink-0;
  }
  .task-today {
    @apply rounded-full px-3 h-9 text-sm font-semibold text-primary-700 dark:text-primary-300 bg-gray-100 dark:bg-gray-800;
  }
  .task-miss {
    @apply w-9 h-9 text-red-600 dark:text-red-400 bg-gray-100 dark:bg-gray-800;
  }
  .task-card.compact .task-card-body {
    @apply px-2;
  }
  .task-card.compact .task-done,
  .task-card.compact .task-badge {
    @apply w-8 h-8 mr-1;
  }
  .task-card.compact .task-card-title {
    @apply text-sm;
  }
</style>
