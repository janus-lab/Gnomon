<svelte:options runes={true} />

<script lang="ts">
  // import type { TrackableUsage } from '../../../usage/trackable-usage.class'
  // import type { Trackable } from '../../../trackable/Trackable.class'
  import type { WidgetClass } from '../widget-class'

  // let _elCalendar

  const { widget = $bindable(), trackable = $bindable(undefined), usage = $bindable(undefined) } = $props()
  // export let trackable: Trackable
  // export let usage: TrackableUsage

  let streakCount = $state<number>(0)

  // function countDays(): number {
  //   let count = 0
  //   return count
  // }

  async function main() {
    // let days = 0
    // let count = 0
    // Old widget data only (not offered in the widget editor). Its stats are not
    // computed any more; without this check it threw on every dashboard load.
    const streakData: any = widget?.stats?._stats?.getStreakData?.()
    streakCount = streakData?.streak || 0
  }

  $effect(() => {
    main()
  })
</script>

{#if widget && widget.token.type == 'tracker'}
  <div class="calendar-wrapper">{streakCount}</div>
{:else}Streaks currently only support Trackers{/if}

<style>
  .calendar-wrapper {
    max-width: 120px;
    min-height: 200px;
  }
</style>
