<svelte:options runes={true} />

<!--
  Nomie's loading animation.
  - delay (ms): stay invisible this long, then fade in. Used for page loads (Timeline,
    Dash widgets, Goals, Plan, Workout, Track at start-up; PAGE_LOADER_DELAY): a load
    that finishes sooner shows no loader at all, like the sections that load instantly.
    Done in CSS: the loader is in the page from the start but invisible and still (its
    balls start moving with the fade), so a loading page pays nothing for it. (A JS
    timer mounting 12 loaders at 400 ms, or invisible loaders already animating their
    top/left, made Dash's first paint slower; measured.)
  - Without delay it shows at once, as before (buttons, modals, saving).
-->
<script lang="ts" module>
  export const PAGE_LOADER_DELAY = 400
</script>

<script lang="ts">
  import Circle3 from './circle3.svelte'

  const { size = 60, style = '', delay = 0 } = $props<{ size?: number; style?: string; delay?: number }>()
</script>

<Circle3 {size} style={delay > 0 ? `--delay: ${delay}ms; animation: nomie-loader-in 240ms ease-out ${delay}ms both; ${style}` : style} />

<style>
  @keyframes -global-nomie-loader-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
