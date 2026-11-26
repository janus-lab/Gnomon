<svelte:options runes={true} />

<script lang="ts">


  // Colours from the colour scheme (Classic: the same blues as before). 1.5 s per cycle is
  // Nomie's original pace (the fork had made it 1 s, which looked hurried).
  const {
    size = 60,
    unit = 'px',
    ballTopLeft = 'rgb(var(--nomie-primary-700))',
    ballTopRight = 'rgb(var(--nomie-primary))',
    ballBottomLeft = 'rgb(var(--nomie-primary-400))',
    ballBottomRight = 'rgb(var(--nomie-primary-600))',
    style = '',
    duration = '1.5s',
  } = $props()
</script>

<div
  class="wrapper"
  style="--size: {size}{unit}; --floatSize: {size}; --ballTopLeftColor: {ballTopLeft}; --ballTopRightColor: {ballTopRight}; --ballBottomLeftColor: {ballBottomLeft}; --ballBottomRightColor: {ballBottomRight}; --duration: {duration}; {style}"
>
  <div class="inner">
    <div class="ball-container">
      <div class="single-ball">
        <div class="ball ball-top-left">&nbsp;</div>
      </div>
      <div class="contener_mixte">
        <div class="ball ball-top-right">&nbsp;</div>
      </div>
      <div class="contener_mixte">
        <div class="ball ball-bottom-left">&nbsp;</div>
      </div>
      <div class="contener_mixte">
        <div class="ball ball-bottom-right">&nbsp;</div>
      </div>
    </div>
  </div>
</div>

<style lang="postcss">
  .wrapper {
    width: var(--size);
    height: var(--size);
    display: flex;
    justify-content: center;
    align-items: center;
    line-height: 0;
    box-sizing: border-box;
    @apply flex-grow-0;
    @apply flex-shrink-0;
  }
  .inner {
    transform: scale(calc(var(--floatSize) / 52));
  }
  /* --delay (Spinner's delay): the balls start moving only when the loader appears. Their
     animation moves top/left (a layout every frame); invisible loaders on a page that is
     still loading must not cost that. */
  .ball-container {
    animation: ballTwo var(--duration) infinite;
    animation-delay: var(--delay, 0s);
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    position: relative;
  }
  .single-ball {
    width: 44px;
    height: 44px;
    position: absolute;
  }
  .ball {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    position: absolute;
    animation: ballOne var(--duration) infinite ease;
    animation-delay: var(--delay, 0s);
  }
  .ball-top-left {
    background-color: var(--ballTopLeftColor);
    top: 0;
    left: 0;
  }
  .ball-top-right {
    background-color: var(--ballTopRightColor);
    top: 0;
    left: 24px;
  }
  .ball-bottom-left {
    background-color: var(--ballBottomLeftColor);
    top: 24px;
    left: 0;
  }
  .ball-bottom-right {
    background-color: var(--ballBottomRightColor);
    top: 24px;
    left: 24px;
  }
  @keyframes ballOne {
    0% {
      position: absolute;
    }
    50% {
      top: 12px;
      left: 12px;
      position: absolute;
      opacity: 0.5;
    }
    100% {
      position: absolute;
    }
  }
  @keyframes ballTwo {
    0% {
      transform: rotate(0deg) scale(1);
    }
    50% {
      transform: rotate(360deg) scale(1.3);
    }
    100% {
      transform: rotate(720deg) scale(1);
    }
  }
</style>
