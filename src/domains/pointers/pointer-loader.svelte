<svelte:options runes={true} />

<script lang="ts">
import { onMount } from 'svelte'
import { AllTrackablesAsArray } from '../trackable/TrackableStore'
import { openPointersModal } from '../pointers/pointer-store'
import { Interact } from '../../store/interact'

let pointers: string | any[] = $state([])
let reminderCheckPeriod = $state(1000 * 5 * 2)
let modalview = $state(false)
let overdues = $state(false)
let interval: any = $state()

let toast = $derived(overdues)

const checkReminders = () => {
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

  onMount(async () => {
    const trackables = $AllTrackablesAsArray
    pointers =  trackables.filter((trackable) => {
    return trackable.type == 'pointer';
    
});
// Check every X minutes reminders
interval = setInterval(async () => {
    checkReminders()
  }, reminderCheckPeriod)
   
  })

  function delaymessage() {
    clearInterval(interval);
    // we will delay for 2 hours (1000 * 60 * 120)
    reminderCheckPeriod = 1000 * 60 * 120;
    interval = setInterval(async () => {
    checkReminders()
  }, reminderCheckPeriod)

    setTimeout(()=>{reminderCheckPeriod = 1000 * 5 * 2;interval = setInterval(async () => {
    checkReminders()
  }, reminderCheckPeriod)},1000 * 60 * 120 )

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
