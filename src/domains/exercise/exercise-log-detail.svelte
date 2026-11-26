<svelte:options runes={true} />

<script lang="ts">
  /** Timeline: the sets of an exercise entry, under its note; tap "Change" to edit them */
  import { TrackerStore } from '../tracker/TrackerStore'
  import { editExerciseLog } from './exercise-actions'
  import { entryTotals, formatClock, formatNumber, formatSet, readEntry } from './exercise-model'

  // onchangesets: a screen that edits the entry itself (the log editor) handles the button
  const { log, onchangesets = undefined } = $props<{ log: any; onchangesets?: () => void }>()
  const entry = $derived(readEntry(log?.exercise))
  const totals = $derived(entry ? entryTotals(entry) : undefined)
  const facts = $derived(
    [
      totals?.volume ? `${formatNumber(totals.volume, 1)} ${entry?.units.weight} volume` : '',
      totals?.pace ? `${formatClock(totals.pace)} /${entry?.units.distance}` : '',
      entry?.workout ? 'Workout' : '',
    ].filter(Boolean)
  )
</script>

{#if entry && entry.items.length}
  <div class="ex-detail" data-exercise-log={log._id}>
    <div class="flex flex-wrap gap-1">
      {#each entry.items as set, i (i)}
        <span class="ex-detail-set">
          {#if entry.sets}<span class="ex-detail-no">{i + 1}</span>{/if}{formatSet(set, entry.measures, entry.units)}
        </span>
      {/each}
    </div>
    <div class="flex items-center justify-between mt-1 text-xs text-gray-500 dark:text-gray-400">
      <span>{facts.join(' · ')}</span>
      <button type="button" class="ex-detail-edit text-primary-500 font-semibold px-2 py-1 -mr-2" onclick={() => (onchangesets ? onchangesets() : editExerciseLog(log, $TrackerStore))}>Change sets</button>
    </div>
  </div>
{/if}

<style global lang="postcss">
  .ex-detail-set {
    @apply inline-flex items-center rounded-full px-2 py-0.5 text-sm font-semibold tabular-nums;
    @apply bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200;
  }
  .ex-detail-no {
    @apply text-xs font-bold text-gray-400 dark:text-gray-500 mr-1;
  }
</style>
