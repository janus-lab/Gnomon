<svelte:options runes={true} />

<script lang="ts">
  /**
   * Also Include → + Tracker → how much (spec ALSO_INCLUDE §5): always the same amount, per 1
   * or per 100 of this tracker's value, or no value. For a tick only "per 1 egg" (a fixed
   * amount, counted per item in meals) or no value. Returns the include text to insert.
   */
  import { onMount } from 'svelte'
  import BackdropModal from '../../../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../../../components/backdrop/BackdropStore2'
  import ToolbarGrid from '../../../../components/toolbar/toolbar-grid.svelte'
  import Button from '../../../../components/button/button.svelte'
  import { Lang } from '../../../../store/lang'
  import { amountToken, type AmountMode } from '../../../../modules/tracker/include-expand'

  const { id, tag, label, perLabel, per100, start, tick = false, onInsert } = $props<{
    id: string
    /** The tracker being added */
    tag: string
    label: string
    /** "Per 1 egg", "Per 1 g" */
    perLabel: string
    /** "Per 100 g", or undefined when this tracker has no amount to count per 100 */
    per100?: string
    start: AmountMode
    /** Editing a tick: its fixed amounts count per item, so "per 1" and "always" are the same */
    tick?: boolean
    onInsert: (text: string) => void
  }>()

  const fieldId = `include-amount-${Math.random().toString(36).slice(2, 8)}`
  let mode: AmountMode = $state(start)
  let amount = $state('')
  const valid = $derived(mode === 'none' || /^\s*-?\d+([.,]\d+)?\s*$/.test(amount))
  const preview = $derived(valid ? amountToken(tag, mode, amount) : '')

  const choices = $derived(
    (tick
      ? [
          { mode: 'always' as AmountMode, title: perLabel },
          { mode: 'none' as AmountMode, title: Lang.t('tracker.include-no-value', 'No value') },
        ]
      : [
      { mode: 'per1' as AmountMode, title: perLabel },
      per100 ? { mode: 'per100' as AmountMode, title: per100 } : null,
      { mode: 'always' as AmountMode, title: Lang.t('tracker.include-always', 'Always the same') },
          { mode: 'none' as AmountMode, title: Lang.t('tracker.include-no-value', 'No value') },
        ]
    ).filter(Boolean) as Array<{ mode: AmountMode; title: string }>
  )

  function insert() {
    if (!valid) return
    closeModal(id)
    onInsert(preview)
  }

  onMount(() => {
    const t = setTimeout(() => document.getElementById(fieldId)?.focus(), 150)
    return () => clearTimeout(t)
  })
</script>

<BackdropModal className="include-amount-sheet">
  <div slot="header" class="w-full">
    <ToolbarGrid>
      <Button slot="left" clear primary on:click={() => closeModal(id)}>{Lang.t('general.cancel', 'Cancel')}</Button>
      <h1 class="ntitle line-clamp-1">{label}</h1>
      <div slot="right">
        <Button clear primary disabled={!valid} on:click={insert}>{Lang.t('general.insert', 'Insert')}</Button>
      </div>
    </ToolbarGrid>
  </div>
  <div class="px-4 pb-4 space-y-3">
    <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="How much">
      {#each choices as c (c.mode)}
        <button
          type="button"
          role="radio"
          aria-checked={mode === c.mode}
          data-amount-mode={c.mode}
          class="h-9 px-3 rounded-full text-sm font-medium border {mode === c.mode
            ? 'bg-primary-700 border-primary-700 text-white'
            : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'}"
          onclick={() => (mode = c.mode)}>{c.title}</button
        >
      {/each}
    </div>
    {#if mode !== 'none'}
      <label class="block text-sm text-gray-700 dark:text-gray-300" for={fieldId}>{Lang.t('tracker.include-amount', 'Amount')}</label>
      <input
        id={fieldId}
        class="w-full h-11 px-3 rounded-lg text-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100"
        inputmode="decimal"
        autocomplete="off"
        placeholder="6"
        bind:value={amount}
        onkeydown={(e) => e.key === 'Enter' && insert()}
      />
    {/if}
    <p class="text-sm text-gray-600 dark:text-gray-400" data-amount-preview>
      {#if preview}<code class="text-gray-900 dark:text-gray-100">{preview}</code>{:else}&nbsp;{/if}
    </p>
  </div>
</BackdropModal>
