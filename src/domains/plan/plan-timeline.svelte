<svelte:options runes={true} />

<script lang="ts">
  /**
   * The day as a vertical timeline (layout in plan-layout.ts):
   * time labels on the left, cards at their times, overlapping cards side by
   * side, free time as compact rows with its length, and on today a line at the
   * current time (it ignores touches, so cards under it stay usable).
   */
  import type TrackerClass from '../../modules/tracker/TrackerClass'
  import PlanCard from './plan-card.svelte'
  import TaskCard from './task-card.svelte'
  import type { PlanTask } from './plan-tasks'
  import { layoutDay } from './plan-layout'
  import { formatDuration, formatTime, MINUTES_IN_DAY } from './plan-dates'
  import type { PlanOccurrence } from './plan-schedule'
  import { resolveTracker, trackerForTask, type TrackerIndex } from './plan-trackers'

  let {
    occurrences,
    index,
    isToday,
    nowMinutes,
    use24 = true,
    recording = {},
    onopen,
    onrecord,
    onfree,
    today = '',
    taskActions = undefined,
    nowLine = $bindable(),
  } = $props<{
    occurrences: Array<PlanOccurrence>
    index: TrackerIndex
    isToday: boolean
    nowMinutes: number
    use24?: boolean
    recording?: Record<string, true>
    onopen: (occ: PlanOccurrence, tracker: TrackerClass | undefined) => void
    onrecord: (occ: PlanOccurrence, tracker: TrackerClass | undefined) => void
    onfree: (start: number, minutes: number) => void
    today?: string
    /** Timed one-time tasks (items whose occ.task is set): their card's actions */
    taskActions?: { open: (t: PlanTask, tracker?: TrackerClass) => void; done: (t: PlanTask, tracker?: TrackerClass) => void; today: (t: PlanTask) => void; miss: (t: PlanTask, tracker?: TrackerClass) => void }
    nowLine?: HTMLElement
  }>()

  const GUTTER = 54
  const layout = $derived(layoutDay(occurrences))
  const trackers = $derived(new Map(occurrences.map((o) => [o.key, (o as any).task ? trackerForTask((o as any).task, index) : resolveTracker(o, index)])))

  // One label per distinct start time, skipping labels that would touch the previous one
  const labels = $derived.by(() => {
    const points = [
      ...layout.items.map((it) => ({ minutes: it.occ.start, top: it.top, strong: true })),
      ...layout.gaps.map((g) => ({ minutes: g.start, top: g.top, strong: false })),
    ].sort((a, b) => a.top - b.top || (a.strong ? -1 : 1))
    const out: Array<{ minutes: number; top: number; strong: boolean }> = []
    let last = -100
    for (const p of points) {
      if (p.top - last < 16) continue
      out.push(p)
      last = p.top
    }
    return out
  })
  const nowTop = $derived(isToday ? layout.yOf(Math.min(nowMinutes, layout.dayEnd)) : -1)
  const label = (m: number) => `${formatTime(m, use24)}${m >= MINUTES_IN_DAY ? ' +1' : ''}`
</script>

<div class="plan-timeline" style="height:{layout.height + 8}px; --gutter:{GUTTER}px">
  <div class="plan-rail" aria-hidden="true"></div>

  {#each labels as l (l.top + ':' + l.minutes)}
    <div class="plan-time-label {l.strong ? 'strong' : ''}" style="top:{l.top}px" aria-hidden="true">{label(l.minutes)}</div>
  {/each}

  {#each layout.gaps as gap (gap.start)}
    <button
      type="button"
      class="plan-free"
      style="top:{gap.top + 2}px; height:{gap.height - 4}px"
      onclick={() => onfree(gap.start, gap.end - gap.start)}
      aria-label="Free {label(gap.start)} to {label(gap.end)}, {formatDuration(gap.end - gap.start)}. Plan something here"
    >
      <span class="plan-free-text">
        {gap.start === 0 && gap.end < MINUTES_IN_DAY ? `Free until ${label(gap.end)}` : gap.end >= layout.dayEnd ? `Free until midnight` : 'Free'}
        · {formatDuration(gap.end - gap.start)}
      </span>
      <span class="plan-free-add" aria-hidden="true">+</span>
    </button>
  {/each}

  {#each layout.items as item (item.occ.key)}
    {@const tracker = trackers.get(item.occ.key)}
    <div
      class="plan-item"
      style="top:{item.top + 2}px; height:{item.height}px; left:calc(var(--gutter) + (100% - var(--gutter)) * {item.lane / item.lanes}); width:calc((100% - var(--gutter)) / {item.lanes} - 4px)"
    >
      {#if (item.occ as any).task && taskActions}
        {@const t = (item.occ as any).task}
        <TaskCard
          task={t}
          {tracker}
          {today}
          {use24}
          height={item.height}
          compact={item.lanes >= 2}
          saving={!!recording[item.occ.key]}
          onopen={() => taskActions.open(t, tracker)}
          ondone={() => taskActions.done(t, tracker)}
          ontoday={() => taskActions.today(t)}
          onmiss={() => taskActions.miss(t, tracker)}
        />
      {:else}
        <PlanCard
          occ={item.occ}
          {tracker}
          height={item.height}
          compact={item.lanes >= 2}
          narrow={item.lanes >= 3}
          {isToday}
          {use24}
          {nowMinutes}
          saving={!!recording[item.occ.key]}
          onopen={() => onopen(item.occ, tracker)}
          onrecord={() => onrecord(item.occ, tracker)}
        />
      {/if}
    </div>
  {/each}

  {#if nowTop >= 0}
    <div class="plan-now" style="top:{nowTop}px" bind:this={nowLine} aria-label="Now {label(nowMinutes)}">
      <span class="plan-now-time">{label(nowMinutes)}</span>
      <span class="plan-now-dot"></span>
      <span class="plan-now-line"></span>
    </div>
  {/if}
</div>

<style global lang="postcss">
  .plan-timeline {
    @apply relative w-full;
  }
  .plan-rail {
    @apply absolute top-0 bottom-0 bg-gray-300 dark:bg-gray-700;
    left: calc(var(--gutter) - 8px);
    width: 2px;
  }
  .plan-time-label {
    @apply absolute left-0 text-right text-xs text-gray-500 dark:text-gray-400;
    width: calc(var(--gutter) - 14px);
    transform: translateY(-1px);
    font-variant-numeric: tabular-nums;
  }
  .plan-time-label.strong {
    @apply font-semibold text-gray-800 dark:text-gray-200;
  }
  .plan-free {
    @apply absolute right-0 flex items-center justify-between rounded-xl px-3;
    @apply border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400;
    left: var(--gutter);
    right: 4px;
  }
  .plan-free:active {
    @apply bg-gray-200 dark:bg-gray-700;
  }
  .plan-free-text {
    @apply text-xs font-medium truncate;
  }
  .plan-free-add {
    @apply text-lg leading-none text-primary-500 ml-2;
  }
  .plan-item {
    @apply absolute;
  }
  .plan-now {
    @apply absolute left-0 right-0 flex items-center z-30;
    height: 0;
    pointer-events: none;
  }
  .plan-now-time {
    @apply text-white bg-primary-500 rounded-full font-semibold text-center;
    /* follows the text-size setting (was a fixed 10px) */
    font-size: 0.625rem;
    line-height: 16px;
    width: calc(var(--gutter) - 12px);
    font-variant-numeric: tabular-nums;
  }
  .plan-now-dot {
    @apply rounded-full bg-primary-500 flex-shrink-0;
    width: 10px;
    height: 10px;
    margin-left: -1px;
    box-shadow: 0 0 0 3px rgba(var(--nomie-primary-500), 0.25);
  }
  .plan-now-line {
    @apply flex-grow bg-primary-500;
    height: 2px;
  }
</style>
