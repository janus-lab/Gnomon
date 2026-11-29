<svelte:options runes={true} />

<script lang="ts">
  /**
   * The Delay row of a task's menu: 1 hour · 1 day · Custom… in one row, so a delay is
   * one tap (a row of Nomie's pop menu; pop-buttons.svelte passes onclose).
   */
  import { Lang } from '../../store/lang'

  const { ondelay, onclose } = $props<{ ondelay: (kind: 'hour' | 'day' | 'custom') => void; onclose?: () => void }>()

  const pick = (kind: 'hour' | 'day' | 'custom') => {
    onclose?.()
    // after the menu has closed, like the menu's own buttons
    setTimeout(() => ondelay(kind), 200)
  }
</script>

<div class="task-delay-row" role="group" aria-label={Lang.t('plan.delay', 'Delay')}>
  <span class="task-delay-label">{Lang.t('plan.delay', 'Delay')}</span>
  <div class="task-delay-btns">
    <button type="button" class="task-delay-btn" onclick={() => pick('hour')}>{Lang.t('plan.delay-hour', '1 hour')}</button>
    <button type="button" class="task-delay-btn" onclick={() => pick('day')}>{Lang.t('plan.delay-day', '1 day')}</button>
    <button type="button" class="task-delay-btn" onclick={() => pick('custom')}>{Lang.t('plan.delay-custom', 'Custom…')}</button>
  </div>
</div>

<style lang="postcss" global>
  .task-delay-row {
    @apply flex items-center w-full px-4 py-2 bg-white dark:bg-black;
    border-bottom: solid 1px rgba(155, 155, 155, 0.3);
    min-height: 3.25rem;
  }
  .task-delay-label {
    @apply text-lg font-medium text-black dark:text-white mr-3 flex-shrink-0;
  }
  .task-delay-btns {
    @apply flex flex-grow justify-end space-x-2 min-w-0;
  }
  .task-delay-btn {
    @apply rounded-full px-3 text-sm font-semibold whitespace-nowrap;
    @apply bg-gray-100 dark:bg-gray-800 text-primary-700 dark:text-primary-300;
    min-height: 36px;
  }
</style>
