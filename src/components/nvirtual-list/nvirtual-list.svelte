<svelte:options runes={true} />

<script lang="ts">
  import VirtualList from '@sveltejs/svelte-virtual-list'
  import { createEventDispatcher, onMount } from 'svelte'
  import { getElementPosition } from '../../modules/html-elements/position'

  let { items, className, start = $bindable(), end = $bindable(), height = $bindable() } = $props()

  /*
   * @sveltejs/svelte-virtual-list is a Svelte 3 component (legacy mode). Svelte 5 deep-reads
   * every dependency of a legacy $: statement, and its "$: visible = items.slice(start, end)"
   * runs on every change and every scroll step: it walked the whole timeline (all logs,
   * all usage values) and called every getter on every log (re-tokenising each note).
   * That was the largest cost of opening the Timeline with many entries (device test D19).
   * Each item now goes in as a shell whose `item` property is not enumerable, so the deep
   * read stops at the shell; the slot gets the item itself.
   */
  const shell = (item: unknown) => Object.defineProperty({}, 'item', { value: item, enumerable: false })
  let shells = $derived((items || []).map(shell))

  let wrapper: HTMLElement
  let lastDispatchedEnd: number | undefined = $state(undefined)

  const dispatch = createEventDispatcher()

  $effect(() => {
    if (items && items.length > 0) {
      // Only dispatch 'end' if we newly reached the end (not already dispatched for this position)
      if (end === items.length && lastDispatchedEnd !== end) {
        lastDispatchedEnd = end
        dispatch('end')
      }
      if (start !== undefined) {
        dispatch('topItem', items[start])
      }
    }
  })

  const calculateHeight = () => {
    const size = getElementPosition(wrapper)
    if (size && size.eleHeight) {
      height = `${size.eleHeight}px`
    }
  }

  onMount(() => {
    requestAnimationFrame(() => {
      calculateHeight()
    })
  })
</script>

<div class="virtual-list-wrapper overflow-hidden {className}" bind:this={wrapper} style={height ? `height: ${height}` : 'height: 100vh'}>
  <VirtualList items={shells} bind:start {height} let:item bind:end>
    <slot item={item.item} />
  </VirtualList>
</div>
