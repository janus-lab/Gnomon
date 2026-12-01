<svelte:options runes={true} />

<script lang="ts">
  import BulbSolid from './../../n-icons/BulbSolid.svelte'

  import IonIcon from '../../components/icon/ion-icon.svelte'
  import Container from '../../components/container/container.svelte'
  import { slide } from 'svelte/transition'
  import { quintOut } from 'svelte/easing'
  /**
   * Capture Log
   *
   * The Component used to construct a new log.
   *
   */

  // Svelte
  import { onMount, untrack } from 'svelte'

  // import { slide } from "svelte/transition";

  import './capture-log.css'
  //Components

  import dayjs from 'dayjs'

  import { wait } from '../../utils/tick/tick'

  // Stores
  import { Interact } from '../../store/interact'

  import { LedgerStore, LedgerStoreSaving, saveLog } from '../../domains/ledger/LedgerStore'
  import { takeAndSave } from './capture-save'
  import { startSaveTiming } from '../../modules/perf/save-timings'
  import { ActiveLogStore, clearHighlightedTrackers, noteTimeSource, setCaptureLogDate } from './CaptureLogStore'
  /** Save asks which time to use when typing began at least this long ago */
  const NOTE_TIME_ASK_MS = 5 * 60 * 1000

  import { Lang } from '../../store/lang'

  import extract from '../../utils/extract/extract'
  import { getEmojiFromScore } from '../../utils/positivity/positivity'

  import { ExpandOutline } from '../../components/icon/nicons'

  import CaptureDatePicker from './capture-date-picker.svelte'

  import { Prefs } from '../preferences/Preferences'
  import type { Token } from '../../modules/tokenizer/lite'
  import { loadToday, TodayStore } from '../usage/today/TodayStore'

  import { TrackerStore } from '../tracker/TrackerStore'

  import { openLogEditor } from '../nomie-log/LogEditorStore'
  import ScoreNote from '../../modules/scoring/score-note'
  import MenuInline from '../../components/menu/menu-inline.svelte'
  import { getPositivityButtons } from '../board/boardActions'
  import throttle from 'lodash/throttle'
  import { Device } from '../../store/device-store'

  import { getPromptMenu, WritingPromptStore } from '../writing-prompts/useWritingPrompts'

  import type { PopMenuButton } from '../../components/pop-menu/usePopmenu'
  import CaptureTextarea from './capture-textarea.svelte'
  import { TrackableStore } from '../trackable/TrackableStore'
  import Button from '../../components/button/button.svelte'
  import { openPluginModal, PluginStore } from '../plugins/PluginStore'

  import TimeSelect from '../../components/time-select/time-select.svelte'
  import CaptureAddonMenuController from './capture-addon-menu-controller.svelte'
  import NomieAiButton from '../../components/aibutton2/NomieAiButton2.svelte'
  import { navigate } from '../../vendor/svelte-navigator'
  import { openModal } from '../../components/backdrop/BackdropStore2'
  import AIChatModal from '../ai/ai-chat-modal-compliant.svelte'

  // Consts

  let textarea: any
  let saving = $state(false)
  let saved = $state(false)
  let showDateSelector = $state(false)
  let isFocused = $state(false)
  /** The box's own Save is running (the time question may be open) */
  let saveBusy = false
  let showCaptureTextarea = $state(false)

  let promptMenu = $state<Array<PopMenuButton>>([])

  // Only update promptMenu on PluginStore changes, not WritingPromptStore (which getPromptMenu updates)
  $effect(() => {
    if ($PluginStore) {
      const newMenu: Array<PopMenuButton> = untrack(() => {
        return [
          ...getPromptMenu(),
          {
            title: 'Integrated Blockly',
            emoji: '📦',
            divider: true,
            click() {
              navigate('/nomie-blockly')
            },
          },
          ...$PluginStore
            .filter((p) => p.addToCaptureMenu && p.active)
            .map((p, index) => ({
              title: p.name,
              disabled: p.locked,
              divider: false,
              emoji: p.emoji,
              click() {
                openPluginModal(p)
              },
            })),
          {
            divider: true,
            click() {},
            component: CaptureAddonMenuController,
          },
        ]
      })
      // Only update if menu actually changed to avoid circular updates
      if (JSON.stringify(promptMenu) !== JSON.stringify(newMenu)) {
        promptMenu = newMenu
      }
    }
  })

  $effect(() => {
    if ($LedgerStoreSaving) {
      saving = true
    } else {
      saving = false
    }
  })

  /**
   * If TodayStore is on a Different Day
   * Adjust the Active Log end date
   */

  $effect(() => {
    const viewing = $TodayStore.date
    // Only TodayStore is followed: the writes below must not make the box's every keystroke
    // run this again
    untrack(() => {
      const setEnd = (end: Date | null) => {
        const now = $ActiveLogStore.end ? new Date($ActiveLogStore.end).getTime() : null
        if (now !== (end ? end.getTime() : null)) ActiveLogStore.update((st) => ({ ...st, end }))
      }
      if (viewing.format('YYYY-MM-DD') !== dayjs().format('YYYY-MM-DD')) {
        // Track shows another day: the note goes there (unless a time was picked)
        if (noteTimeSource.value !== 'picked') {
          setEnd(viewing.toDate())
          noteTimeSource.value = 'day'
        }
      } else if (noteTimeSource.value === 'day') {
        // Back on today (or the day changed while the box was open: Track showed yesterday
        // until today loaded). The note no longer follows yesterday: it takes its time from typing
        setEnd(null)
        noteTimeSource.value = null
      }
    })
  })

  /**
   * Is the Form Populated?
   */
  let isPopulated = $derived($ActiveLogStore.note?.trim().length > 0)

  /**
   * Active Dates Formatted
   */
  let dateTimeFormat = $state($Prefs.use24hour ? 'HH:mm' : 'h:mm a')
  let selectedDateFormated = $derived(dayjs(new Date($ActiveLogStore.end || new Date().getTime())).format(dateTimeFormat))

  /**
   * Typing began 5 or more minutes ago: save with that time or with the time now?
   * 'keep' and 'now' come from the two buttons; closing the menu is 'cancel'.
   */
  const askNoteTime = (): Promise<'keep' | 'now' | 'cancel'> => {
    const end = $ActiveLogStore.end ? new Date($ActiveLogStore.end) : null
    if (noteTimeSource.value !== 'typing' || !end || Math.abs(Date.now() - end.getTime()) < NOTE_TIME_ASK_MS) return Promise.resolve('keep')
    const now = dayjs()
    const fmt = (d: dayjs.Dayjs) => (d.isSame(now, 'day') ? d.format(dateTimeFormat) : d.format(`ddd ${dateTimeFormat}`))
    const started = fmt(dayjs(end))
    return new Promise((resolve) => {
      let answered = false
      const answer = (a: 'keep' | 'now' | 'cancel') => {
        if (answered) return
        answered = true
        resolve(a)
      }
      Interact.popmenu({
        id: 'note-time',
        title: `You started this note at ${started}`,
        buttons: [
          { title: `Now: ${fmt(now)}`, click: () => answer('now') },
          { title: `When you started: ${started}`, click: () => answer('keep') },
        ],
        onClose: () => answer('cancel'),
      })
    })
  }

  /**
   * The note's time: set when typing begins (noteTimeSource 'typing'; Save asks if it is 5+
   * minutes old, askNoteTime). An empty box takes the time again on focus; a note with text
   * keeps its time, also after the box was re-created (Timeline, the day change).
   */
  const setFocused = () => {
    showCaptureTextarea = true
    const src = noteTimeSource.value
    if (!$ActiveLogStore.end || (!isPopulated && src !== 'picked' && src !== 'day')) {
      setCaptureLogDate(new Date().getTime())
      noteTimeSource.value = 'typing'
    }
    isFocused = true
  }

  // $: if(!showCaptureTextarea && $ActiveLogStore.note?.length) {
  //   showCaptureTextarea = true;
  // }

  /**
   * Toggle a Custom Location
   * Let the user select a custom location
   * for this log, or clear if if the user
   * already has a location selected
   */
  const toggleCustomLocation = async () => {
    if ($ActiveLogStore.lat) {
      ActiveLogStore.update((s: any) => {
        return {
          ...s,
          ...{ lat: undefined, lng: undefined, location: undefined },
        }
      })
    } else {
      let location: any = await Interact.pickLocation()
      if (location) {
        ActiveLogStore.update((s) => {
          s.lat = location.lat
          s.lng = location.lng
          s.location = location.name
          return s
        })
      }
    }
  }


  /**
   * Monitor Note Change
   *
   * Monitor when Note Content Changes
   * Throttle this call so it doesn't get
   * triggered too often
   * */
  let clearMonitor: any
  const monitorNoteChange = (evt) => {
    clearTimeout(clearMonitor)
    clearMonitor = setTimeout(() => {
      showCaptureTextarea = true
      let parsed: Array<Token>;
      ActiveLogStore.update((s) => {
        parsed = extract.parse(s.note)
        // Calculate Score
        s.score = ScoreNote(s.note, new Date(), $TrackerStore)
        return s
      });
      // Highligh any visuble tracker buttons
      highlightSelectedTrackers(parsed || [])
    }, 500)
  }

  /**
   * Highlight Any Trackables
   * that are in the current Note
   * @param items
   */
  const highlightSelectedTrackers = (items: Array<Token>) => {
    clearHighlightedTrackers()
    for (let i = 0; i < items.length; i++) {
      const token = items[i]
      try {
        const button = document.querySelector(`button#${token.type}-${token.id}`)
        if (button) button.classList.add('in-note')
      } catch (e) {}
    }
  }

  const methods = {
    /**
     * Save Log
     * Capture Forms Save Log main function
     * This is important!
     */
    async logSave() {
      // Save button and Ctrl+Enter: one save at a time, never the same note twice (its own
      // flag: 'saving' also follows the ledger, which other saves finish)
      if (saveBusy || saving) return
      if (!($ActiveLogStore.note || '').trim()) return
      saveBusy = true
      saving = true
      try {
        // Nomie dates a note when typing began; 5+ minutes later, ask which time to use
        const when = await askNoteTime()
        if (when === 'cancel') return // the menu was closed: nothing saved, the note stays
        if (when === 'now') setCaptureLogDate(new Date())
        const timing = startSaveTiming('Capture box')
        // The box is emptied at once (a second tap finds nothing to save twice) and gets the
        // text back if the write fails, as tracker taps do. A delayed clear used to wipe
        // what was typed in the next second, and let a quick second tap save the note again.
        const saved = await takeAndSave(ActiveLogStore, '', (log) => saveLog(log, { timing }))
        if (saved) resetBox()
      } finally {
        saveBusy = false
        saving = false
      }
    },

    /**
     * On Key Press
     * Process each of the events
     * - look for modifier+enter to save
     * - look for +,#,@ to give auto complete
     */
    keyPress(evt) {
      let event = evt.detail
      // If enter + shift
      if (event.key === 'Enter' && event.getModifierState('Shift')) {
        event.preventDefault()
        // If enter + modify er
      } else if (event.key === 'Enter' && (event.getModifierState('Control') || event.getModifierState('Meta'))) {
        methods.logSave()
        // All other keyboard events
      } else if (event.key === 'Escape') {
        confirmClear()
        event.preventDefault()
        event.stopPropagation()
        // All other keyboard events
      }
    },
    async clear(scroll: boolean = false) {
      await wait(100)
      ActiveLogStore.clear()
      noteTimeSource.value = null
      showDateSelector = false
      isFocused = false
      showCaptureTextarea = false
      setTimeout(() => {
        showDateSelector = false
        loadToday({
          knownTrackables: $TrackableStore.trackables,
          date: dayjs(),
        })
        // console.log("Scrolling to Top capture log")
        if (scroll) {
          Device.scrollToTop()
        }
      }, 120)
    },
  }

  /** After the box's own save: the box closes and Track shows today (the text is already gone) */
  const resetBox = () => {
    showDateSelector = false
    isFocused = false
    showCaptureTextarea = false
    setTimeout(() => {
      loadToday({ knownTrackables: $TrackableStore.trackables, date: dayjs() })
    }, 120)
  }

  // Hooks live as long as this box: each Track/Timeline visit and each day change creates a new
  // one, and they used to pile up. The saved-log hook clears the box only when what was saved
  // is the note in it (the full editor opened from the box); a save from Plan, a workout or the
  // log editor used to wipe a note being typed here.
  onMount(() => {
    const offSaved = LedgerStore.hook('onLogSaved', (log) => {
      const inBox = ($ActiveLogStore.note || '').trim()
      if (inBox && `${log?.note || ''}`.trim() === inBox) setTimeout(() => methods.clear(), 100)
    })
    const offAdd = ActiveLogStore.hook('onAddElement', () => monitorNoteChange({}))
    return () => {
      if (typeof offSaved === 'function') offSaved()
      if (typeof offAdd === 'function') offAdd()
    }
  })

  // When a tag is added by a button or other service
  // ActiveLogStore.hook('onAddTag', (res) => {
  //   // add space to the end.
  //   console.log("Whatt's this?")
  //   setTimeout(() => {
  //     // if (textarea) {
  //     //   textarea.value = textarea.value
  //     // }
  //     // adjust textarea size

  //   }, 10)
  // })
  const confirmClear = async () => {
    if ($ActiveLogStore.note?.length > 0) {
      const confirmed = await Interact.confirm('Discard this note?')
      if (confirmed) {
        methods.clear(true)
      }
    } else {
      methods.clear()
    }
  }

  const eventDateChange = (e: CustomEvent) => {
    $ActiveLogStore.end = dayjs(e.detail).toDate()
    noteTimeSource.value = 'picked'
    loadToday({
      knownTrackables: $TrackableStore.trackables,
      date: dayjs(e.detail),
    })
  }

  const { className } = $props()

  function goToAiInsights() {
    openModal({
      id: 'ai-chat-modal',
      position: 'fullscreen',
      component: AIChatModal,
      componentProps: { id: 'ai-chat-modal' },
      tappable: true
    })
  }
</script>

<div class="capture-wrapper {className} relative" id="note-capture">
  <!-- 
    AUTO COMPLETE RESULTS
  -->
  <Container>
    <div
      class="save-progress {saved ? 'saved' : ''}
        {saving ? 'saving' : ''}
        {$LedgerStoreSaving ? 'saving' : ''}"
    />

    <div class="capture-log" class:negative={$ActiveLogStore.score < 0} class:positive={$ActiveLogStore.score > 0}>
      <div class="p-0 relative">
        {#if !isPopulated}
          <div class="absolute right-1 -top-1 flex items-center gap-0 ">
            <MenuInline
              compact
              buttonStyle="width:40px !important;{!$Prefs.ai?.enabled ? 'position: relative; top: 8px;' : ''}"
              y="top"
              x="right"
              id="prompt-button"
              buttonClass="stiff block max-w-8 h-8 w-8 z-40  text-primary bg-transparent rounded-full"
              menuButtons={promptMenu}
            >
              <IonIcon icon={BulbSolid} size={22} />
            </MenuInline>
            {#if $Prefs.ai?.enabled}
              <div class="-ml-3">
                <NomieAiButton
                  size="36px"
                  label="AI Insights"
                  onclick={goToAiInsights}
                />
              </div>
            {/if}
          </div>
        {/if}

        <!-- Note Input -->
        <div
          class="mask-textarea min-h-10  {isFocused ? 'focused' : 'blurred'}
          {isPopulated ? 'populated' : 'empty'}"
        >
          <!-- Date Time Selection -->

          <div
            data-placeholder={Lang.t('general.whats-up', "What's up?")}
            class=" mask-textarea-wrapper  top-section mock-textarea"
          >
            <CaptureTextarea
              bind:value={$ActiveLogStore.note}
              aria-label="Note entry field"
              id="textarea-capture-note"
              class="overflow-y-scroll"
              placeholder={isPopulated || isFocused ? Lang.t('general.whats-up', "What's up?") : ''}
              disabled={saving || saved}
              bind:this={textarea}
              on:input={monitorNoteChange}
              on:keydown={methods.keyPress}
              on:focus={() => {
                setFocused()
              }}
              on:blur={() => {
                // isFocused = false
              }}
              on:paste={methods.keyPress}
            />
          </div>

          <!-- Toolbar for advanced options -->
          <!-- transition:fly={{ y: -47, duration: 200, opacity: 0, easing: quadInOut }} -->
          {#if isFocused || isPopulated}
            <section aria-label="Note tools" class="bottom-section">
              <div class="flex-grow flex items-center space-x-1 py-1 px-0">
                <!-- Positivity Selector -->
                <div>
                  <MenuInline
                    id="pos-menu"
                    buttonClass="text-xl rounded-full flex-shrink-0 focus:bg-gray-500 focus:bg-opacity-20 rounded-md flex items-center justify-center"
                    menuButtons={getPositivityButtons($ActiveLogStore.score, (score) => {
                      $ActiveLogStore.score = score.score
                    })}
                    y="bottom"
                  >
                    <span class="w-8 dark:text-gray-300">{getEmojiFromScore($ActiveLogStore.score, true)}</span>
                  </MenuInline>
                </div>

                <!-- Pick a custom location -->
                <button
                  class="flex relative px-1 rounded-lg items-center mx-0 text-2xl {$ActiveLogStore.lat
                    ? ''
                    : 'opacity-50'}"
                  aria-label="Location and Date settings"
                  on:click={toggleCustomLocation}
                >
                  🗺 {#if $ActiveLogStore.lat}<span class="dot far-right positive -right-2" />{/if}
                </button>

                <button
                  aria-label="Expand Note"
                  class="clear-button flex items-center"
                  on:click={async (evt) => {
                    evt.preventDefault()
                    evt.stopPropagation()
                    openLogEditor($ActiveLogStore)
                    // confirmClear()
                  }}
                >
                  <IonIcon icon={ExpandOutline} size={22} className="text-gray-500" />
                </button>
              </div>

              <TimeSelect
                className="stiff"
                bind:value={$TodayStore.date}
                is24Hour={$Prefs.use24hour}
                showDateButton={true}
                dateButtonClass={showDateSelector ? 'dark:text-primary-400 text-primary-600' : ''}
                on:dateClick={() => {
                  showDateSelector = !showDateSelector
                }}
                on:change={(evt) => eventDateChange(evt)}
              />

              <!-- {#if $LedgerStoreSaving}
                <button disabled id="save-log-button" aria-label="Save Note" class="save-button">
                  <span class="md:text-lg mr-2">Saving</span>
                  <NSpinner size={20} />
                </button>
              {:else}
                <button id="save-log-button" aria-label="Save Note" class="save-button" on:click={methods.logSave}>
                  <span class="md:text-lg">Save</span>
                  <IonIcon icon={PaperPlaneSolid} size={18} className="ml-1 text-white " />
                </button>
              {/if} -->
            </section>
          {/if}
          {#if showDateSelector}
            <div transition:slide|global={{ delay: 250, duration: 300, easing: quintOut }}>
              <CaptureDatePicker
                bind:time={$TodayStore.date}
                is24Hour={$Prefs.use24hour}
                on:change={(e) => eventDateChange(e)}
              />
            </div>
          {/if}
        </div>
      </div>
    </div>
  </Container>
  {#if isFocused || isPopulated}
    <!-- transition:slide|global={{ delay: 75, duration: 75, easing: quintOut }} -->
    <div class="glass absolute -bottom-14 xl:-bottom-8 z-50 h-14 w-full pt-2">
      <Container>
        <div class=" xl:ml-auto xl:w-80 grid grid-cols-2 justify-center gap-4 items-center px-4">
          <Button
            className="bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300"
            on:click={() => confirmClear()}>{Lang.t('general.cancel', 'Cancel')}</Button
          >
          {#if $LedgerStoreSaving}
            <Button className="bg-green-500 text-white" disabled>{Lang.t('general.saving', 'Saving')}...</Button>
          {:else}
            <Button className="bg-green-500 text-white" on:click={methods.logSave}
              >{Lang.t('general.save', 'Save')}</Button
            >
          {/if}
        </div>
      </Container>
    </div>
  {/if}
</div>

<!-- <Backdrop id="positivty-selector" visible={showPositivitySelector}>
  <PositivitySelector
    className="bg-primary-500 shadow-2xl"
    size="lg"
    id="score"
    showClose={true}
    on:close={() => {
      showPositivitySelector = false
      refocus()
    }}
    bind:score={$ActiveLogStore.score}
    on:change={(evt) => {
      ActiveLogStore.update((s) => {
        s.score = evt.detail
        return s
      })
      showPositivitySelector = false
      refocus()
    }}
  />
</Backdrop> -->
<style global>
  .tribute-container {
    z-index: 8000;
  }
  .tribute-container ul {
    @apply bg-white shadow-md rounded-md;
    @apply overflow-hidden;
  }
  .tribute-container ul li {
    @apply px-2 py-1;
    @apply cursor-pointer;
  }
  .tribute-container ul li:hover,
  .tribute-container ul li.highlight {
    @apply text-white;
    background-color: rgb(var(--nomie-highlight));
  }
</style>
