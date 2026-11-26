<svelte:options runes={true} />

<script lang="ts">
  /** While a workout runs: a small timer above the bottom navigation, everywhere but the Workout screen */
  import { onMount } from 'svelte'
  import { navigate } from '../../vendor/svelte-navigator'
  import { ExerciseStore, loadExercise } from './ExerciseStore'
  import { activeSession, elapsedMs, isPaused } from './workout-model'
  import { formatClock } from './exercise-model'

  let now = $state(Date.now())
  let path = $state(typeof window !== 'undefined' ? window.location.pathname : '')
  const active = $derived(activeSession($ExerciseStore.file))

  // Just above the screen's bottom bar (note box + tabs). The bar's height changes (the
  // note box grows, the keyboard opens, a page has no note box): measured, not guessed.
  // A fixed guess put the pill behind the note box. Fallback: the CSS position.
  let bottom: number | null = $state(null)
  let observed: Element | null = null
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place()) : undefined
  const place = () => {
    const footer = document.querySelector('footer.layout-footer')
    if (footer !== observed) {
      if (observed) resize?.unobserve(observed)
      if (footer) resize?.observe(footer)
      observed = footer
    }
    const r = footer?.getBoundingClientRect()
    const next = r && r.height > 0 && r.top < window.innerHeight ? Math.round(window.innerHeight - r.top + 10) : null
    if (next !== bottom) bottom = next
  }

  // Place it as soon as it appears (then every second, on resize and when the bar changes size)
  $effect(() => {
    if (active) requestAnimationFrame(place)
  })

  onMount(() => {
    loadExercise().catch(() => undefined)
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      path = window.location.pathname
      if (active) {
        now = Date.now()
        place()
      }
    }
    const onNavigate = () => {
      tick()
      requestAnimationFrame(place)
    }
    const t = setInterval(tick, 1000)
    window.addEventListener('popstate', onNavigate)
    window.addEventListener('resize', place)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(t)
      resize?.disconnect()
      window.removeEventListener('popstate', onNavigate)
      window.removeEventListener('resize', place)
      document.removeEventListener('visibilitychange', tick)
    }
  })
</script>

{#if active && !path.startsWith('/workout')}
  <button
    type="button"
    class="workout-pill {isPaused(active) ? 'paused' : ''}"
    style={bottom !== null ? `bottom: ${bottom}px` : ''}
    onclick={() => navigate('/workout')}
    aria-label="Open the running workout"
  >
    <span class="dot" aria-hidden="true"></span>
    <span class="tabular-nums">{formatClock(elapsedMs(active, now) / 1000)}</span>
    <span class="opacity-80">{isPaused(active) ? 'Paused' : 'Workout'}</span>
  </button>
{/if}

<style global lang="postcss">
  .workout-pill {
    position: fixed;
    z-index: 40;
    right: 12px;
    bottom: calc(var(--nomie-safe-bottom, 0px) + 65px + 10px);
    @apply flex items-center space-x-2 rounded-full pl-3 pr-4 py-2 text-sm font-semibold shadow-lg;
    @apply bg-primary-500 text-white;
    min-height: 40px;
  }
  @media (min-width: 900px) {
    .workout-pill {
      bottom: 16px;
    }
  }
  .workout-pill .dot {
    @apply w-2 h-2 rounded-full bg-white;
  }
  .workout-pill.paused {
    @apply bg-gray-700 dark:bg-gray-600;
  }
</style>
