<svelte:options runes={true} />

<!--
  Nomie's loading animation.
  - delay (ms): wait this long before showing it, then fade it in. Used for page loads
    (Timeline, Dash widgets, Goals, Track at start-up; PAGE_LOADER_DELAY): a load that
    finishes sooner shows no loader at all, like the sections that load instantly. The
    space it takes is kept while hidden, so nothing moves when it appears.
  - Without delay it shows at once, as before (buttons, modals, saving).
-->
<script lang="ts" module>
  export const PAGE_LOADER_DELAY = 400
</script>

<script lang="ts">
  import { onDestroy } from 'svelte'
  import Circle3 from './circle3.svelte'

  const { size = 60, style = '', delay = 0 } = $props<{ size?: number; style?: string; delay?: number }>()

  let shown = $state(!(delay > 0))
  const timer = delay > 0 ? setTimeout(() => (shown = true), delay) : undefined
  onDestroy(() => clearTimeout(timer))
</script>

{#if shown}
  <Circle3 {size} style={delay > 0 ? `animation: nomie-loader-in 240ms ease-out both; ${style}` : style} />
{:else}
  <div class="n-loader-space" style="width: {size}px; height: {size}px; {style}" aria-hidden="true"></div>
{/if}

<style>
  .n-loader-space {
    flex-shrink: 0;
  }
  @keyframes -global-nomie-loader-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
