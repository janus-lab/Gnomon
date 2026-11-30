<svelte:options runes={true} />

<script lang="ts">
  /**
   * The tracker editor's Also Include box (spec ALSO_INCLUDE §5): the text, quick buttons that
   * insert trackers (with an amount), {value}, other trackers' values, people and context, and
   * a live preview of what a tap saves, with what would go wrong.
   */
  import NInput from '../../../../components/input/input.svelte'
  import AutoComplete from '../../../../components/auto-complete/auto-complete.svelte'
  import Divider from '../../../../components/divider/divider.svelte'
  import IncludeAmountSheet from './include-amount-sheet.svelte'
  import { openModal } from '../../../../components/backdrop/BackdropStore2'
  import { Interact } from '../../../../store/interact'
  import { Lang } from '../../../../store/lang'
  import { showToast } from '../../../../components/toast/ToastStore'
  import { TrackerStore } from '../../../tracker/TrackerStore'
  import { TodayStore } from '../../../usage/today/TodayStore'
  import { UsageStore } from '../../../usage/UsageStore'
  import { InitTrackableStore } from '../../TrackableStore'
  import { selectTrackable } from '../../trackable-selector/TrackableSelectorStore'
  import { uomSymbol } from '../../../uom/uom-utils'
  import { lastValueOf } from '../../../tracker/include-context'
  import TrackerClass from '../../../../modules/tracker/TrackerClass'
  import {
    expandInclude,
    includedTags,
    isFixedInclude,
    makePerItem,
    scanInclude,
    toNumber,
    type AmountMode,
    type IncludeProblem,
  } from '../../../../modules/tracker/include-expand'

  let { tracker } = $props<{ tracker: TrackerClass }>()

  let text = $state(tracker.include || '')
  $effect(() => {
    tracker.include = text
  })

  // ---------------------------------------------------------------- inserting at the cursor
  let cursor: number | null = null
  const field = () => document.querySelector('.tracker-include textarea, textarea.tracker-include') as HTMLTextAreaElement | null
  const remember = () => {
    const el = field()
    if (el && document.activeElement === el) cursor = el.selectionStart
  }
  function insert(piece: string, spaced = true) {
    const at = cursor === null || cursor > text.length ? text.length : cursor
    let before = text.slice(0, at)
    const after = text.slice(at)
    if (spaced && before && !/\s$/.test(before)) before += ' '
    if (spaced && after && !/^\s/.test(after)) piece += ' '
    text = before + piece + after
    cursor = (before + piece).length
  }

  // ---------------------------------------------------------------- + Tracker
  const label = (t: any) => t?.label || `#${t?.tag}`
  const ownName = $derived((tracker.label || tracker.tag || 'item').toLowerCase())
  const unit = $derived(tracker.type === 'tick' ? '' : uomSymbol(tracker.uom))
  const perLabel = $derived(
    tracker.type === 'tick'
      ? Lang.t('tracker.include-per-item', `Per 1 ${ownName}`)
      : unit
        ? `Per 1 ${unit}`
        : Lang.t('tracker.include-per-1', 'Per 1')
  )
  const per100 = $derived(tracker.type === 'tick' ? undefined : unit ? `Per 100 ${unit}` : 'Per 100')
  const startMode = $derived<AmountMode>(['gram', 'milliliter'].includes(`${tracker.uom}`) ? 'per100' : 'per1')

  /** Trackers already used in Also Include somewhere (a food's nutrients), most used first */
  const recent = $derived.by(() => {
    const all: any = $TrackerStore || {}
    const counts = new Map<string, number>()
    Object.values(all).forEach((t: any) => includedTags(t?.include).forEach((k) => counts.set(k, (counts.get(k) || 0) + 1)))
    const byTag = new Map(Object.values(all).map((t: any) => [`${t?.tag}`.toLowerCase(), t]))
    return [...counts.entries()]
      .filter(([k]) => byTag.has(k) && k !== `${tracker.tag}`.toLowerCase())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => byTag.get(k))
  })

  function askAmount(t: any) {
    const id = `include-amount-${t.tag}`
    openModal({
      id,
      position: window.document.body.clientWidth > 500 ? 'center' : 'bottom',
      component: IncludeAmountSheet,
      componentProps: { id, tag: t.tag, label: label(t), perLabel, per100, start: startMode, onInsert: (s: string) => insert(s) },
    })
  }

  async function pickOther() {
    const picked = await selectTrackable('tracker')
    if (picked?.tracker) askAmount(picked.tracker)
  }

  function addTracker() {
    if (!recent.length) return pickOther()
    Interact.popmenu({
      id: 'include-add-tracker',
      title: Lang.t('tracker.include-add', 'Add a tracker'),
      buttons: [
        ...recent.map((t: any) => ({ title: `${t.emoji ? `${t.emoji} ` : ''}${label(t)}`, click: () => askAmount(t) })),
        { title: Lang.t('tracker.include-other', 'Another tracker…'), click: pickOther },
      ],
    })
  }

  async function addValueOf() {
    const picked = await selectTrackable('tracker')
    const tag = picked?.tracker?.tag
    if (!tag) return
    Interact.popmenu({
      id: 'include-value-of',
      title: label(picked.tracker),
      buttons: [
        { title: Lang.t('tracker.include-last', 'Last value'), click: () => insert(`{#${tag}.last}`, false) },
        { title: Lang.t('tracker.include-today', "Today's total"), click: () => insert(`{#${tag}.today}`, false) },
      ],
    })
  }

  async function addTrackable(type: 'person' | 'context') {
    const picked = await selectTrackable(type)
    if (picked?.tag) insert(picked.tag)
  }

  // ---------------------------------------------------------------- preview
  const startValue = () => {
    if (tracker.type === 'tick') return tracker.default ? `${tracker.default}` : ''
    const last = lastValueOf(tracker.tag || '')
    return `${last ?? tracker.default ?? 1}`
  }
  let tryText = $state(startValue())
  const tryValue = $derived(tracker.type === 'tick' ? tracker.default : tryText.trim().replace(',', '.'))
  const result = $derived.by(() => {
    // re-run when trackers, today or last values change
    $TrackerStore
    $TodayStore
    $UsageStore
    return expandInclude({ tag: tracker.tag, type: tracker.type, include: text, default: tracker.default, math: tracker.math, label: tracker.label }, tryValue)
  })
  const own = $derived(`#${tracker.tag || 'tracker'}${tryValue !== undefined && tryValue !== null && `${tryValue}` !== '' && tracker.type !== 'note' && tracker.type !== 'picker' ? `(${tryValue})` : ''}`)

  const describe = (p: IncludeProblem): string => {
    switch (p.kind) {
      case 'unknown':
        return `#${p.tag} isn't one of your trackers (a typo?). It is saved as it is.`
      case 'missing':
        return p.ref === 'value' ? `#${p.tag} needs a value, so it is left out.` : `{${p.ref}} has no value yet, so #${p.tag} is left out.`
      case 'math':
        return `#${p.tag}: the formula doesn't give a number, so it is left out or saved as text.`
      case 'loop':
        return `#${p.tag} is already in this chain, so it isn't added again.`
      case 'depth':
        return `Stops at #${p.tag}: at most 4 trackers deep.`
      case 'fixed':
        return `${p.label || `#${p.tag}`} has fixed amounts, so #${p.tag}(…) adds them only once.`
    }
  }
  /** Trackers that include this one more than once (a meal with #egg(2)) */
  const usedIn = $derived.by(() => {
    const me = `${tracker.tag || ''}`.toLowerCase()
    return Object.values($TrackerStore || {})
      .filter((t: any) => `${t?.tag}`.toLowerCase() !== me)
      .filter((t: any) =>
        scanInclude(t?.include || '').some((sg) => {
          if (sg.t !== 'tag' || sg.key !== me || sg.inner === undefined) return false
          const n = toNumber(sg.inner)
          return n !== undefined && n !== 1
        })
      )
      .map((t: any) => label(t))
  })
  // Only for a food a meal counts more than once: then its fixed amounts would count once
  const ownFixed = $derived((tracker.type === 'tick' || tracker.type === 'value') && isFixedInclude(text) && usedIn.length > 0)

  async function childPerItem(tag: string) {
    const child: any = Object.values($TrackerStore || {}).find((t: any) => `${t?.tag}`.toLowerCase() === tag.toLowerCase())
    if (!child) return
    try {
      await TrackerStore.upsert(new TrackerClass({ ...child.asObject, include: makePerItem(child.include || '') }))
      await InitTrackableStore()
      showToast({ message: `${label(child)}: amounts are now per item` })
    } catch (e) {
      Interact.error(`${label(child)} could not be saved: ${(e as any)?.message || e}`)
    }
  }
</script>

<Divider left={16} />
<div onkeyup={remember} onclick={remember} oninput={remember} onfocusin={remember} role="presentation">
  <NInput
    listItem
    className="tracker-include"
    type="textarea"
    rows={2}
    label={Lang.t('tracker.include', 'Also Include')}
    placeholder={Lang.t('tracker.include-placeholder', 'Insert additional #trackers, @people, ^pointers and +context when using this tracker')}
    bind:value={text}
  />
</div>
<AutoComplete
  input={text}
  scroller
  on:select={async (evt) => {
    text = evt.detail.note + ''
  }}
/>
<div class="flex flex-wrap gap-2 px-4 py-2" data-include-buttons>
  {#each [{ t: '+ Tracker', f: addTracker, k: 'tracker' }, { t: '{value}', f: () => insert('{value}', false), k: 'value' }, { t: 'Another value', f: addValueOf, k: 'other' }, { t: '@ Person', f: () => addTrackable('person'), k: 'person' }, { t: '+ Context', f: () => addTrackable('context'), k: 'context' }] as b (b.k)}
    <button
      type="button"
      data-include-button={b.k}
      class="h-8 px-3 rounded-full text-sm font-medium bg-gray-100 dark:bg-gray-800 text-primary-700 dark:text-primary-300"
      onclick={b.f}>{b.t}</button
    >
  {/each}
</div>
{#if text.trim()}
  <div class="px-4 pb-3 space-y-2" data-include-preview>
    <div class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
      {#if tracker.type !== 'tick'}
        <label for="include-try" class="shrink-0">{Lang.t('tracker.include-try', 'Saving with')}</label>
        <input
          id="include-try"
          class="w-20 h-8 px-2 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          inputmode="decimal"
          autocomplete="off"
          bind:value={tryText}
        />
        <span>{Lang.t('tracker.include-records', 'records:')}</span>
      {:else}
        <span>{Lang.t('tracker.include-tap-records', 'A tap records:')}</span>
      {/if}
    </div>
    <code class="block text-sm break-words text-gray-900 dark:text-gray-100" data-include-result>{`${own} ${result.text}`.trim()}</code>
    {#each result.problems as p}
      <div class="text-sm text-red-700 dark:text-red-400" data-include-problem={p.kind}>
        {describe(p)}
        {#if p.kind === 'fixed'}
          <button type="button" class="ml-1 font-semibold underline text-primary-700 dark:text-primary-300" data-include-child-per-item onclick={() => childPerItem(p.tag)}
            >Make {p.label || `#${p.tag}`} per item</button
          >
        {/if}
      </div>
    {/each}
    {#if ownFixed}
      <div class="text-sm text-gray-700 dark:text-gray-300">
        {`${usedIn.join(', ')} ${usedIn.length === 1 ? 'counts' : 'count'} more than one of these, but these amounts are fixed, so they are added once.`}
        <button type="button" class="ml-1 font-semibold underline text-primary-700 dark:text-primary-300" data-include-per-item onclick={() => (text = makePerItem(text))}
          >Make it per {ownName}</button
        >
      </div>
    {/if}
  </div>
{/if}

