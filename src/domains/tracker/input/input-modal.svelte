<svelte:options runes={true} />

<script lang="ts">
  import NoteCombo from './note-combo.svelte'

  /**
   * Tracker Input Mege Component
   * This is a beast... Brace yourself.
   * Officialy "walk through" - Nov 2 2019
   *
   * Update: Feb 2022 - starting to get a handle on this thing 3 years later!
   * Moved a bunch of the logic into its own domain. Today is a big
   * cleanup and moving it to a new Backdrop2 modal
   */

  // svelte

  // Components

  //Container for Slider (range), Keypad and Timer
  import SliderInput from './slider.svelte'
  import PickerInput from './picker.svelte'
  import NTimer from './timer.svelte'
  import HabitInput from './habit.svelte'

  import NCalculator from '../../../components/calculator/calculator.svelte'

  // Utils

  // Stores

  import { Lang } from '../../../store/lang'

  import Button from '../../../components/button/button.svelte'
  import ToolbarGrid from '../../../components/toolbar/toolbar-grid.svelte'
  import type { TrackerInputProps } from './TrackerInputStore'
  import type TrackerClass from '../../../modules/tracker/TrackerClass'
  import { Device } from '../../../store/device-store'
  import InputModalFooter from './input-modal-footer.svelte'
  import IonIcon from '../../../components/icon/ion-icon.svelte'
  import { MoreVertical } from '../../../components/icon/nicons'

  import KeyDown from '../../../modules/keyDown/keyDown.svelte'
  import { openTrackableEditor } from '../../trackable/trackable-editor/TrackableEditorStore'
  import { startTimer, stopTimer, resetTimer } from '../TrackerStore'
  import BackdropModal from '../../../components/backdrop/backdrop-modal.svelte'
  import { closeModal } from '../../../components/backdrop/BackdropStore2'
  import type { TrackerInputResponseType } from './tracker-input-utils'
  import { ExerciseStore } from '../../exercise/ExerciseStore'
  import { activeSession } from '../../exercise/workout-model'
  import { lastValueOf } from '../include-context'
  import is from '../../../utils/is/is'

  // Props

  let tracker = $state<TrackerClass | undefined>(undefined)
  // This Timer runs a workout (domains/exercise): Save here ends the workout with this
  // time; Insert would put the time in the note box while the workout keeps running,
  // and Finish would then record it a second time, so Insert is not offered.
  const workoutTimer = $derived(
    !!tracker && tracker.type === 'timer' && activeSession($ExerciseStore.file)?.timer?.trackerId === tracker.id
  )
  let manual = $state(false)
  /** The number pad starts again when a quick amount is picked */
  let calcKey = $state(0)
  /** The value is the last amount used (not a default): the first key press replaces it */
  let fromLast = $state(false)
  /** A quick amount was tapped: the keypad's first key replaces it */
  let chipPicked = $state(false)
  let nextLabel = $state(undefined)
  let saveLabel = $state('Save')

  let data = $state({
    value: null, // holds current value
    ready: false,
    suffix: '',
    calcUsed: false, // when it's ready
    editing: false,
    saving: false,
    note: undefined as undefined | string,
  })

  let { value = $bindable(), id, payload } = $props()

  $effect(() => {
    nextLabel = payload?.nextLabel
  })

  // Set up the Methods
  const methods = {
    // When the Save is hit
    onSave() {
      // Dispatch value and tracker
      if (!data.saving) {
        data.saving = true
        const results: TrackerInputResponseType = {
          value: data.value,
          tracker: tracker,
          suffix: data.suffix,
          action: 'save',
          note: `#${tracker.tag}${data.value ? `(${data.value})` : ``} ${tracker.getIncluded(data.value)}`.trim(),
        }
        // dispatch('save', results)
        // Only a timer has time to reset: for every other type this rewrote trackers.json (and
        // reloaded all trackers) on each save, alongside the entry's own write
        if (tracker.type === 'timer') resetTimer(tracker)
        payload.onComplete(results)
        closeModal(id)
        data.saving = false
      }
    },
    // When Add is hit
    onAdd() {
      // Dispatch add
      if (tracker.type === 'timer') resetTimer(tracker)
      payload.onComplete({
        value: data.value,
        action: 'add',
        tracker: tracker,
        suffix: data.suffix,
        note: `#${tracker.tag}${data.value ? `(${data.value})` : ``} ${tracker.getIncluded(data.value)}`.trim(),
      })
      closeModal(id)
    },
    async onCancel() {
      if (tracker.type === 'timer' && !tracker.started) {
        await resetTimer(tracker)
      }
      closeModal(id)
    },
    // When the user starts the time
    async startTimer() {
      // Start the Timer for this tracker
      tracker = await startTimer(tracker)
      methods.onCancel()
    },
    // Stop the Timer
    async stopTimer() {
      // Get the Seconds between now and when the tracker started
      if (tracker.started) {
        tracker = await stopTimer(tracker)
        data.value = tracker.timeTracked
      }
    },
  }

  function editTracker() {
    openTrackableEditor(tracker.toTrackable())
    // TrackerStore.trackerOptions(tracker, {
    //   click() {
    //     Interact.dismissTrackerInput()
    //   },
    // })
    // Interact.editTracker(tracker);
  }

  const initialize = () => {
    tracker = payload.tracker

    // If the value changes, and no data.value exists.
    if (value && data.value !== undefined) {
      data.value = value
    } else if (tracker.type === 'value' && !is.truthy(tracker.default) && lastValueOf(tracker.tag) !== undefined) {
      // No default set: start at the last amount used (spec ALSO_INCLUDE §6); the first key replaces it
      data.value = lastValueOf(tracker.tag)
      fromLast = true
    } else if (tracker.type === 'range') {
      // A default of 0 is a value (a range from -5 to 5 opened at -5); no default: the minimum
      const d = `${tracker.default ?? ''}`.trim()
      data.value = d !== '' && Number.isFinite(Number(d)) ? Number(d) : undefined
    } else {
      data.value = tracker.default || 0
    }

    if (payload.retrospective) {
      manual = true
    }

    setTimeout(() => {
      data.ready = true
    }, 12)
  }

  initialize();
</script>

<BackdropModal className="tracker-input-modal">
  <KeyDown
    on:Escape={() => {
      methods.onCancel()
    }}
    on:key={(key) => {
      if (key.detail == 'Enter') {
        methods.onSave()
      }
    }}
  />
  <header slot="header">
    <ToolbarGrid>
      <span class="animate line-clamp-1 up text-md ntitle {data.ready ? 'visible' : 'hidden'}">
        <!-- <span style="color:{tracker.color}" class="mr-1">
          {tracker.emoji}
        </span> -->
        {tracker.label}
      </span>
      <div slot="right">
        <Button icon on:click={editTracker}>
          <IonIcon icon={MoreVertical} size={26} className="text-primary-500" />
        </Button>
      </div>
    </ToolbarGrid>
  </header>
  {#if payload.tracker}
    <main class=" relative z-20 {tracker.type === 'range' ? 'filler' : 'h-full'}">
      <!-- Is the data ready -->
      {#if data.ready === true}
        <!-- Slide in the input -->
        <div class="input-modal filler h-full type-{tracker.type}">
          {#if tracker.type === 'range'}
            <SliderInput
              {tracker}
              value={(data.value === undefined || data.value === null || data.value === '' ? tracker.min : data.value) + ''}
              min={(tracker.min || 0) + ''}
              max={(tracker.max || 0) + ''}
              on:change={(value) => {
                data.value = value.detail
              }}
            />
          {:else if tracker.type === 'note'}
            <NoteCombo
              {tracker}
              on:note={(evt) => {
                data.suffix = evt.detail
                data.value = 1
              }}
            />
          {:else if tracker.type === 'picker'}
            <PickerInput
              {tracker}
              on:enterEdit={(evt) => {
                data.editing = true
              }}
              on:enterView={() => {
                data.editing = false
              }}
              on:change={(evt) => {
                data.suffix = evt.detail.join(' ')
              }}
            />
          {:else if tracker.type === 'value' || tracker.type === 'tick'}
            {#if tracker.type === 'value' && tracker.portions?.length}
              <!-- Quick amounts (spec ALSO_INCLUDE §6): a chip fills the value, Save saves it -->
              <div class="flex flex-wrap justify-center gap-2 px-4 pt-2" data-portions>
                {#each tracker.portions as portion}
                  <button
                    type="button"
                    data-portion={portion.value}
                    class="h-9 px-3 rounded-full text-sm font-medium border {Number(data.value) === portion.value
                      ? 'bg-primary-700 border-primary-700 text-white'
                      : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'}"
                    onclick={() => {
                      data.value = portion.value
                      // the first key after a quick amount replaces it, like a pre-filled last amount
                      chipPicked = true
                      calcKey++
                    }}>{portion.label} · {tracker.displayValue(portion.value)}</button
                  >
                {/each}
              </div>
            {/if}
            {#key calcKey}
              <NCalculator
                value={data.value}
                defaultEphemeral={fromLast || chipPicked}
                displayFormat={(input) => {
                  return tracker.displayValue(input || '')
                }}
                on:change={(changedValue) => {
                  data.value = changedValue.detail
                }}
              />
            {/key}
          {:else if tracker.type === 'timer'}
            {#if workoutTimer}
              <p class="text-xs text-center text-gray-500 dark:text-gray-400 px-6 pt-1" data-workout-timer-note>
                This timer runs your workout. Stop and Save here to finish it, or use the Workout screen.
              </p>
            {/if}
            <div
              style="min-height:{$Device.width > 500 ? '500px' : '30vh'}"
              class="filler flex items-center justify-center"
            >
              <NTimer
                {tracker}
                {manual}
                value={data.value}
                on:forceStart={methods.startTimer}
                on:change={async (event) => {
                  data.value = event.detail
                  tracker = await resetTimer(tracker, event.detail)
                }}
              />
            </div>
          {:else if tracker.type === 'habit'}
          <HabitInput
          {tracker}
          value={data.value}
          on:change={(value) => {
            data.value = value.detail
          }}
          
        />
          {:else}
            <div id="keypad-holder">
              <NCalculator
                {value}
                displayFormat={(input) => {
                  return tracker.displayValue(input || '')
                }}
                on:change={(value) => {
                  data.value = value.detail
                }}
              />
            </div>
          {/if}
        </div>
        <!-- <div class="h-20" /> -->
      {/if}
    </main>
  {/if}
  <InputModalFooter
    slot="footer"
    {tracker}
    bind:value={data.value}
    bind:saveLabel
    bind:nextLabel
    bind:allowSave={payload.allowSave}
    hideInsert={workoutTimer && payload.allowSave !== false}
    on:add={() => methods.onAdd()}
    on:startTimer={() => methods.startTimer()}
    on:stopTimer={() => methods.stopTimer()}
    on:cancel={() => methods.onCancel()}
    on:save={() => methods.onSave()}
    bind:saving={data.saving}
  />
</BackdropModal>

<style global lang="postcss">
  .tracker-input-modal {
    @apply bg-gray-200 h-full dark:bg-gray-800;
    @apply h-full;
  }

  .tracker-input {
    /* display: flex;
    flex-direction: column;
    justify-content: stretch;
    align-items: stretch;
    flex-grow: 1;
    height: 100%;
    @apply border-2 border-pink-500; */
  }
  .tracker-input .btn.w-25 {
    width: 30% !important;
  }
  .tracker-input .btn.w-25:first-child {
    margin-right: 10px;
  }
  .tracker-input .footer .btn {
    border-radius: 50px;
  }
  .tracker-input .edit-toggle {
    position: fixed;
    top: calc(var(--nomie-safe-top) + 20px);
    z-index: 1000;
  }

  .action-button {
    @apply rounded-full;
    @apply h-11;
    @apply flex;
    @apply items-center justify-center;
    @apply font-semibold;
    @apply text-lg;
    @apply flex-grow;
    @apply text-center;
    @apply transition-all;
    @apply transform;
  }
  /* Pressed: a little smaller. The ring is for keyboard focus only (it used to stay on
     the Save button after a tap, together with the smaller size) */
  .action-button:active {
    @apply scale-95;
  }
  .action-button:focus-visible {
    @apply ring-2 ring-primary-600;
  }
</style>
