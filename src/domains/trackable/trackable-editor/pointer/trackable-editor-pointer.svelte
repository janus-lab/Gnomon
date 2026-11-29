<svelte:options runes={true} />

<script lang="ts">
  import Input from '../../../../components/input/input.svelte'
  import ListItem from '../../../../components/list-item/list-item.svelte'

  import List from '../../../../components/list/list.svelte'
  import RadioButton from '../../../../components/radio-button/radio-button.svelte'
  import { parseNumber } from '../../../../utils/parseNumber/parseNumber'
  import type { Trackable } from '../../Trackable.class'
  import { Interact } from '../../../../store/interact'
  import { showToast } from '../../../../components/toast/ToastStore'
  import { PointerStore } from '../../../pointers/pointer-store'
  import { PointerClass } from '../../../pointers/pointer-class'
  import { updatePlan } from '../../../plan/PlanStore'
  import { addTask, deleteTask } from '../../../plan/plan-tasks'
  import { isDateKey, toDateKey, todayKey } from '../../../plan/plan-dates'
  import { createTask, dayLabel } from '../../../plan/plan-task-actions'

  let { trackable = $bindable() } = $props<{ trackable: Trackable }>()

  let reminderEnabled = $state(trackable.ptr.reminder)
  // Round 11: "on that day" lives in Plan as tasks. A pointer that already has a reminder
  // keeps it (and can move it to Plan); new reminders are planned as tasks with ^tag.
  const hadReminder = !!trackable.ptr.reminder
  let moving = $state(false)
  const pointerTag = $derived(`${trackable.ptr?.tag || ''}`.replace(/^\^+/, ''))

  // A task about this pointer starts with its emoji and colour
  const look = () => ({ ...(trackable.emoji ? { emoji: trackable.emoji } : {}), ...(trackable.color ? { color: trackable.color } : {}) })
  const planTask = () => createTask(todayKey(), { text: `^${pointerTag} `, ...look() })

  const reminderDay = () => {
    const d: any = trackable.ptr.reminderdate
    if (typeof d === 'string' && isDateKey(d)) return d
    const date = new Date(d)
    return isNaN(date.getTime()) ? todayKey() : toDateKey(date)
  }

  /** The task is created first; then the reminder is turned off. Both happen, or neither. */
  const moveToPlan = async () => {
    if (moving || !pointerTag) return
    moving = true
    const on = reminderDay()
    let taskId = ''
    try {
      await updatePlan((plan) => {
        const r = addTask(plan, { text: `^${pointerTag}`, on, ...look() })
        taskId = r.id
        return r.plan
      })
    } catch (e: any) {
      moving = false
      Interact.alert('Not moved', e?.message || `${e}`)
      return
    }
    try {
      // A PointerClass, never a plain copy: the store serializes items with `asObject`,
      // and a plain object was written as null (the pointer was lost)
      await PointerStore.upsert(new PointerClass({ ...JSON.parse(JSON.stringify(trackable.ptr)), reminder: false }))
      reminderEnabled = false
      trackable.ptr.reminder = false
      showToast({ message: `Moved to Plan: ^${pointerTag} · ${dayLabel(on)}`, timeout: 3000 })
    } catch (e: any) {
      await updatePlan((plan) => deleteTask(plan, taskId)).catch(() => {})
      Interact.alert('Not moved', e?.message || `${e}`)
    } finally {
      moving = false
    }
  }

  $effect(() => {
    // Sync reminder state back to trackable, preserving PointerClass structure
    trackable.ptr.reminder = reminderEnabled
  })
</script>


<List solo>
  <Input 
    type="textarea"
    label="Provide background of pointer"
    placeholder="..please enter description"
    bind:value={trackable.ptr.description}
    rows={5} 
    on:change = {(evt) => {
      trackable.ptr.description = (evt.detail)
      console.log(evt.detail)
    }} >
    
    
  </Input>
  </List>
  <div class="mb-4" />
  {#if hadReminder}
  <List solo>
  <ListItem bottomLine={70}>
    <div>
      <h1 class="line-clamp-1">Do you want to activate a reminder for this pointer?</h1>
    </div>
    <RadioButton slot="right" bind:checked={reminderEnabled} />
  </ListItem>
</List>
<div class="mb-4" />
<List solo>
  <Input
    type="date"
    disabled={!reminderEnabled}
    label="Provide next reminder date"
    placeholder="01/01/2099"
    bind:value={trackable.ptr.reminderdate}
    rows={1}
  />
</List>
{#if reminderEnabled}
  <div class="mb-2"></div>
  <List solo>
    <button type="button" class="pointer-plan-btn" onclick={moveToPlan} disabled={moving}>Move to Plan</button>
  </List>
  <p class="list-note">Makes this reminder a task in Plan on its day (with ^{pointerTag}) and turns the reminder off.</p>
{/if}
{:else}
<List solo>
  {#if pointerTag}
    <button type="button" class="pointer-plan-btn" onclick={planTask}>Plan a task with ^{pointerTag}…</button>
  {:else}
    <p class="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">Save the pointer first, then plan tasks with it here.</p>
  {/if}
</List>
{/if}
<p class="list-note">
  A pointer groups related notes, so you can find them together later: put ^{pointerTag || 'pointer'} in any note.
  To do something on a given day, plan a task with it: when you finish the task (done or not), its note joins
  this pointer. Example: ^healthcheck for your yearly check-ups, with a task on the day of the next one.
</p>

<style lang="postcss" global>
  .pointer-plan-btn {
    @apply w-full text-left px-4 py-3 font-semibold text-primary-700 dark:text-primary-300;
    min-height: 48px;
  }
  .pointer-plan-btn:active {
    background-color: rgba(var(--nomie-gray-500), 0.15);
  }
  .pointer-plan-btn:disabled {
    opacity: 0.5;
  }
</style>
