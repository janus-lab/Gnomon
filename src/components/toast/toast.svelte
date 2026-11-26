<svelte:options runes={true} />

<script lang="ts">
  import { fade, fly } from 'svelte/transition'
  // import { flip } from 'svelte/animate'
  import { removeToast, type ToastType } from './ToastStore'
  import IonIcon from '../icon/ion-icon.svelte'
  import CloseOutline from '../../n-icons/CloseOutline.svelte'
  import CloseCircleOutline from '../../n-icons/CloseCircleOutline.svelte'
  import CheckmarkCircleOutline from '../../n-icons/CheckmarkCircleOutline.svelte'

  const { toast } = $props()
  // The countdown bar is one CSS animation (transform only): no JS timer and no layout
  // on every frame while a toast is shown. It used to be a 100 ms interval that changed
  // the bar's width, which re-laid out the page on every frame during each "Saved"
  // message, and the interval was never stopped.
  const countdownMs = $derived(Math.max(0, (toast?.timeout || 2000) - 200))
</script>

{#if toast}
  <div role="dialog" in:fade|global out:fly|global={{ y: 100 }} class="toast-wrapper transition-all duration-200">
    {#if toast.type === 'success'}
      <div class="toast-type success">
        <IonIcon icon={CheckmarkCircleOutline} size={24} />
      </div>
    {:else if toast.type === 'failure'}
      <div class="toast-type failure">
        <IonIcon icon={CloseCircleOutline} size={24} />
      </div>
    {/if}
    <div
      on:click={() => {
        removeToast(toast)
      }}
      class="toast"
    >
      <p class="filler line-clamp-3 leading-tight text-sm">{toast.message}</p>
      {#if toast.buttonLabel}
        <button
          on:click|preventDefault|stopPropagation={() => {
            toast.buttonClick()
            removeToast(toast)
          }}
          class="text-primary-500 uppercase font-semibold text-sm px-2 py-1 rounded-full focus:outline-none focus-visible:ring-2 ring-primary-500"
        >
          {toast.buttonLabel}
        </button>
      {/if}
      {#if toast.timeout > 2500}
        <IonIcon icon={CloseOutline} className="text-gray-500 pr-2" />
      {/if}
    </div>
    {#if toast.buttonLabel}
      <div class="progress h-1 absolute bottom-1 left-1 right-1 overflow-hidden rounded-full bg-black">
        <div class="toast-countdown h-1 w-full rounded-full bg-gray-800" style="animation-duration:{countdownMs}ms" />
      </div>
    {/if}
  </div>
{/if}

<style lang="postcss" global>
  .toast-type {
    @apply h-7 w-7 rounded-full bg-black;
    @apply absolute -top-2 -left-2;
    @apply flex items-center justify-center;
  }
  .toast-type svg {
    @apply h-7 w-7;
  }
  .toast-type.success {
    @apply text-green-500;
  }
  /* A failure looked like any other message */
  .toast-type.failure {
    @apply text-red-500;
  }
  .toast-countdown {
    transform-origin: left center;
    animation-name: toast-countdown;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
  }
  @keyframes toast-countdown {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }
</style>
