<svelte:options runes={true} />

<script lang="ts">
  //utils
  import { createEventDispatcher } from 'svelte'

  // consts
  const dispatch = createEventDispatcher()

  // No fallback on purpose: settings bind preferences that can be undefined, and
  // Svelte 5 throws (props_invalid_value) when bind:value={undefined} meets a fallback.
  // Undefined shows as off, and the first tap sets true.
  let { value = $bindable(), locked, className, title } = $props()

  // What the switch shows. Kept here because the bound value is often a field of a
  // class instance (the tracker editor binds tracker.one_tap on a TrackerClass), which
  // Svelte 5 does not observe: writing it notified nothing, so the switch only moved
  // when another control redrew the page. It follows the bound value whenever that
  // value is observable, and every tap is still written through to it.
  let shown = $state(Boolean(value))
  $effect.pre(() => {
    shown = Boolean(value)
  })

  const methods = {
    onChange() {
      if (locked === undefined) {
        shown = !shown
        value = shown
        dispatch('change', shown)
      }
    },
  }
</script>

<div class="onoffswitch {shown ? 'on' : 'off'} {className}">
  <button
    type="button"
    class="onoffswitch-btn"
    aria-label={title || 'Toggle'}
    aria-pressed={shown}
    on:click={methods.onChange}
  >
    <span class="sr-only">{title || 'Toggle'}</span>
    <span class="ball w-5 h-5 block bg-white rounded-full" />
  </button>
</div>

<style lang="postcss" global>
  .onoffswitch-btn {
    @apply w-11 h-6;
    @apply rounded-full;
    @apply p-0.5;
    @apply transform transition-all duration-100;
    @apply inline-flex;
    @apply focus:outline-none focus-visible:ring-2 ring-inset;
    --tw-ring-color: rgb(var(--nomie-toggle-on));
    @apply border-none cursor-pointer;
  }

  .onoffswitch {
    @apply transform transition-colors duration-100 inline-block;
  }
  .onoffswitch.on .onoffswitch-btn {
    /* colour scheme token (Classic: the original green) */
    background-color: rgb(var(--nomie-toggle-on));
  }

  .onoffswitch-btn .ball {
    @apply transition-all duration-100;
  }
  .onoffswitch.on .onoffswitch-btn .ball {
    @apply transform translate-x-5;
  }
  .onoffswitch.off .onoffswitch-btn {
    @apply bg-gray-300 dark:bg-gray-700;
  }
</style>
