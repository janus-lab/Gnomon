<svelte:options runes={true} />

<script lang="ts">
  /**
   * Plan → "My Day": the selected day's planned activities on a timeline.
   * The plan is loaded once; changing days only filters what is in memory.
   */
  import { everyWhileVisible } from '../../modules/clock/clock'
  import { onDestroy, onMount, tick } from 'svelte'
  import Layout from '../layout/layout.svelte'
  import Spinner, { PAGE_LOADER_DELAY } from '../../components/spinner/spinner.svelte'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import Button from '../../components/button/button.svelte'
  import IonIcon from '../../components/icon/ion-icon.svelte'
  import Empty from '../../components/empty/empty.svelte'
  import PlanOutline from '../../n-icons/PlanOutline.svelte'
  import { AddIcon } from '../../components/icon/nicons'
  import { Lang } from '../../store/lang'
  import { Prefs } from '../preferences/Preferences'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { TrackableStore } from '../trackable/TrackableStore'
  import { PlanStore, loadPlan } from './PlanStore'
  import { PlanRecording } from './plan-record'
  import { occurrencesOn, isUsableActivity } from './plan-schedule'
  import { addDays, fromDateKey, minutesOfDay, todayKey, MINUTES_IN_DAY, type DateKey } from './plan-dates'
  import { trackerIndex, trackerForTask } from './plan-trackers'
  import { createActivity, openOccurrenceMenu, recordFromPlan } from './plan-actions'
  import { allTasks, hasTasksOn, taskOccurrence, tasksOnDay, type PlanTask } from './plan-tasks'
  import { refreshPlanToday } from './plan-task-store'
  import { askWhatToPlan, backToToday, createTask, didntDo, finishTask, openTaskMenu } from './plan-task-actions'
  import TaskCard from './task-card.svelte'
  import PlanDayStrip from './plan-day-strip.svelte'
  import PlanTimeline from './plan-timeline.svelte'
  import { daySwipe } from './plan-day-swipe'

  let today: DateKey = $state(todayKey())
  let selected: DateKey = $state(todayKey())
  let nowMinutes = $state(minutesOfDay(new Date()))
  let nowLine: HTMLElement | undefined = $state(undefined)
  let timer: (() => void) | undefined

  const plan = $derived($PlanStore.plan)
  const index = $derived(trackerIndex($TrackerStore))
  const activities = $derived(occurrencesOn(plan, selected))
  // One-time tasks: the day's Anytime row (today: earlier open tasks first) and timed ones
  const day = $derived(tasksOnDay(plan, selected, today))
  const anytime = $derived([...day.overdue, ...day.anytime])
  const occurrences = $derived([...activities, ...day.timed.map(taskOccurrence)])
  const hasAny = $derived(Object.values(plan.activities || {}).some(isUsableActivity) || allTasks(plan).length > 0)
  const trackables = $derived($TrackableStore.trackables)
  const taskActions = {
    open: (t: PlanTask, tracker?: any) => openTaskMenu(t, tracker, trackables, today),
    done: (t: PlanTask, tracker?: any) => finishTask(t, tracker, trackables),
    today: (t: PlanTask) => backToToday(t),
    miss: (t: PlanTask, tracker?: any) => didntDo(t, tracker),
  }
  const addToPlan = (initial: { start?: number; duration?: number } = {}) =>
    askWhatToPlan(
      () => createActivity(selected, initial),
      () => createTask(selected, initial)
    )
  const isToday = $derived(selected === today)
  const use24 = $derived(!!$Prefs.use24hour)
  const selectedDate = $derived(fromDateKey(selected))
  const title = $derived(isToday ? Lang.t('plan.my-day', 'My Day') : selectedDate.toLocaleDateString(undefined, { weekday: 'long' }))
  const subtitle = $derived(selectedDate.toLocaleDateString(undefined, { weekday: isToday ? 'long' : undefined, day: 'numeric', month: 'long' }))

  /** The clock: once per 30 s while visible; also notices midnight */
  const refreshClock = () => {
    const now = new Date()
    const key = todayKey(now)
    refreshPlanToday(now)
    if (key !== today) {
      if (selected === today) selected = key
      today = key
    }
    nowMinutes = minutesOfDay(now)
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refreshClock()
  }

  const scrollToNow = async (smooth = false) => {
    await tick()
    if (nowLine) nowLine.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }

  const goToday = () => {
    refreshClock()
    selected = today
    scrollToNow(true)
  }

  const select = (date: DateKey) => {
    selected = date
    if (date === today) scrollToNow()
  }

  /** A swipe on the day: the day before or after (the strip follows into other weeks) */
  const stepDay = async (step: -1 | 1) => {
    select(addDays(selected, step))
    await tick()
  }

  const planFree = (start: number, minutes: number) => {
    let at = start === 0 ? Math.max(0, start + minutes - 60) : start
    if (isToday && nowMinutes > at && nowMinutes < start + minutes) at = Math.ceil(nowMinutes / 15) * 15
    at = Math.min(MINUTES_IN_DAY - 5, Math.round(at / 5) * 5)
    addToPlan({ start: at, duration: Math.max(5, Math.min(60, start + minutes - at)) })
  }

  onMount(() => {
    loadPlan()
      .then(() => scrollToNow())
      .catch(() => {})
    // Every 30 s while on screen; asleep while the screen is off (modules/clock/clock.ts)
    timer = everyWhileVisible(refreshClock, 30000)
    document.addEventListener('visibilitychange', onVisibility)
  })
  onDestroy(() => {
    timer?.()
    document.removeEventListener('visibilitychange', onVisibility)
  })
</script>

<Layout pageTitle={Lang.t('tabs.plan', 'Plan')} className="plan-layout bg-gray-100 dark:bg-gray-800">
  <!-- Section header like Nomie's (Goals): + on the left, title in the middle, a text button on the right -->
  <header slot="header" class="plan-header">
    <ToolbarGrid>
      <div slot="left">
        <Button
          primary
          clear
          icon
          className="plan-new-btn"
          ariaLabel={Lang.t('plan.add-what', 'Add to Plan')}
          disabled={$PlanStore.status === 'error'}
          on:click={() => addToPlan()}
        >
          <IonIcon icon={AddIcon} size={32} />
        </Button>
      </div>
      <div class="min-w-0 text-center">
        <h1 class="ntitle truncate">{title}</h1>
        <p class="text-xs text-gray-500 dark:text-gray-400 truncate">{subtitle}</p>
      </div>
      <div slot="right">
        {#if !isToday}
          <Button clear primary className="plan-today-btn" on:click={goToday}>{Lang.t('general.today', 'Today')}</Button>
        {:else if occurrences.length}
          <Button clear primary className="plan-today-btn" ariaLabel="Show the current time" on:click={() => scrollToNow(true)}>
            {Lang.t('plan.now', 'Now')}
          </Button>
        {/if}
      </div>
    </ToolbarGrid>
    <div class="pb-2">
      <PlanDayStrip
        {selected}
        {today}
        weekStarts={$Prefs.weekStarts}
        planned={(d) => occurrencesOn(plan, d).length > 0 || hasTasksOn(plan, d)}
        onselect={select}
      />
    </div>
  </header>

  <div class="plan-body px-3 pt-3 pb-8" use:daySwipe={{ onstep: stepDay, surface: '.layout-frame' }}>
    {#if $PlanStore.status === 'error'}
      <div class="plan-empty" role="alert">
        <p class="font-semibold text-gray-900 dark:text-white">{Lang.t('plan.load-error-title', 'The plan could not be loaded')}</p>
        <p class="text-sm text-gray-600 dark:text-gray-400 mt-1">{$PlanStore.error}</p>
        <button type="button" class="plan-head-btn mt-3" onclick={() => loadPlan(true).catch(() => {})}>{Lang.t('general.try-again', 'Try again')}</button>
      </div>
    {:else if $PlanStore.status !== 'ready'}
      <div class="flex justify-center py-10"><Spinner size={32} delay={PAGE_LOADER_DELAY} /></div>
    {:else if !occurrences.length && !anytime.length}
      <!-- Nomie's empty state (components/empty), like Goals: the section's icon, a title,
           a line of text and a clear button -->
      {#if hasAny}
        <Empty
          icon={PlanOutline}
          title="{Lang.t('plan.nothing-on', 'Nothing planned for')} {selectedDate.toLocaleDateString(undefined, { weekday: 'long' })}"
          description={Lang.t('plan.free-day', 'The whole day is free.')}
        >
          <Button on:click={() => addToPlan()} className="mt-2" clear primary>{Lang.t('plan.add-something', 'Add to Plan')} →</Button>
        </Empty>
      {:else}
        <Empty
          icon={PlanOutline}
          title={Lang.t('plan.empty-title', 'Plan your day')}
          description={Lang.t('plan.empty-text-tasks', 'Tasks for one day, and your trackers on the days they repeat. Finish them from here: each becomes an entry in your timeline.')}
        >
          <Button on:click={() => addToPlan()} className="mt-2" clear primary>{Lang.t('plan.add-something', 'Add to Plan')} →</Button>
        </Empty>
      {/if}
    {:else}
      {#if anytime.length}
        <section class="plan-anytime" aria-label={Lang.t('plan.anytime', 'Anytime')}>
          <h2 class="plan-anytime-title">{Lang.t('plan.anytime', 'Anytime')}</h2>
          <div class="space-y-2">
            {#each anytime as t (t.id)}
              {@const tracker = trackerForTask(t, index)}
              <TaskCard
                task={t}
                {tracker}
                {today}
                {use24}
                saving={!!$PlanRecording[`task:${t.id}`]}
                onopen={() => taskActions.open(t, tracker)}
                ondone={() => taskActions.done(t, tracker)}
                ontoday={() => taskActions.today(t)}
                onmiss={() => taskActions.miss(t, tracker)}
              />
            {/each}
          </div>
        </section>
      {/if}
      <PlanTimeline
        {occurrences}
        {today}
        {taskActions}
        {index}
        {isToday}
        {nowMinutes}
        {use24}
        recording={$PlanRecording}
        bind:nowLine
        onopen={(occ, tracker) => openOccurrenceMenu(occ, tracker, $TrackableStore.trackables)}
        onrecord={(occ, tracker) => recordFromPlan(occ, tracker, $TrackableStore.trackables)}
        onfree={planFree}
      />
    {/if}
  </div>
</Layout>

<style global lang="postcss">
  /* The router focuses the heading after navigation (for screen readers); no ring for that */
  .plan-header h1:focus {
    outline: none;
  }
  .plan-head-btn {
    @apply px-3 py-1 rounded-full text-sm font-semibold;
    @apply bg-white dark:bg-gray-900 text-primary-500 shadow-sm;
    min-height: 32px;
  }
  .plan-empty {
    @apply mx-auto max-w-md text-center rounded-2xl p-6 mt-6;
    @apply bg-white dark:bg-gray-900 shadow-sm;
  }
  .plan-anytime {
    @apply mb-4;
  }
  .plan-anytime-title {
    @apply text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400 mb-2 ml-1;
  }
  .plan-body {
    @apply mx-auto w-full;
    max-width: 720px;
  }
  .plan-layout #nomie-main {
    /* the day sliding out never adds a sideways scroll; clip (not hidden) keeps main from
       becoming a scroll container, which would stop the swipe's touch-action */
    overflow-x: clip;
  }
</style>
