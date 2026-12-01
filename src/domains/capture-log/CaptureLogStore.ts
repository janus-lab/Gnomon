import Hooky from '../../modules/hooks/hooks'
import type { ITrackers } from '../../modules/import/import'
import NLog from '../nomie-log/nomie-log'
import NomieLog from '../nomie-log/nomie-log'
import type { NomieLogType } from '../nomie-log/nomie-log'
import ScoreNote from '../../modules/scoring/score-note'
import debounce from 'lodash/debounce'
import { openLogEditor } from '../nomie-log/LogEditorStore'
import { writable } from 'svelte/store'
import { clearCaptureDraft, readCaptureDraft, rememberCaptureDraft } from './capture-draft'

const activeLogInit = () => {
  let base: NomieLogType = {}
  // Start with empty time - let ledger set it one.
  base.end = null
  base.start = null
  // Text left in the capture box when the app was last closed (see capture-draft.ts)
  const draft = readCaptureDraft()
  if (draft) base.note = draft

  const { subscribe, set, update } = writable<NomieLogType>(base)
  subscribe((state) => rememberCaptureDraft(state?.note))

  const debouncedClear = debounce(() => {
    clearHighlightedTrackers()
    noteTimeSource.value = null
    update((state) => {
      state = {}
      state.start = null
      state.end = null

      return state
    })
  }, 500)

  const hooky = new Hooky()

  const methods = {
    clear: () => {
      // The draft goes at once: a saved note must not come back after a restart
      clearCaptureDraft()
      debouncedClear()
    },
    hook(hookType, func) {
      // pass to hooky; returns the remover (a component must remove its hooks when destroyed)
      return hooky.hook(hookType, func)
    },
    journal(log: NLog) {
      log = log instanceof NLog ? log : new NLog(log || {})
      openLogEditor(log)
      // Interact.toggleFocusedEditor()
    },
    updateNote(note) {
      update((state) => {
        state.note = `${note.trim()} `
        // this.runHook('onUpdate', b);
        hooky.run('onUpdate', state)
        return state
      })
    },
    /**
     * Take what is in the capture box (note, chosen date, location) plus an optional
     * element, as one log, and empty the box in the same synchronous step.
     *
     * Used by one-tap saves: a second tap that arrives while the first is still being
     * written finds an empty box, so it saves only its own element. (Before, the box was
     * cleared after the write plus a 500 ms debounce, and every tap in between saved all
     * earlier taps again.) If the write fails, give the result to restore().
     */
    take(element?: string): { log: NLog; taken: NomieLogType } {
      let log: NLog
      let taken: NomieLogType
      noteTimeSource.value = null
      update((state) => {
        const note = [(state.note || '').trim(), (element || '').trim()].filter((p) => p.length).join(' ')
        taken = { ...state, note }
        log = new NomieLog(taken)
        return { start: null, end: null }
      })
      debouncedClear.cancel()
      clearCaptureDraft()
      clearHighlightedTrackers()
      return { log, taken }
    },
    /**
     * Put back what take() removed, after a failed write: the taken note goes in front
     * of anything typed since, and the chosen date returns if no other date was set.
     */
    restore(taken: NomieLogType) {
      update((state) => {
        const note = [(taken.note || '').trim(), (state.note || '').trim()].filter((p) => p.length).join(' ')
        const next: NomieLogType = { ...taken, ...state, note: note.length ? `${note} ` : '' }
        if (!state.end && !state.start) {
          next.start = taken.start ?? null
          next.end = taken.end ?? null
        }
        return next
      })
    },
    asLog() {
      let log
      update((state) => {
        log = new NomieLog(state)
        return state
      })
      return log
    },
    calculateScore(note: string, knownTrackers?: ITrackers) {
      return ScoreNote(note, new Date(), knownTrackers)
    },
    removeStr(str: string) {
      update((state) => {
        state.note = state.note
          .split(' ')
          .filter((word) => {
            return word !== str
          })
          .join(' ')
        return state
      })
    },
    addElement(element) {
      update((state) => {
        let note = (state.note || '').trim().split(' ')
        note.push(element.trim())
        state.note = note.join(' ').trim() + ' '
        hooky.run('onAddElement', element)
        return state
      })
    },
    addTag(tag, value?) {
      update((state) => {
        if (!isNaN(parseFloat(value))) {
          state.note = `${state.note} #${tag}(${value}) `
        } else {
          state.note = `${state.note} #${tag} `
        }
        hooky.run('onAddTag', { tag, value })
        return state
      })
    },
    focus() {
      const input = document.getElementById('textarea-capture-note');
      if(input) input.focus();
    },
  }

  return {
    subscribe,
    update,
    set,
    ...methods,
  }
}

/**
 * Where the capture box's time (end) came from, kept here so it survives the box being
 * re-created (Track <-> Timeline, the day-change remount): 'typing' (set when typing began:
 * Save asks if that was 5+ minutes ago), 'picked' (date or time picker: never questioned),
 * 'day' (Track shows another day: follows it), null (no time yet). Not part of the log.
 */
export const noteTimeSource: { value: null | 'typing' | 'picked' | 'day' } = { value: null }

export const ActiveLogStore = activeLogInit()

export const setCaptureLogDate = (input: number | Date) => {
  ActiveLogStore.update((s) => {
    s.end = new Date(input)
    return s
  })
}

export const clearCaptureLog = () => {
  ActiveLogStore.update((state) => {
    state = {}
    state.start = null
    state.end = null
    return state
  })
}

export const clearCaptureLogDate = () => {
  ActiveLogStore.update((state) => {
    state = {}
    state.start = null
    state.end = null
    return state
  })
}

export const clearHighlightedTrackers = () => {
  const buttons = document.querySelectorAll('.item-grid .shortcut-button')
  buttons.forEach((child) => {
    child.classList.remove('in-note')
  })
}
