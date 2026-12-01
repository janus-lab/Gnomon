<svelte:options runes={true} />

<script lang="ts">
  /**
   * Stats screen of an Exercise tracker: totals for the chosen period, progression per
   * session, and all-time personal records. Uses the period's logs Stats already loaded;
   * records read the logs since the tracker became an Exercise tracker (once per open).
   */
  import dayjs from 'dayjs'
  import { onMount } from 'svelte'
  import { LedgerStore } from '../ledger/LedgerStore'
  import { openLogDisplay } from '../nomie-log/log-display-modal/LogDisplayStore'
  import { get } from 'svelte/store'
  import { ExerciseStore, loadExercise, readLogAt } from './ExerciseStore'
  import NomieLog from '../nomie-log/nomie-log'
  import { formatClock, formatNumber, normalizeExerciseConfig } from './exercise-model'
  import { exerciseSessions, metricsFor, personalRecords, progression, summarize, type ExerciseMetricId, type PersonalRecord } from './exercise-stats'

  const { tracker, logs = [], start, end } = $props<{ tracker: any; logs?: Array<any>; start?: Date; end?: Date }>()

  const config = $derived(normalizeExerciseConfig(tracker?.exercise))
  const sessions = $derived(exerciseSessions(logs, tracker, config))
  const summary = $derived(summarize(sessions, config, start && end ? { start: start.getTime(), end: end.getTime() } : undefined))
  const metrics = $derived(metricsFor(config))
  let metricId: ExerciseMetricId | undefined = $state(undefined)
  const metric = $derived(metrics.find((m) => m.id === metricId) || metrics[0])
  const points = $derived(metric ? progression(sessions, metric.id) : [])

  let records: Array<PersonalRecord> | undefined = $state(undefined)
  onMount(async () => {
    try {
      await loadExercise().catch(() => undefined)
      const recentFirst = get(ExerciseStore).file.recent?.[tracker.id]?.first
      const from = Math.min(config.since ?? Infinity, recentFirst ?? Infinity)
      const startAt = Number.isFinite(from) ? dayjs(from).subtract(1, 'day') : dayjs().subtract(1, 'year')
      const all = await LedgerStore.query({ start: startAt, end: dayjs().add(1, 'day'), fresh: false, caller: 'exercise-records' })
      records = personalRecords(exerciseSessions(all, tracker, config), config)
    } catch (e) {
      records = []
    }
  })

  const openRecord = async (r: PersonalRecord) => {
    const log = await readLogAt(r.logId, r.at)
    if (log) openLogDisplay(new NomieLog(log))
  }

  // Chart geometry
  const W = 320
  const H = 140
  const PAD = { l: 8, r: 8, t: 12, b: 20 }
  const chart = $derived.by(() => {
    if (points.length === 0) return undefined
    const vals = points.map((p) => p.value)
    let lo = Math.min(...vals)
    let hi = Math.max(...vals)
    if (lo === hi) {
      lo = lo * 0.9
      hi = hi * 1.1 || 1
    }
    const t0 = points[0].at
    const t1 = points[points.length - 1].at
    const x = (t: number) => (t1 === t0 ? W / 2 : PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r))
    // Pace: lower is better, drawn the other way up so "up" always means better
    const y = (v: number) => {
      const f = (v - lo) / (hi - lo)
      return PAD.t + (metric?.lowerIsBetter ? f : 1 - f) * (H - PAD.t - PAD.b)
    }
    const pts = points.map((p) => ({ ...p, x: x(p.at), y: y(p.value) }))
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${H - PAD.b} L${pts[0].x.toFixed(1)},${H - PAD.b} Z`
    return { pts, line, area, t0, t1 }
  })
  const best = $derived(points.length ? (metric?.lowerIsBetter ? Math.min(...points.map((p) => p.value)) : Math.max(...points.map((p) => p.value))) : undefined)

  const tiles = $derived(
    [
      { label: 'Sessions', value: `${summary.sessions}`, sub: summary.perWeek !== undefined ? `${summary.perWeek} days / week` : '' },
      config.sets ? { label: 'Sets', value: `${summary.sets}` } : undefined,
      summary.reps !== undefined ? { label: 'Reps', value: formatNumber(summary.reps, 0) } : undefined,
      summary.volume !== undefined ? { label: 'Volume', value: `${formatNumber(summary.volume, 0)} ${config.weightUnit}` } : undefined,
      summary.maxWeight !== undefined ? { label: 'Top weight', value: `${formatNumber(summary.maxWeight)} ${config.weightUnit}` } : undefined,
      summary.distance !== undefined ? { label: 'Distance', value: `${formatNumber(summary.distance)} ${config.distanceUnit}` } : undefined,
      summary.duration !== undefined ? { label: 'Time', value: formatClock(summary.duration) } : undefined,
    ].filter(Boolean) as Array<{ label: string; value: string; sub?: string }>
  )
</script>

<section class="ex-stats space-y-3" data-exercise-stats>
  <div class="grid grid-cols-2 gap-2">
    {#each tiles as t (t.label)}
      <div class="ex-tile">
        <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">{t.label}</div>
        <div class="text-xl font-bold text-gray-900 dark:text-white tabular-nums truncate">{t.value}</div>
        {#if t.sub}<div class="text-xs text-gray-500 dark:text-gray-400">{t.sub}</div>{/if}
      </div>
    {/each}
  </div>

  <div class="ex-card">
    <div class="flex items-center justify-between mb-2">
      <h3 class="font-semibold text-gray-900 dark:text-white">Progress</h3>
      {#if best !== undefined && metric}<span class="text-sm text-gray-500 dark:text-gray-400">Best {metric.format(best)}</span>{/if}
    </div>
    {#if metrics.length > 1}
      <div class="flex flex-wrap gap-1 mb-2">
        {#each metrics as m (m.id)}
          <button type="button" class="ex-metric {metric?.id === m.id ? 'selected' : ''}" aria-pressed={metric?.id === m.id} onclick={() => (metricId = m.id)}>{m.label}</button>
        {/each}
      </div>
    {/if}
    {#if chart && metric}
      <svg viewBox="0 0 {W} {H}" class="w-full h-auto ex-chart" role="img" aria-label="{metric.label} per session">
        <path d={chart.area} class="ex-chart-area" />
        <path d={chart.line} class="ex-chart-line" />
        {#each chart.pts as p (p.logId)}
          <circle cx={p.x} cy={p.y} r={p.value === best ? 4.5 : 3} class={p.value === best ? 'ex-chart-best' : 'ex-chart-dot'}>
            <title>{dayjs(p.at).format('D MMM')}: {metric.format(p.value)}</title>
          </circle>
        {/each}
        <text x={PAD.l} y={H - 4} class="ex-chart-label">{dayjs(chart.t0).format('D MMM')}</text>
        <text x={W - PAD.r} y={H - 4} text-anchor="end" class="ex-chart-label">{dayjs(chart.t1).format('D MMM')}</text>
      </svg>
    {:else}
      <p class="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">No sets recorded in this period.</p>
    {/if}
  </div>

  <div class="ex-card">
    <h3 class="font-semibold text-gray-900 dark:text-white mb-1">Personal records</h3>
    {#if records === undefined}
      <div class="skeleton-item h-16 rounded-lg"></div>
    {:else if records.length === 0}
      <p class="text-sm text-gray-500 dark:text-gray-400">None yet.</p>
    {:else}
      <ul class="divide-y divide-gray-200 dark:divide-gray-800">
        {#each records as r (r.id)}
          <li>
            <button type="button" class="w-full flex items-center justify-between py-2 text-left" onclick={() => openRecord(r)}>
              <span class="text-sm text-gray-700 dark:text-gray-300">{r.label}</span>
              <span class="text-right">
                <span class="font-semibold text-gray-900 dark:text-white tabular-nums">{r.value}</span>
                <span class="block text-xs text-gray-500 dark:text-gray-400">{dayjs(r.at).format('D MMM YYYY')}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</section>

<style global lang="postcss">
  .ex-stats .ex-tile {
    @apply bg-white dark:bg-black rounded-md shadow-md px-3 py-2;
  }
  .ex-stats .ex-card {
    @apply bg-white dark:bg-black rounded-xl shadow-md p-3;
  }
  .ex-stats .ex-metric {
    @apply rounded-full px-3 py-1 text-xs font-semibold bg-gray-100 text-gray-700 dark:bg-gray-900 dark:text-gray-300;
    min-height: 30px;
  }
  .ex-stats .ex-metric.selected {
    @apply bg-primary-700 text-white;
  }
  .ex-stats .ex-chart-line {
    fill: none;
    stroke: rgb(var(--nomie-primary-500));
    stroke-width: 2.5;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .ex-stats .ex-chart-area {
    fill: rgba(var(--nomie-primary-500), 0.12);
  }
  .ex-stats .ex-chart-dot {
    fill: rgb(var(--nomie-primary-500));
  }
  .ex-stats .ex-chart-best {
    fill: rgb(var(--nomie-primary-500));
    stroke: white;
    stroke-width: 2;
  }
  .ex-stats .ex-chart-label {
    font-size: 10px;
    fill: currentColor;
    @apply text-gray-500;
  }
</style>
