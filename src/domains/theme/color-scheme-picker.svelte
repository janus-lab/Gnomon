<svelte:options runes={true} />

<script lang="ts">
  /**
   * Settings > Color scheme. Each choice shows its own colours in light and dark
   * (independent of the current mode). Choosing one only changes Prefs.colorScheme;
   * Light/Dark (Prefs.theme) is never touched.
   */
  import { Prefs } from '../preferences/Preferences'
  import { COLOR_SCHEMES, schemeTokens, type ColorSchemeId, type ColorTokens } from './color-schemes'
  import { SystemColorsAvailable, effectiveColorScheme, getStoredSystemSeed } from './apply-color-scheme'

  const rgb = (t: ColorTokens, k: string) => `rgb(${t[k].join(', ')})`

  const selected = $derived(effectiveColorScheme($Prefs.colorScheme))
  const choices = $derived(
    COLOR_SCHEMES.filter((s) => s.id !== 'system' || $SystemColorsAvailable).map((s) => ({
      ...s,
      tokens: schemeTokens(s.id, s.id === 'system' ? getStoredSystemSeed() : null),
    }))
  )

  const choose = (id: ColorSchemeId) => {
    Prefs.update((p) => ({ ...p, colorScheme: id }))
  }
</script>

<div class="color-scheme-picker grid grid-cols-2 gap-2 mt-3" role="radiogroup" aria-label="Color scheme">
  {#each choices as scheme (scheme.id)}
    <button
      type="button"
      role="radio"
      aria-checked={selected === scheme.id}
      data-scheme={scheme.id}
      class="scheme-choice text-left rounded-xl p-2 border-2 focus:outline-none focus-visible:ring-2 ring-primary-500
        {selected === scheme.id ? 'border-primary-500' : 'border-gray-200 dark:border-gray-700'}"
      onclick={() => choose(scheme.id)}
    >
      <div class="flex rounded-lg overflow-hidden h-10" aria-hidden="true">
        <!-- light -->
        <div class="flex-1 flex items-center justify-center space-x-1" style="background:{rgb(scheme.tokens.light, 'gray-100')}">
          <span class="swatch" style="background:{rgb(scheme.tokens.light, 'primary-500')}"></span>
          <span class="swatch small" style="background:{rgb(scheme.tokens.light, 'primary-200')}"></span>
          <span class="bar" style="background:{rgb(scheme.tokens.light, 'gray-300')}"></span>
        </div>
        <!-- dark -->
        <div class="flex-1 flex items-center justify-center space-x-1" style="background:{rgb(scheme.tokens.dark, 'gray-900')}">
          <span class="swatch" style="background:{rgb(scheme.tokens.dark, 'primary-500')}"></span>
          <span class="swatch small" style="background:{rgb(scheme.tokens.dark, 'primary-800')}"></span>
          <span class="bar" style="background:{rgb(scheme.tokens.dark, 'gray-700')}"></span>
        </div>
      </div>
      <div class="flex items-center mt-1.5 px-0.5">
        <span class="font-semibold text-sm text-gray-900 dark:text-gray-50 truncate filler">{scheme.name}</span>
        {#if selected === scheme.id}
          <span class="check text-primary-500 font-bold text-sm ml-1">✓</span>
        {/if}
      </div>
      <div class="text-xs leading-tight text-gray-500 dark:text-gray-400 px-0.5 line-clamp-2">{scheme.description}</div>
    </button>
  {/each}
</div>

<style lang="postcss">
  .swatch {
    @apply inline-block rounded-full;
    width: 14px;
    height: 14px;
  }
  .swatch.small {
    width: 10px;
    height: 10px;
  }
  .bar {
    @apply inline-block rounded-full;
    width: 16px;
    height: 4px;
  }
</style>
