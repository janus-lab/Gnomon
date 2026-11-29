<svelte:options runes={true} />

<script lang="ts">
  /**
   * "Done, with a note…": the task's text, editable (with the note box's suggestions),
   * saved as the note that finishes the task. Stays in Plan. Nomie's editor frame.
   */
  import { onMount } from 'svelte'
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import Button from '../../components/button/button.svelte'
  import CaptureTextarea from '../capture-log/capture-textarea.svelte'
  import { Lang } from '../../store/lang'

  const { id, text: initial, onSave } = $props<{ id: string; text: string; onSave: (text: string) => Promise<boolean> }>()
  const textId = `task-note-${Math.random().toString(36).slice(2, 8)}`
  let text = $state(`${initial || ''} `)
  let saving = $state(false)

  async function save() {
    if (saving || !text.trim()) return
    saving = true
    try {
      // the sheet closes first: the "Saved" toast (with Undo) is then visible
      closeModal(id)
      await onSave(text)
    } finally {
      saving = false
    }
  }

  onMount(() => {
    const t = setTimeout(() => {
      const el = document.getElementById(textId) as HTMLTextAreaElement | null
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 150)
    return () => clearTimeout(t)
  })
</script>

<BackdropModal className="plan-editor task-editor">
  <div slot="header" class="w-full">
    <ToolbarGrid>
      <Button slot="left" clear primary on:click={() => closeModal(id)}>{Lang.t('general.cancel', 'Cancel')}</Button>
      <h1 class="ntitle line-clamp-1">{Lang.t('plan.done-note', 'Done, with a note')}</h1>
      <div slot="right">
        <Button clear primary disabled={saving || !text.trim()} on:click={save}>{Lang.t('general.save', 'Save')}</Button>
      </div>
    </ToolbarGrid>
  </div>
  <div class="px-4 pb-4 space-y-2">
    <div class="plan-field task-text-field">
      <CaptureTextarea id={textId} bind:value={text} askValues={false} class="task-textarea" />
    </div>
    <p class="text-xs text-gray-600 dark:text-gray-400">{Lang.t('plan.done-note-hint', 'Saved in your timeline as a note, like the note box.')}</p>
  </div>
</BackdropModal>
