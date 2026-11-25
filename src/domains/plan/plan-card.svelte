<svelte:options runes={true} />

<script lang="ts">
  /**
   * One planned activity. Name, emoji and colour come from the tracker itself.
   * The round button on the right records it with the tracker's own input
   * (today only); the rest of the card opens its options.
   */
  import type TrackerClass from '../../modules/tracker/TrackerClass'
  import Avatar from '../../components/avatar/avatar.svelte'
  import { formatDuration, formatTime, MINUTES_IN_DAY } from './plan-dates'
  import type { PlanOccurrence } from './plan-schedule'
  import { recordHint } from './plan-record'
  import { contrast, hexToRgb } from '../theme/color-math'

  const {
    occ,
    tracker,
    height,
    compact = false,
    narrow = false,
    isToday = false,
    saving = false,
    use24 = true,
    nowMinutes = 0,
    onopen,
    onrecord,
  } = $props<{
    occ: PlanOccurrence
    tracker: TrackerClass | undefined
    height: number
    compact?: boolean // side by side with another card: no avatar
    narrow?: boolean // three or more side by side: time only
    isToday?: boolean
    saving?: boolean
    use24?: boolean
    nowMinutes?: number
    onopen: () => void
    onrecord: () => void
  }>()

  const color = $derived(tracker?.color || '#9ca3af')
  // Text on a tracker-coloured circle: white unless the tracker colour is light
  const onColor = $derived.by(() => {
    try {
      return contrast(hexToRgb(color), [255, 255, 255]) >= 2.6 ? '#ffffff' : '#111827'
    } catch (e) {
      return '#ffffff'
    }
  })
  const running = $derived(!!(tracker && tracker.type === 'timer' && tracker.started))
  const runningFor = $derived(running ? Math.max(0, Math.floor((Date.now() - (tracker?.started as number)) / 60000 + (tracker?.timeTracked || 0) / 60)) : 0)
  const isNow = $derived(isToday && nowMinutes >= occ.start && nowMinutes < occ.end)
  const when = $derived(
    `${formatTime(occ.start, use24)}–${formatTime(occ.end, use24)}${occ.end > MINUTES_IN_DAY ? ' +1' : ''}`
  )
  const doneAt = $derived(occ.done ? formatTime(new Date(occ.done.at).getHours() * 60 + new Date(occ.done.at).getMinutes(), use24) : '')
  const tall = $derived(height >= 84)
  // nowMinutes is read so the running time refreshes with the clock
  const status = $derived.by(() => {
    void nowMinutes
    if (!tracker) return 'Tracker unavailable'
    if (occ.done) return `Done at ${doneAt}`
    if (running) return `Timer running · ${formatDuration(runningFor)}`
    return ''
  })
  const actionLabel = $derived(!tracker ? '' : running ? `Stop ${tracker.label}` : `Record ${tracker.label}`)
</script>

<div
  class="plan-card {occ.done ? 'done' : ''} {tracker ? '' : 'missing'} {isNow ? 'now' : ''} {compact ? 'compact' : ''}"
  style="--tracker-color:{color}; --tracker-on:{onColor}; height:{height - 4}px"
  data-plan-key={occ.key}
>
  <button type="button" class="plan-card-body" onclick={onopen} aria-label="{tracker?.label || occ.trackerTag}, {when}{status ? `, ${status}` : ''}">
    {#if tracker && !compact}
      <Avatar size={tall ? 36 : 30} emoji={tracker.emoji} src={tracker.avatar} label={tracker.label} color={tracker.color} className="flex-shrink-0" />
    {/if}
    <span class="min-w-0 flex-grow text-left">
      <span class="plan-card-title">{tracker ? tracker.label : `#${occ.trackerTag}`}</span>
      <span class="plan-card-meta">
        {narrow ? formatTime(occ.start, use24) : when}{compact ? '' : ` · ${formatDuration(occ.duration)}`}{occ.changed && !compact ? ' · changed' : ''}
      </span>
      {#if status && (tall || !compact)}
        <span class="plan-card-status">{status}</span>
      {/if}
    </span>
  </button>

  {#if tracker && occ.done}
    <span class="plan-card-check" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </span>
  {:else if tracker && isToday}
    <button
      type="button"
      class="plan-card-action {running ? 'running' : ''}"
      aria-label={actionLabel}
      title={recordHint(tracker)}
      disabled={saving}
      onclick={onrecord}
    >
      {#if saving}
        <span class="plan-spinner"></span>
      {:else if tracker.type === 'timer'}
        {#if running}
          <svg viewBox="0 0 24 24" width="16" height="16"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
        {:else}
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>
        {/if}
      {:else if tracker.type === 'tick'}
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
      {/if}
    </button>
  {/if}
</div>

<style global lang="postcss">
  .plan-card {
    @apply relative flex items-stretch rounded-xl overflow-hidden;
    @apply bg-white dark:bg-gray-900 shadow-sm;
    @apply border border-gray-200 dark:border-gray-700;
    border-left: 4px solid var(--tracker-color);
    background-image: linear-gradient(90deg, color-mix(in srgb, var(--tracker-color) 12%, transparent), transparent 70%);
  }
  .plan-card.now {
    @apply shadow-md;
    @apply border-primary-500;
    border-left-color: var(--tracker-color);
  }
  .plan-card.done {
    @apply bg-gray-50 dark:bg-gray-900;
    background-image: none;
  }
  .plan-card.done .plan-card-title {
    @apply text-gray-600 dark:text-gray-400;
  }
  .plan-card.missing {
    @apply border-dashed bg-gray-100 dark:bg-gray-800;
    border-left-style: dashed;
    background-image: none;
  }
  .plan-card-body {
    @apply flex items-start flex-grow min-w-0 space-x-3 px-3 py-2 text-left;
  }
  .plan-card-title {
    @apply block font-semibold leading-tight truncate text-gray-900 dark:text-white;
  }
  .plan-card-meta {
    @apply block text-xs leading-tight mt-1 truncate text-gray-600 dark:text-gray-400;
    font-variant-numeric: tabular-nums;
  }
  .plan-card-status {
    @apply block text-xs leading-tight mt-1 truncate font-medium text-primary-600 dark:text-primary-400;
  }
  .plan-card.missing .plan-card-status {
    @apply text-gray-500;
  }
  .plan-card-action,
  .plan-card-check {
    @apply flex-shrink-0 self-start mt-2 mr-2 w-10 h-10 rounded-full flex items-center justify-center;
  }
  .plan-card.compact .plan-card-body {
    @apply px-2;
  }
  .plan-card.compact .plan-card-action,
  .plan-card.compact .plan-card-check {
    @apply w-8 h-8 mr-1;
  }
  .plan-card.compact .plan-card-title {
    @apply text-sm;
  }
  .plan-card-action {
    @apply border-2 text-gray-700 dark:text-gray-200;
    border-color: var(--tracker-color);
  }
  .plan-card-action:active {
    transform: scale(0.94);
  }
  .plan-card-action.running {
    color: var(--tracker-on);
    background-color: var(--tracker-color);
  }
  .plan-card-check {
    color: var(--tracker-on);
    background-color: var(--tracker-color);
  }
  .plan-spinner {
    @apply w-4 h-4 rounded-full border-2 border-gray-400 animate-spin;
    border-top-color: transparent;
  }
</style>
