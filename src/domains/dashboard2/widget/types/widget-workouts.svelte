<svelte:options runes={true} />

<script lang="ts">
  /**
   * Workouts in the widget's time frame (all, or one routine): how many, total and average
   * time, and a bar per day (per week for a year), drawn by the normal bar chart widget.
   */
  import WidgetBarChart from './widget-bar-chart.svelte'
  import { WidgetClass } from '../widget-class'
  import { formatClock } from '../../../exercise/exercise-model'

  const { widget, usage = undefined } = $props()

  const count = $derived(usage?.values?.length || 0)
  const total = $derived(usage ? usage.values.reduce((a: number, b: number) => a + (b || 0), 0) : 0)
  const hm = (sec: number) => {
    const m = Math.round(sec / 60)
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`
  }
  // The bar chart widget draws a 'barchart' widget; same time frame and size
  const chartWidget = $derived(new WidgetClass({ ...widget, type: 'barchart' }))
</script>

<div class="widget-workouts flex flex-col h-full w-full" data-widget-workouts>
  <div class="flex items-baseline justify-around px-2 pt-1 text-center">
    <div>
      <div class="text-2xl font-bold leading-tight text-gray-900 dark:text-white tabular-nums">{count}</div>
      <div class="text-xs text-gray-500 dark:text-gray-400">{count === 1 ? 'workout' : 'workouts'}</div>
    </div>
    {#if count}
      <div>
        <div class="text-lg font-semibold leading-tight text-gray-900 dark:text-white tabular-nums">{hm(total)}</div>
        <div class="text-xs text-gray-500 dark:text-gray-400">total</div>
      </div>
      {#if widget.size !== 'sm'}
        <div>
          <div class="text-lg font-semibold leading-tight text-gray-900 dark:text-white tabular-nums">{formatClock(Math.round(total / count))}</div>
          <div class="text-xs text-gray-500 dark:text-gray-400">average</div>
        </div>
      {/if}
    {/if}
  </div>
  {#if usage && widget.size !== 'sm'}
    <div class="flex-grow min-h-0 pt-1">
      <WidgetBarChart widget={chartWidget} trackable={usage.trackable} {usage} />
    </div>
  {:else if !count}
    <div class="text-xs text-gray-400 dark:text-gray-500 text-center pb-3">None in this period</div>
  {/if}
</div>
