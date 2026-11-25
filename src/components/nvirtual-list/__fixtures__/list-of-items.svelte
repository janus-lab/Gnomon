<svelte:options runes={true} />

<script lang="ts">
  // Test fixture: the items come from $state, as in timeline-view before the fix, and the
  // virtual list renders the id of each item it passes to the slot
  import NvirtualList from '../nvirtual-list.svelte'
  let { items } = $props()
  let list = $state(items)
</script>

<NvirtualList items={list} height="400px" let:item>
  <div data-id={item.id}>{item.id}</div>
</NvirtualList>
