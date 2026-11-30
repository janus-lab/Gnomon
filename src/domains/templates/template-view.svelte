<svelte:options runes={true} />

<script lang="ts">
  import { Prefs } from './../preferences/Preferences'
  import Title from './../../components/title/title.svelte'
  import Button from '../../components/button/button.svelte'

  import TrackablePill from '../trackable/trackable-pill.svelte'
  import { Trackable } from '../trackable/Trackable.class'
  import { Template } from './templates-utils'
  import { openTemplateEditor, TemplateStore, useTemplate } from './templates-svelte-helpers'
  import { TrackableStore } from '../trackable/TrackableStore'
  import { TrackerStore } from '../tracker/TrackerStore'
  import { ExerciseStore, loadExercise } from '../exercise/ExerciseStore'
  import { normalizeTemplateRoutines, planRoutineInstall, routineTrackers } from './template-routines'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import { showToast } from '../../components/toast/ToastStore'
  import nid from '../../modules/nid/nid'
  import { onMount } from 'svelte'

  const { template = $bindable(), copyable = false } = $props()

  onMount(() => {
    // For "already on this phone" (a failed read only hides that line)
    loadExercise().catch(() => undefined)
  })

  const templateTrackers = $derived.by(() => {
    const map: any = {}
    template.trackables.forEach((t) => {
      if (t.type === 'tracker' && t.tracker) map[t.tracker.tag] = t.tracker
    })
    return map
  })
  const routines = $derived(normalizeTemplateRoutines(template.routines))
  // The phone's trackers win over the template's (installing only adds)
  const routinePlan = $derived(
    $ExerciseStore.status === 'ready' ? planRoutineInstall(routines, $ExerciseStore.file, { ...templateTrackers, ...$TrackerStore }) : undefined
  )
  const routineView = $derived(
    routines.map((r) => {
      const all = { ...templateTrackers, ...$TrackerStore }
      const [timer, ...exercises] = routineTrackers(r, all)
      const skipped = routinePlan?.skipped.find((x) => x.id === r.id)
      return { r, timer, exercises: exercises.filter((t) => t.type === 'exercise'), kept: routinePlan?.kept.includes(r.id), skipped }
    })
  )
  const alreadyHere = $derived(
    [
      ...template.trackables.filter((t) => t.tag && $TrackableStore.trackables?.[t.tag]).map((t) => t.tag),
      ...routineView.filter((x) => x.kept).map((x) => x.timer?.label || x.r.timer.tag),
    ].filter((v, i, all) => all.indexOf(v) === i)
  )

  /** A copy of this built-in in Build, to change before installing */
  const copyToBuild = async () => {
    const raw = JSON.parse(JSON.stringify(template))
    const copy = new Template({ ...raw, id: nid(), trackables: (raw.trackables || []).map((t: any) => new Trackable(t)) })
    await TemplateStore.upsert(copy)
    await TemplateStore.init()
    showToast({ message: `${template.name} copied to Build` })
    closeModal('template-preview')
    openTemplateEditor(copy)
  }
</script>

<div class="template-view">
  <div class="grid grid-cols-1 mb-2 gap-2 items-center">
    <h1 class="text-2xl lg:text-4xl font-bold lg:col-span-8 text-solid">
      {template.name}
    </h1>
  </div>
  {#if template.description}
    <p class="text-sm text-gray-500 dark:text-gray-400">
      <span>{template.description}</span>
    </p>
  {/if}

  <Button
    on:click={() => useTemplate(template)}
    shape="rounded"
    color="primary"
    size="sm"
    className="w-full max-w-xs my-4">Use this Template</Button
  >
  {#if copyable}
    <Button on:click={() => copyToBuild()} primary clear size="sm" className="w-full max-w-xs -mt-2 mb-3">Copy to Build</Button>
  {/if}
  {#if alreadyHere.length}
    <p class="text-sm text-gray-500 dark:text-gray-400 mb-3" data-already-here>Already on this phone, kept as they are: {alreadyHere.join(', ')}</p>
  {/if}
  <hr class="mt-2 mb-4 dark:border-gray-700" />
  {#if template.trackables.length}
    <section>
      <Title className="mb-2">Trackables</Title>
      <div class="flex flex-wrap">
        {#each template.trackables as trackable}
          <TrackablePill solid hideValue size={32} trackable={new Trackable(trackable)} className="m-1" />
        {/each}
      </div>
    </section>
  {/if}
  {#if routineView.length}
    <section>
      <Title className="mb-2">Workout routines</Title>
      {#each routineView as x (x.r.id)}
        <div class="tv-routine" data-preview-routine={x.r.id}>
          <div class="ntitle">{x.timer?.emoji || '🏋️'} {x.timer?.label || `#${x.r.timer.tag}`}</div>
          <div class="text-xs text-gray-500 dark:text-gray-400">{x.exercises.map((t) => t.label || t.tag).join(' · ') || 'No exercises'}</div>
          {#if x.skipped}
            <div class="text-xs text-red-600 dark:text-red-400 font-medium">Won't be added: {x.skipped.reason}</div>
          {/if}
        </div>
      {/each}
    </section>
  {/if}
  {#if template.boards.length}
    <section>
      <Title className="mb-2">Tabs</Title>

      <div class="flex flex-wrap">
        {#each template.boards as board}
          <div class="pill">
            <div class="ntitle">{board.label}</div>
            <div class="text-xs text-gray-500 whitespace-nowrap">
              {board.elements.length} trackables
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}
  {#if template.dashboards.length}
    <section>
      <Title className="mb-2">Dashboards</Title>

      <div class="flex flex-wrap">
        {#each template.dashboards as board}
          <div class="pill">
            <div class="ntitle">{board.label}</div>
            <div class="text-xs text-gray-500 whitespace-nowrap">
              {board.widgets.length} widgets
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}
  {#if template.goals.length}
    <section>
      <Title className="mb-2">Goals</Title>

      <div class="flex flex-wrap">
        {#each template.goals as goal}
          <div class="pill">
            <div class="ntitle">{goal.tag} {goal.comparison} {goal.target}</div>
            <div class="text-xs text-gray-500 whitespace-nowrap" />
          </div>
        {/each}
      </div>
    </section>
  {/if}
  {#if template.pivots.length}
    <section>
      <Title className="mb-2">Pivots</Title>

      <div class="flex flex-wrap">
        {#each template.pivots as pivot}
          <div class="pill">
            <div class="ntitle">{pivot.emoji}{pivot.tag}</div>
            <div class="text-xs text-gray-500 whitespace-nowrap" />
          </div>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style scoped>
  .template-view section {
    @apply mb-2;
  }
  /* A routine: what it contains (not a control, so no chevron or button look) */
  .template-view .tv-routine {
    @apply bg-white dark:bg-gray-900 rounded-xl px-3 py-2 mb-2;
  }
</style>
