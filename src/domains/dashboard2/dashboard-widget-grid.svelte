<svelte:options runes={true} />

<script lang="ts">

  import { dedupArray } from '../../utils/array/array_utils'
  import { getDateFormats, Prefs } from '../preferences/Preferences'
  import { LedgerStore } from '../ledger/LedgerStore'
  import { md5 } from '../../modules/nid/nid'
  import { tokenToTrackable } from '../../modules/tokenizer/tokenToTrackable'
  import { TrackableStore } from '../trackable/TrackableStore'
  import { TrackableUsage } from '../usage/trackable-usage.class'

  import dayjs from 'dayjs'
  import logsToTrackableUsage, { indexLogsByTag, logFilter } from '../usage/usage-utils'
  import type { DashboardClass } from './dashboard-class'
  import type { Trackable } from '../trackable/Trackable.class'
  import type { WidgetClass } from './widget/widget-class'
  import { WidgetClass } from './widget/widget-class'
  import type NLog from '../nomie-log/nomie-log'
  import WidgetDisplay from './widget/widget-display.svelte'
  import { EXERCISE_METRIC_WIDGETS } from './widget/widget-types'
  import { exerciseMetricUsage, workoutsSummary, workoutsTrackable } from '../exercise/exercise-widgets'
  import { loadExercise } from '../exercise/ExerciseStore'
  import { resolveTracker, trackerIndex } from '../plan/plan-trackers'
  import { TrackerStore } from '../tracker/TrackerStore'

  const { dashboard, showDate = false } = $props<{
    dashboard: DashboardClass
    showDate?: boolean
  }>()

  let loaded = $state(false)

  type WidgetWrapper = {
    id: string
    hash: string
    widget: WidgetClass
    usage?: TrackableUsage
    trackable: Trackable
    logs: Array<NLog>
  }

  let logs: Array<NLog> = $state([])
  let widgets: Array<WidgetWrapper> = $state([])
  let dateFormats = $state(getDateFormats())

  /**
   * Load Dashboard Usage
   * --
   * Get active Dashboard
   * Get Logs
   * Get Usage for each widget
   */
  let loadRun = 0
  const loadDashboardUsage = async () => {
    const run = ++loadRun
    loaded = false
    const trackables = $TrackableStore.trackables

    // Remove duplicates, this can happen
    // when importing dashboards over themselves
    let dashboardWidgets = dedupArray([...dashboard.widgets], 'id')

    // Set time frame
    let start = dashboard.timeframe.start
    let end = dashboard.timeframe.end.add(1, 'day') //add(1, 'day') is a fix for the extra day in the last week widget when Monday is first day of week

    // Get the Widgets
    widgets = dashboardWidgets.map((widget) => {
      let trackable: Trackable | undefined
      if (widget.token) {
        trackable = tokenToTrackable(widget.token, trackables)
      }
      return {
        hash: md5(JSON.stringify(widget)),
        id: widget.id,
        widget,
        trackable,
        usage: undefined,
        logs: [],
      }
    })

    // Get Logs
    const queried = await LedgerStore.query({ start, end, caller: 'dashboard-widget-grid' })
    if (run !== loadRun) return // a newer load started (dashboard changed meanwhile)
    logs = queried
    // Each log's trackables are read once for the whole dashboard, not once per widget
    const logsByTag = indexLogsByTag(queried)
    // Workouts widgets read exercise.json (loaded once, usually already in memory)
    let exerciseFile: any
    if (dashboardWidgets.some((w) => w.type === 'workouts')) {
      exerciseFile = await loadExercise().catch(() => undefined)
      if (run !== loadRun) return
    }

    // Loop over dashboard widgets
    let newWidgets = dashboardWidgets.map((widget, index) => {
      // Ensure widget is a WidgetClass instance
      const widgetInstance = widget instanceof WidgetClass ? widget : new WidgetClass(widget)

      // If its a widget that needs a trackable
      let hash = md5(JSON.stringify(widget))
      if (widgetInstance.token) {
        // Get the Trackable for this widget
        //console.log(widget.token)
        let trackable = tokenToTrackable(widgetInstance.token, trackables)

        // Filter out based on the time and trackable
        const filteredLogs = logFilter(logsByTag.get(trackable.tag) || [], {
          start: widgetInstance.getStartDate($Prefs.weekStarts),
          end: widgetInstance.getEndDate($Prefs.weekStarts),
        })

        // Generate Usage Map
        const usageMap = logsToTrackableUsage(filteredLogs, { trackables: trackables })
        let usage = usageMap[trackable.tag] ? new TrackableUsage(usageMap[trackable.tag]) : undefined
        // An Exercise tracker can show another measure than its note value (top weight, volume…)
        const metric = widgetInstance.data?.exerciseMetric
        if (metric && trackable?.tracker?.type === 'exercise' && EXERCISE_METRIC_WIDGETS.includes(widgetInstance.type)) {
          usage = exerciseMetricUsage(filteredLogs, trackable.tracker, metric)
        }

        return {
          id: widget.id,
          widget,
          trackable,
          usage: usage,
          logs: usage?.logs || [],
          hash,
        }
      } else {
        const filteredLogs = logFilter(queried, {
          start: widgetInstance.getStartDate($Prefs.weekStarts),
          end: widgetInstance.getEndDate($Prefs.weekStarts),
        })

        let usage: TrackableUsage | undefined = undefined
        if (widgetInstance.type === 'workouts' && exerciseFile) {
          const routine = widgetInstance.data?.routineId ? exerciseFile.routines?.[widgetInstance.data.routineId] : undefined
          const timer = routine ? resolveTracker({ trackerId: routine.timer.trackerId, trackerTag: routine.timer.tag }, trackerIndex($TrackerStore as any)) : undefined
          const summary = workoutsSummary(
            exerciseFile,
            { start: widgetInstance.getStartDate($Prefs.weekStarts).valueOf(), end: widgetInstance.getEndDate($Prefs.weekStarts).valueOf() },
            // A routine that was deleted keeps its widget on its own (past) workouts, not all of them
            {
              routineId: widgetInstance.data?.routineId || undefined,
              trackable: workoutsTrackable(timer?.label || (widgetInstance.data?.routineId ? (routine ? 'Routine' : 'Deleted routine') : 'Workouts'), timer?.color, timer?.emoji),
            }
          )
          usage = summary.usage // undefined when there were none: the widget says so
        }
        return {
          widget: widgetInstance,
          id: widgetInstance.id,
          trackable: undefined,
          usage,
          logs: filteredLogs,
          hash,
        }
      }
    })
    widgets = newWidgets
    loaded = true
  }

  $effect(() => {
    if (dashboard) {
      loadDashboardUsage()
    }
  })
</script>

<div id="widgets-frame" class={showDate ? 'bg-gray-100 pt-4 dark:bg-gray-800' : ''}>
  {#if showDate}
    <h1 class="text-lg font-bold text-center mt-2 dark:text-white">
      {dashboard.label} - {dayjs().format(dateFormats.mmm_d_yyyy)}
    </h1>
    <p class="mb-2 text-sm text-center text-primary">Nomie.app</p>
  {/if}
  <div id="widget-grid" class="grid grid-cols-2 lg:grid-cols-6 gap-2 lg:gap-4 lg:gap-6 p-2 lg:p-4 ">
    {#each widgets as widgetWrapper}
      <WidgetDisplay
        hideTools={showDate}
        bind:loaded
        widget={widgetWrapper.widget}
        trackable={widgetWrapper.trackable}
        usage={widgetWrapper.usage}
        logs={widgetWrapper.logs}
      />
    {/each}
  </div>
</div>
