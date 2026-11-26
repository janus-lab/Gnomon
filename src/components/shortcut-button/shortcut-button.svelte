<svelte:options runes={true} />

<script lang="ts">
  import IonIcon from './../icon/ion-icon.svelte'
  import { createEventDispatcher } from 'svelte'
  import is from '../../utils/is/is'
  import Avatar from '../avatar/avatar.svelte'
  import Button from '../button/button.svelte'
  import TimeBalls from '../time-balls/time-balls.svelte'

  import { MoreVertical } from '../icon/nicons'

  const { title, subtitle, value, color, emoji, avatar, style, id, hideMore, hideValue, className, compact, moreIcon = MoreVertical, oneTap, hoursUsed, pendingSave = undefined } = $props()

  let clickSkip = $state(undefined)

  const dispatch = createEventDispatcher()

  let emojiSize = $derived(compact ? 30 : 40)

  async function more() {
    dispatch('more')
  }
</script>

<div class="button-wrapper relative w-full flex-grow flex-shrink  {compact ? 'compact' : 'normal'}">
  {#if !hideMore}
    <button
      type="button"
      aria-label="More about this Trackable"
      class="more {is.truthy(value) ? 'has-value text-white' : 'no-value text-gray-500 dark:text-white'}"
      on:click={(evt) => {
        evt.preventDefault()
        evt.stopPropagation()
        more()
      }}
    >
      <IonIcon icon={moreIcon} size={20} />
    </button>
  {/if}

  <Button
    {id}
    ariaLabel={title || 'button'}
    title={title || 'button'}
    color="clear"
    delay={0}
    className="w-full {className} {compact ? 'compact' : 'normal'} shortcut-button {is.truthy(value)
      ? 'has-value'
      : 'no-value bg-white dark:bg-black'}
  {compact ? 'compact' : ''}"
    style={[style, `--tracker-color:${color};`, value ? `background-color:${color};` : ``].join('')}
    on:longpress={() => {
      dispatch('longpress')
      clickSkip = true
    }}
    on:click={() => {
      if (!clickSkip) {
        dispatch('click')
      }
      clickSkip = undefined
    }}
  >
    <div class="emoji-holder" style={is.truthy(value) ? 'color:#FFF' : `color:${color}`}>
      {#if emoji || avatar || title}
        {#key emoji || avatar || title}
          <Avatar label={title} {emoji} src={avatar} size={emojiSize} />
        {/key}
      {/if}
      <slot name="emoji" />
    </div>

    <div class="subtitle-slot"><slot name="subtitle" /></div>

    <slot />
    <div class="title-value">
      {#if title}
        <div class="title {title.length > 15 ? 'long' : ''} {compact ? 'line-clamp-1' : 'line-clamp-2'}">{title}</div>
      {/if}
      <div class="value-sub">
        {#if value && !hideValue}
          {#if id.includes('habit')}
            {#if value < -0.5}
            <span class="value">👎</span>
            {:else if value <0.3}
            <span class="value">🤙</span>
            {:else}
            <span class="value">👍</span>
            {/if}
          
          {:else}
          <span class="value">{value}</span>
          {/if}
        {/if}
        {#if subtitle}
          <span class="subtitle">{subtitle}</span>
        {/if}
      </div>
    </div>
    <!-- Immediate save feedback (domains/tracker/input/pending-saves.ts): +N while the
         write runs, a check mark once stored, ! if it failed -->
    {#if pendingSave}
      <div
        class="save-badge {pendingSave.status}"
        role="status"
        aria-label={pendingSave.status === 'failed'
          ? 'Not saved'
          : pendingSave.status === 'saved'
            ? 'Saved'
            : `Saving ${pendingSave.pending}`}
      >
        {#if pendingSave.status === 'failed'}!{:else if pendingSave.status === 'saved'}✓{:else}+{pendingSave.pending}{/if}
      </div>
    {/if}
    <!-- highlight -->
    <div class="highlight {oneTap ? 'one-tap' : ''}">
      <TimeBalls color="#FFF" hours={hoursUsed} />
    </div>
  </Button>
</div>

<style global lang="postcss">
  .shortcut-button .save-badge {
    @apply absolute z-10 rounded-full px-2 text-sm font-bold leading-6 h-6 text-center;
    min-width: 1.5rem;
    @apply bg-white text-black shadow;
    top: 0.75rem;
    right: 2.75rem;
    pointer-events: none;
  }
  .shortcut-button.compact .save-badge {
    top: 50%;
    margin-top: -0.75rem;
    right: 2.5rem;
  }
  /* Only opacity and transform animate: no layout work while saving */
  .shortcut-button .save-badge.pending {
    animation: save-badge-in 120ms ease-out, save-badge-pulse 900ms ease-in-out 120ms infinite;
  }
  .shortcut-button .save-badge.saved {
    @apply bg-green-500 text-white;
    animation: save-badge-done 900ms ease-out forwards;
  }
  .shortcut-button .save-badge.failed {
    @apply bg-red-600 text-white;
  }
  @keyframes save-badge-in {
    from {
      transform: scale(0.6);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }
  @keyframes save-badge-pulse {
    50% {
      opacity: 0.6;
    }
  }
  @keyframes save-badge-done {
    0%,
    60% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
  .shortcut-button {
    @apply rounded-2xl;
    @apply shadow-md;
    @apply overflow-visible;
    @apply text-black dark:text-white;
    overflow:hidden;
  }
  .shortcut-button.normal {
    @apply h-28 lg:h-32;
  }
  .shortcut-button.compact {
    @apply h-14;
  }
  .shortcut-button .title-value {
    @apply leading-tight;
  }
  .shortcut-button.compact .title-value {
    @apply text-black dark:text-white;
    @apply absolute;
    @apply left-12 right-3 top-0 bottom-0;
    @apply text-base;
    @apply p-0;

    @apply flex flex-col justify-center justify-items-center;
  }
  .shortcut-button .title {
    @apply font-semibold;
    @apply leading-tight;
  }
  .shortcut-button .title.long {
    font-size: .825rem;
  }
  .shortcut-button.normal .emoji-holder {
    @apply absolute top-2 left-2;
    @apply text-black dark:text-white;
  }
  .shortcut-button.compact .emoji-holder {
    @apply absolute top-0 bottom-0 left-2;
    @apply flex items-center;
  }
  .button-wrapper .more {
    @apply absolute top-0 right-0 flex items-center justify-center z-40 w-10 h-10 rounded-full;
  }
  .shortcut-button .title-value {
    @apply absolute;
    @apply left-0 right-0 bottom-0;
    @apply px-3 pb-3;
  }
  .shortcut-button .subtitle {
    @apply text-sm;
    @apply opacity-60;
  }
  .shortcut-button.has-value,
  .shortcut-button.has-value .title {
    color: #fff !important;
  }

  .shortcut-button .value-sub {
    @apply text-black dark:text-white;
    @apply line-clamp-1;
    @apply leading-none;
  }

  .shortcut-button.normal .value-sub {
    @apply flex;
    @apply items-center;
    @apply justify-between;
    @apply space-x-2;
  }

  .shortcut-button.normal .value-sub .value {
    @apply whitespace-nowrap;
  }
  .shortcut-button.normal .value-sub .subtitle {
    @apply whitespace-nowrap;
    @apply line-clamp-1;
  }

  .shortcut-button.has-value .value-sub {
    @apply text-white;
  }
  .shortcut-button .value-sub .value {
    @apply leading-tight;
    @apply font-semibold;
  }
  .shortcut-button .n-counter {
    @apply text-sm;
    @apply flex justify-center;
  }
  .shortcut-button .subtitle-slot {
    @apply absolute top-4 left-12;
    @apply pl-1;
  }
  .shortcut-button.compact .subtitle-slot {
    top: auto;
    @apply absolute -bottom-1 right-8 left-8;
    @apply z-40;
    @apply text-center;
    @apply justify-center;
  }

  .shortcut-button.has-value .subtitle-slot .letter-ticker {
    color: #fff;
  }
  .shortcut-button.compact .n-counter {
    @apply text-xs;
    @apply bg-white dark:bg-black;
    @apply z-40;
    @apply border border-black dark:border-white border-opacity-20 dark:border-opacity-40;
    @apply rounded-full;
    @apply shadow-md;
    @apply block;
  }

  .button-wrapper.compact .more {
    @apply w-7;
    @apply opacity-50;
    @apply h-full;
    @apply top-auto;
    @apply z-40;
    @apply rounded-l-none rounded-r-2xl;
  }
  .shortcut-button.in-note {
    @apply ring-2 ring-primary-500 ring-offset-4 ring-offset-gray-300 dark:ring-offset-gray-600;
    /* main.css .attention-pulse: pulses, then the ring stays (a note can stay open for hours) */
    animation: nomie-attention 2s cubic-bezier(0.4, 0, 0.6, 1) 3;
  }
  .shortcut-button .highlight {
    @apply rounded-full;
    @apply h-1;
    @apply absolute bottom-1 left-3 right-3;
  }
  .shortcut-button .highlight.one-tap {
    @apply bg-gray-300 dark:bg-gray-800 bg-opacity-40;
  }

  .shortcut-button.has-value .highlight.one-tap {
    @apply bg-white bg-opacity-20;
  }

  .shortcut-button.compact .highlight {
    @apply hidden;
  }
</style>
