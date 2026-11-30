<svelte:options runes={true} />

<script lang="ts">
  /**
   * Quick amounts of a value tracker (spec ALSO_INCLUDE §6): named amounts shown as chips in the
   * value input, e.g. "My bowl" = 180. Stored as tracker.portions only when there is at least one.
   */
  import List from '../../../../components/list/list.svelte'
  import ListItem from '../../../../components/list-item/list-item.svelte'
  import Divider from '../../../../components/divider/divider.svelte'
  import { Lang } from '../../../../store/lang'
  import { uomSymbol } from '../../../uom/uom-utils'
  import type TrackerClass from '../../../../modules/tracker/TrackerClass'

  let { tracker } = $props<{ tracker: TrackerClass }>()

  type Row = { label: string; value: string }
  let rows: Array<Row> = $state((tracker.portions || []).map((p) => ({ label: p.label, value: `${p.value}` })))
  const unit = $derived(uomSymbol(tracker.uom))
  const num = (v: string) => (/^\s*\d+([.,]\d+)?\s*$/.test(v) ? parseFloat(v.replace(',', '.')) : NaN)

  $effect(() => {
    const valid = rows.filter((r) => r.label.trim() && Number.isFinite(num(r.value))).map((r) => ({ label: r.label.trim(), value: num(r.value) }))
    tracker.portions = valid.length ? valid : undefined
  })
</script>

<section class="portions-editor" data-portions-editor>
  <List solo>
    <ListItem bg="transparent" title={Lang.t('tracker.portions', 'Quick amounts')} />
    {#each rows as row, i}
      <Divider left={16} />
      <div class="flex items-center gap-2 px-4 py-2">
        <input
          class="flex-1 min-w-0 h-9 px-2 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          placeholder={Lang.t('tracker.portion-name', 'Name, e.g. My bowl')}
          aria-label="Name"
          bind:value={row.label}
        />
        <input
          class="w-20 h-9 px-2 rounded-md text-right bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          inputmode="decimal"
          placeholder="180"
          aria-label="Amount"
          bind:value={row.value}
        />
        {#if unit}<span class="w-8 text-sm text-gray-600 dark:text-gray-400">{unit}</span>{/if}
        <button
          type="button"
          class="h-9 w-9 shrink-0 rounded-full text-lg text-gray-700 dark:text-gray-300"
          aria-label="Remove {row.label || 'amount'}"
          onclick={() => (rows = rows.filter((_, j) => j !== i))}>×</button
        >
      </div>
    {/each}
    <Divider left={16} />
    <div class="px-4 py-2">
      <button
        type="button"
        data-portion-add
        class="h-8 px-3 rounded-full text-sm font-medium bg-gray-100 dark:bg-gray-800 text-primary-700 dark:text-primary-300"
        onclick={() => (rows = [...rows, { label: '', value: '' }])}>{Lang.t('tracker.portion-add', '+ Quick amount')}</button
      >
    </div>
  </List>
  <p class="list-note">{Lang.t('tracker.portions-note', 'Shown as buttons when you track this, e.g. "My bowl" for 180 g. Tap one, then Save.')}</p>
</section>
