<svelte:options runes={true} />

<script lang="ts">
  // Test fixture: binds the switch exactly like the tracker editor does,
  // to a field of a TrackerClass instance held in $state (not observable).
  import NToggle from '../toggle-switch.svelte'
  let { holder } = $props()
  let tracker = $state(holder)
</script>

<NToggle bind:value={tracker.one_tap} />
