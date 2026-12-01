<svelte:options runes={true} />

<script lang="ts">
  /** The week of the selected day: weekday, date, a dot on days with a plan */
  import { fromDateKey, stepWeek, weekOf, type DateKey } from './plan-dates'

  const { selected, today, weekStarts = 'sunday', planned = () => false, onselect } = $props<{
    selected: DateKey
    today: DateKey
    weekStarts?: 'sunday' | 'monday'
    planned?: (date: DateKey) => boolean // the day has at least one activity
    onselect: (date: DateKey) => void
  }>()

  const week = $derived(weekOf(selected, weekStarts))
  const fmt = (d: DateKey, opts: Intl.DateTimeFormatOptions) => fromDateKey(d).toLocaleDateString(undefined, opts)
</script>

<div class="plan-strip" role="tablist" aria-label="Day">
  <button type="button" class="plan-strip-arrow" aria-label="Previous week" onclick={() => onselect(stepWeek(selected, -1, weekStarts))}>
    <svg viewBox="0 0 24 24" width="18" height="18"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
  {#each week as day (day)}
    <button
      type="button"
      role="tab"
      aria-selected={day === selected}
      aria-label={fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}
      class="plan-strip-day {day === selected ? 'selected' : ''} {day === today ? 'today' : ''}"
      onclick={() => onselect(day)}
    >
      <span class="plan-strip-wd">{fmt(day, { weekday: 'short' })}</span>
      <span class="plan-strip-date">{fromDateKey(day).getDate()}</span>
      <span class="plan-strip-dot {planned(day) ? 'on' : ''}"></span>
    </button>
  {/each}
  <button type="button" class="plan-strip-arrow" aria-label="Next week" onclick={() => onselect(stepWeek(selected, 1, weekStarts))}>
    <svg viewBox="0 0 24 24" width="18" height="18"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
</div>

<style global lang="postcss">
  .plan-strip {
    @apply flex items-stretch justify-between w-full px-1;
  }
  .plan-strip-arrow {
    @apply flex items-center justify-center text-gray-500 dark:text-gray-400 flex-shrink-0;
    width: 32px;
    min-height: 40px;
  }
  .plan-strip-day {
    @apply flex flex-col items-center justify-center flex-1 rounded-2xl py-1 mx-px;
    @apply text-gray-700 dark:text-gray-300;
    min-width: 0;
    min-height: 58px;
    transition: background-color 0.15s ease;
  }
  .plan-strip-wd {
    @apply text-xs uppercase tracking-wide;
    /* follows the text-size setting (was a fixed 10px) */
    font-size: 0.625rem;
  }
  .plan-strip-date {
    @apply text-lg font-semibold leading-tight;
    font-variant-numeric: tabular-nums;
  }
  .plan-strip-day.today .plan-strip-date,
  .plan-strip-day.today .plan-strip-wd {
    @apply text-primary-500;
  }
  .plan-strip-day.selected {
    @apply bg-primary-700 text-white shadow-md;
  }
  .plan-strip-day.selected .plan-strip-date,
  .plan-strip-day.selected .plan-strip-wd {
    @apply text-white;
  }
  .plan-strip-dot {
    @apply rounded-full mt-1;
    width: 5px;
    height: 5px;
  }
  .plan-strip-dot.on {
    @apply bg-gray-400 dark:bg-gray-500;
  }
  .plan-strip-day.selected .plan-strip-dot.on {
    @apply bg-white;
  }
</style>
