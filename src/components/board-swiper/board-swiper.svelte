<svelte:options runes={true} />

<!--
  Horizontal pager for the Track tabs (one section per tab, see Uniboard.svelte).

  - Swiping is native scrolling with snap points; each swipe moves one tab
    (scroll-snap-stop: always), even when it is fast.
  - The tab in view is read from the scroll position when scrolling ends
    (scrollend, or 120 ms without scroll events where scrollend is missing) and
    reported with onIndex. No hit-testing, no fixed delays.
  - While it moves, onPreview reports the tab more than half in view (or -1 once
    scrolling has ended), so the tab bar can follow the content without waiting for
    the snap to finish. It changes nothing else.
  - `index` is controlled by the parent: when it changes (a tab title was tapped),
    the pager jumps there at once, horizontally only. It never moves while a finger
    is on it, so a late update can never pull the user back to the previous tab.

  It replaces the generic Swiper here, which decided the tab 220 ms after scrolling
  stopped with elementsFromPoint, and whose parent scrolled the section into view
  200 ms after every change (which could undo a newer swipe).
-->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte'

  const { id = undefined, index = -1, onIndex = (_i: number) => {}, onPreview = (_i: number) => {}, className = '' } = $props<{
    id?: string
    index?: number
    onIndex?: (index: number) => void
    onPreview?: (index: number) => void
    className?: string
  }>()

  let wrapper: HTMLDivElement | undefined = $state(undefined)
  let touching = false
  let scrolling = false
  let fallback: ReturnType<typeof setTimeout> | undefined
  const hasScrollEnd = typeof window !== 'undefined' && 'onscrollend' in window
  let previewed = -1
  const preview = (i: number) => {
    if (i === previewed) return
    previewed = i
    onPreview(i)
  }

  const indexInView = (): number => {
    if (!wrapper || !wrapper.clientWidth) return -1
    return Math.round(wrapper.scrollLeft / wrapper.clientWidth)
  }

  const goTo = (i: number) => {
    if (!wrapper || i < 0 || !wrapper.clientWidth) return
    const left = i * wrapper.clientWidth
    if (Math.abs(wrapper.scrollLeft - left) > 1) wrapper.scrollTo({ left, behavior: 'instant' as ScrollBehavior })
  }

  const settled = () => {
    clearTimeout(fallback)
    scrolling = false
    if (touching) return
    const i = indexInView()
    if (i > -1 && i !== index) onIndex(i)
    preview(-1)
  }

  const onScroll = () => {
    scrolling = true
    preview(indexInView())
    if (!hasScrollEnd) {
      clearTimeout(fallback)
      fallback = setTimeout(settled, 120)
    }
  }
  const onTouchStart = () => (touching = true)
  const onTouchEnd = () => {
    touching = false
    // A tap or a swipe that did not move the pager: nothing will scroll, check now
    if (!scrolling) settled()
  }

  // Follow the parent's index (tab title taps, keyboard, start-up)
  $effect(() => {
    const target = index
    if (wrapper && !touching && !scrolling) goTo(target)
  })

  const onResize = () => goTo(index)
  onMount(() => window.addEventListener('resize', onResize))
  onDestroy(() => {
    clearTimeout(fallback)
    if (previewed !== -1) onPreview(-1)
    if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
  })
</script>

<div class="board-swiper {className}" {id}>
  <div
    class="wrapper"
    bind:this={wrapper}
    on:scroll|passive={onScroll}
    on:scrollend={settled}
    on:touchstart|passive={onTouchStart}
    on:touchend|passive={onTouchEnd}
    on:touchcancel|passive={onTouchEnd}
  >
    <slot />
  </div>
</div>

<style lang="postcss" global>
  .board-swiper {
    @apply w-full max-w-full min-w-full;
  }
  .board-swiper > .wrapper {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    overflow-x: auto;
    overflow-y: hidden;
    scroll-snap-type: x mandatory;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .board-swiper > .wrapper::-webkit-scrollbar {
    display: none;
  }
  .board-swiper > .wrapper > section {
    flex: 0 0 100%;
    width: 100%;
    min-width: 100%;
    scroll-snap-align: start;
    scroll-snap-stop: always;
  }
</style>
