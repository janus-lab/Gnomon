<svelte:options runes={true} />

<script lang="ts">
  import type { AlertType } from '../../store/interact'
  import { closeModal } from '../backdrop/BackdropStore2'
  import DateTimeBar from '../date-time-bar/date-time-bar.svelte'
  import Alertbox from './alertbox.svelte'

  const ifOnEnter = (e, func) => {
    if (e.charCode === 13) {
      func()
    }
  }

  const { id, payload } = $props()

  /**
   * The field is ready to type in when the prompt opens (it used to need a tap first).
   * After the sheet's opening motion. select: a value that is there (a name to change)
   * is selected, so typing replaces it.
   */
  const focusOnOpen = (node: HTMLInputElement | HTMLTextAreaElement, select = false) => {
    const t = setTimeout(() => {
      node.focus({ preventScroll: true })
      if (select && node.value) node.select()
    }, 100)
    return { destroy: () => clearTimeout(t) }
  }
</script>

<Alertbox {id} {payload}>
  <div class="px-2 pt-1">
    {#if payload.valueType == 'textarea'}
      <textarea
        name="value"
        title="input value"
        placeholder={payload.placeholder}
        bind:value={payload.value}
        class="mt-2 form-control"
        style="min-height:200px;"
        use:focusOnOpen
      />
    {:else if payload.valueType == 'number'}
      <input
        name="value"
        pattern="[0-9]*"
        inputmode="numeric"
        title="input value "
        on:keypress={(evt) => {
          ifOnEnter(evt, () => {
            payload.onInteract(payload)
            closeModal(id)
          })
        }}
        placeholder={payload.placeholder}
        bind:value={payload.value}
        on:focus={(evt) => evt.currentTarget.select()}
        type="number"
        class="h-10 mt-2 form-control stiff"
        use:focusOnOpen
      />
    {:else if payload.valueType == 'datetime'}
      <DateTimeBar
        opened
        calendarPosition="top"
        bind:date={payload.value}
        on:change={(evt) => {
          payload.value = evt.detail.toDate()
        }}
      />
    {:else}
      <input
        title="input value"
        on:keypress={(evt) => {
          ifOnEnter(evt, () => {
            payload.onInteract(payload)
            closeModal(id)
          })
        }}
        name="value"
        placeholder={payload.placeholder}
        bind:value={payload.value}
        class="h-10 mt-2 form-control"
        use:focusOnOpen={true}
      />
    {/if}
  </div>
</Alertbox>
