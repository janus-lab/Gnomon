<svelte:options runes={true} />

<script lang="ts">
  import LetterTicker from '../letter-ticker/letter-ticker.svelte'
  import { secondClock } from '../../modules/clock/clock'

  const { started, initialDuration, lg, className, color, filled } = $props()

  let value = $state('00:00:00')

  // Nomie's shared one-second clock (modules/clock/clock.ts): one timer for every running
  // timer on screen, and none while the screen is off or the app is in the background
  // (each counter used to keep its own 1 s timer running there). The time is always
  // computed from 'started', so a skipped tick changes nothing.
  const show = () => {
    let ms = initialDuration * 1000 + new Date().getTime() - started
    value = methods.secondsToTime(methods.msToSecond(ms))
  }
  $effect(() => {
    if (!started) return
    return secondClock.subscribe(show)
  })

  const methods = {
    normalizeTime(time) {
      return (time + '').length === 1 ? time.padStart(2, '0') : time
    },
    secondsToTime(secondsVar) {
      let seconds = secondsVar.toFixed(0)
      let minutes = Math.floor(parseInt(seconds) / 60).toString()
      let hours = ''

      if (parseInt(minutes) > 59) {
        hours = this.normalizeTime(Math.floor(parseInt(minutes) / 60).toString())
        minutes = this.normalizeTime((parseInt(minutes) - parseInt(hours) * 60).toString())
      }
      seconds = this.normalizeTime(Math.floor(parseInt(seconds) % 60).toString())

      minutes = this.normalizeTime(minutes)

      if (hours !== '') {
        hours = parseInt(hours)
        return `${hours}:${minutes}:${seconds}`
      }
      return `00:${minutes}:${seconds}`
    },

    msToSecond(ms) {
      return ms / 1000
    },
  }
</script>

<div
  class="n-counter {className}
  {lg ? 'large' : 'small'}
  {filled ? 'filled' : ''}"
  style={`color:${filled ? '#FFF' : color}; background-color:${filled ? color : ''}`}
>
  <LetterTicker text={value} />
</div>

<style lang="postcss">
  .n-counter {
    @apply font-bold;
    @apply flex;
    @apply items-center;
  }
  .n-counter.large {
    display: flex;
    padding: 12px;
    font-size: 40px;
    flex-grow: 1;
    text-align: center;
    justify-content: center;
    align-content: center;
    min-height: 50px;
    height: 50px;
    color: var(--color-inverse-2);
  }
  .n-counter.filled {
    border-radius: 4px;
    padding: 1px 6px;
  }
</style>
