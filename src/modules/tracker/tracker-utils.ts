import { resetTimer, startTimer, stopTimer } from '../../domains/tracker/TrackerStore'

import { ActiveLogStore } from '../../domains/capture-log/CaptureLogStore'
import type { ITrackers } from '../import/import'
import { Interact } from '../../store/interact'
import { onTrackerTap } from '../../domains/tracker/input/TrackerInputStore'
import { saveLog } from '../../domains/ledger/LedgerStore'
import { takeAndSave } from '../../domains/capture-log/capture-save'

/**
 * Long Press a Tracker
 * If it's a timer, it will toggle the running state.
 * otherwise, it will auto save a log using the trackers default value
 * @param tracker
 */
export const onTrackerLongPress = async (tracker, trackers: ITrackers) => {
  let note: string
  let stoppedTimer = false
  // If it's a timer - then toggle running state
  if (tracker.type == 'timer') {
    if (tracker.started) {
      // Its whole time: what it had before a pause or resume, plus the running part
      // (it used to count only the running part, and the timer kept the rest)
      const age = (Number(tracker.timeTracked) || 0) + (new Date().getTime() - tracker.started) / 1000
      note = tracker.toNoteString(age)
      stopTimer(tracker)
      stoppedTimer = true
    } else {
      startTimer(tracker)
    }
    // Exercise trackers open their logger (sets) like a tap: a long press used to save
    // the bare tag (value 1, no sets)
  } else if (tracker.type !== 'note' && tracker.type !== 'picker' && tracker.type !== 'exercise') {
    note = tracker.toNoteString()
  }

  // If we have a note
  if (note && note.length) {
    // Add element to Capture Log
    const confirmed = await Interact.confirm('Save Note?', note)
    if (confirmed) {
      // One log per confirmation; the text returns to the capture box if the write fails
      const saved = await takeAndSave(ActiveLogStore, note, (log) => saveLog(log))
      // As Stop + Save in the timer's own input: the saved time starts again from zero
      if (saved && stoppedTimer) await resetTimer(tracker)
    }
  } else if (tracker.type !== 'timer') {
    // If it's a note - just open it like normal
    onTrackerTap(tracker, trackers)
  }
  return false
}
