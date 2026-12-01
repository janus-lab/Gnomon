<svelte:options runes={true} />

<script lang="ts">
  // Svelte
  import { createEventDispatcher } from 'svelte'

  // components

  import NInput from '../../../components/input/input.svelte'

  // Modules

  import PositivityCondition from '../../../modules/tracker/positivity-condition'

  // Stores

  import { Lang } from '../../../store/lang'

  import dayjs from 'dayjs'

  import { Ordinal } from '../../../utils/ordinal/ordinal'
  import ListItem from '../../../components/list-item/list-item.svelte'

  import Divider from '../../../components/divider/divider.svelte'
  import appConfig from '../../../config/appConfig'
  import { Prefs } from '../../../domains/preferences/Preferences'
  import { saveTrackable, TrackableStore } from '../../trackable/TrackableStore'
  import { openScoreEditor } from '../../positivity-editor/PositivityEditorStore'
  import type TrackerClass from '../../../modules/tracker/TrackerClass'
  import { wait } from '../../../utils/tick/tick'
  import { showToast } from '../../../components/toast/ToastStore'

  const { tracker = undefined, className = '' } = $props<{ tracker?: TrackerClass, className?: string }>()

  const dispatch = createEventDispatcher()

  // The select has its own value: bound straight to tracker.score, a tracker without a
  // positivity got the first option ("Awful", -2) written into it just by opening the editor,
  // and saved with it. Unset shows as Neutral; only a choice made here changes the tracker.
  const shown = (score: any) => (score === undefined || score === null || score === '' ? '0' : `${score}`)
  let selected = $state(shown(tracker?.score))
  $effect(() => {
    selected = shown(tracker?.score)
  })

  let state = $state({
    showConditionForm: false,
    genesisCalc: new PositivityCondition({}),
    selectedIndex: -1,
  })

  // const getTrackerInput = async () => {
  //   const response = await Interact.trackerInput(tracker, {
  //     value: state.genesisCalc.v,
  //     allowSave: false,
  //   })
  //   if (response.value) {
  //     state.genesisCalc.v = response.value
  //   }
  // }

  const methods = {
    async change() {
      await wait(50)
      dispatch('trackerChange', tracker)

      if (tracker.score == 'custom' && !tracker.score_calc) {
        await wait(10)
        openScoreEditor({
          trackable: tracker.toTrackable(),
          show: true,
          onComplete(calc) {
            tracker.score_calc = calc
          },
        })
      }
    },
    newCondition() {
      state.showConditionForm = true
      methods.change()
    },
    getDays() {
      let days = []
      for (let i = 0; i < 31; i++) {
        days.push({
          value: Ordinal(i + 1),
          index: i + 1,
        })
      }
      return days
    },
    getHours() {
      let hours = []
      for (let i = 0; i < 24; i++) {
        let date = dayjs().startOf('day').add(i, 'hour')

        hours.push({
          value: $Prefs.use24hour ? date.format('HH:mm') : date.format('h:mm a'),
          index: i + 1,
        })
      }
      return hours
    },
    saveCondition() {
      tracker.score_calc = tracker.score_calc || []
      tracker.score_calc.push({ ...state.genesisCalc })
      state.showConditionForm = false
      methods.change()
    },
    async save() {
      let saved = await saveTrackable({
        trackable: tracker.toTrackable(),
        known: $TrackableStore.trackables,
        permissions: {},
      })
      if (saved) {
        dispatch('save', tracker)
        showToast({ message: `${tracker.label} saved` })
      }
    },
    removeCondition(index) {
      tracker.score_calc = tracker.score_calc.filter((row, ind) => {
        return ind !== index
      })
      methods.change()
    },
  }
</script>

{#if tracker}
  <div class={className}>
      <NInput
        listItem
        type="select"
        bind:value={selected}
        placeholder="Select a Positivity"
        on:change={(e: any) => {
          // NInput sends a select's chosen value as the detail
          if (typeof e?.detail === 'string') selected = e.detail
          tracker.score = selected
          methods.change()
        }}
        label={Lang.t('tracker.positivity', 'Positivity')}
      >
        {#each appConfig.positivity as positivity}
          <option value={`${positivity.score}`}>{positivity.emoji} {positivity.label}</option>
        {/each}
        <option value="custom">🛠 {Lang.t('general.customize', ' Custom')}</option>
      </NInput>
    {#if tracker.score === 'custom'}
      <section class="points-editor">
        {#if !state.showConditionForm}
          <Divider center />
          <ListItem
            on:click={() => {
              openScoreEditor({
                show: true,
                trackable: tracker.toTrackable(),
                onComplete(scoreCalc) {
                  tracker.score_calc = scoreCalc
                },
              })
            }}
          >
            <div class="text-center text-primary-500">Edit {tracker.score_calc?.length || ''} Conditions</div>
          </ListItem>
        {/if}
      </section>
    {/if}
  </div>
{/if}

<style lang="postcss">
  .pos-label {
    font-size: 1.2em;
    display: none;
    min-width: 70px;
    text-transform: uppercase;
    text-align: center;
  }
</style>
