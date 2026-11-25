<svelte:options runes={true} />

<script lang="ts">
  /**
   * Settings → Bottom navigation: which sections have a tab. More always stays.
   * Only the preference `hiddenTabs` changes; no page, data or setting is removed.
   */
  import { Lang } from '../../store/lang'
  import { Prefs } from '../preferences/Preferences'
  import { NAV_TABS, isTabVisible, toggleTab, type NavTabId } from './nav-tabs'

  const set = (id: NavTabId, visible: boolean) => {
    Prefs.update((p) => ({ ...p, hiddenTabs: toggleTab(p, id, visible) }))
  }
</script>

<div class="nav-tabs-setting flex flex-wrap gap-2 mt-2" role="group" aria-label="Bottom navigation sections">
  {#each NAV_TABS as tab (tab.id)}
    {@const on = isTabVisible($Prefs, tab.id)}
    <button
      type="button"
      class="nav-tab-chip {on ? 'on' : ''}"
      aria-pressed={on}
      data-tab={tab.id}
      onclick={() => set(tab.id, !on)}
    >
      <span aria-hidden="true">{on ? '✓' : '+'}</span>
      {Lang.t(tab.langKey, tab.label)}
    </button>
  {/each}
  <span class="nav-tab-chip on locked" aria-disabled="true" title="More is always shown">
    <span aria-hidden="true">✓</span>
    {Lang.t('general.more', 'More')}
  </span>
</div>

<style global lang="postcss">
  .nav-tab-chip {
    @apply inline-flex items-center space-x-1 rounded-full px-3 py-1 text-sm font-medium;
    @apply bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border border-gray-300 dark:border-gray-700;
    min-height: 34px;
  }
  .nav-tab-chip.on {
    @apply bg-primary-500 border-primary-500 text-white;
  }
  .nav-tab-chip.locked {
    @apply opacity-60;
  }
</style>
