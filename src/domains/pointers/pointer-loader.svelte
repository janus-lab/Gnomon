<svelte:options runes={true} />

<script lang="ts">
import { onMount } from 'svelte'
import { everyWhileVisible } from '../../modules/clock/clock'
import { AllTrackablesAsArray } from '../trackable/TrackableStore'
import { openPointersModal } from '../pointers/pointer-store'
import { Interact } from '../../store/interact'

let pointers: string | any[] = $state([])
/** How often overdue reminders are looked for while Nomie is on screen (as before) */
const REMINDER_CHECK_MS = 1000 * 10
/** "Later": no reminder popup for this long (as before) */
const LATER_MS = 1000 * 60 * 120
let modalview = $state(false)
let overdues = $state(false)
let snoozedUntil = 0

let toast = $derived(overdues)

const checkReminders = () => {
    if (Date.now() < snoozedUntil) return
    if (!modalview) {
    const reminders =  pointers.filter((pointer) => {
        return pointer.ptr.reminder == true;})
    const remindermessages = pointers.filter((pointer) => {
        return pointer.ptr.reminder == true && new Date(pointer.ptr.reminderdate) < new Date();})
    if (remindermessages.length > 0 && toast == false) {
      overdues = true
      ask()
    }
    }
}

  $effect(() => {
    if($AllTrackablesAsArray) {
      const trackables = $AllTrackablesAsArray
      pointers =  trackables.filter((trackable) => {
      return trackable.type == 'pointer';});
    }
  })

  onMount(() => {
    const trackables = $AllTrackablesAsArray
    pointers =  trackables.filter((trackable) => {
    return trackable.type == 'pointer';
    
});
// Every 10 s while Nomie is on screen, never while the screen is off or the app is in the
// background (modules/clock/clock.ts); coming back checks at once. The check used to run
// every 10 s around the clock, and each "Later" added another timer without stopping the
// old one.
return everyWhileVisible(checkReminders, REMINDER_CHECK_MS)
  })

  function delaymessage() {
    snoozedUntil = Date.now() + LATER_MS
  }

  function close() {
    overdues = false;
    delaymessage()
  }

  // Nomie's own dialog (was a one-off card above everything, black text on the accent
  // colour, under the gesture bar, not closed by Android back). Back = Later.
  const ask = async () => {
    const manage = await Interact.confirm(
      '⚠️ Reminders',
      'Some reminders are overdue. Would you like to manage your reminders?',
      'Manage now',
      'Later'
    )
    close()
    if (manage) openPointersModal()
  }

</script>
