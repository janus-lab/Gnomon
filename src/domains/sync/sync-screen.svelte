<svelte:options runes={true} />

<!--
  Settings → Sync (docs/specs/SYNC.md §13). Off: set up or join. On: status, add a device,
  devices, kept copies, a held batch's question, move / start over, turn off.
  Opened as a modal; the engine loads only with it (or when sync is on).
-->
<script lang="ts">
  import { onMount } from 'svelte'
  import dayjs from 'dayjs'
  import BackdropModal from '../../components/backdrop/backdrop-modal.svelte'
  import Button from '../../components/button/button.svelte'
  import List from '../../components/list/list.svelte'
  import ListItem from '../../components/list-item/list-item.svelte'
  import Input from '../../components/input/input.svelte'
  import Title from '../../components/title/title.svelte'
  import ToolbarGrid from '../../components/toolbar/toolbar-grid.svelte'
  import { Interact } from '../../store/interact'
  import { closeModal } from '../../components/backdrop/BackdropStore2'
  import { SyncStatusStore, syncSubtitle } from './sync-status'
  import * as Sync from './sync-runner'
  import type { HeldBatch, KeptCopy } from './sync-device'
  import { isNative } from '../../modules/native/native'

  const native = isNative()

  const { mode: startMode = undefined, relayUrl: startRelay = '', code: startCode = '' } = $props<{
    mode?: 'join'
    relayUrl?: string
    code?: string
  }>()

  type View = 'loading' | 'off' | 'setup' | 'join' | 'replace' | 'on' | 'pair' | 'kept'
  let view = $state<View>('loading')
  let relayUrl = $state(startRelay)
  let code = $state(startCode)
  let deviceName = $state(Sync.defaultDeviceName())
  let busy = $state(false)
  let error = $state<string | null>(null)
  let pairing = $state<{ code: string; link: string; relayUrl: string; qr: string } | null>(null)
  let held = $state<HeldBatch | null>(null)
  let kept = $state<Array<KeptCopy>>([])
  let devices = $state<Array<{ id: string; name: string; seen: number; me: boolean }>>([])
  let config = $state<Sync.SyncConfig | null>(null)
  let now = $state(Date.now())
  let replacing = $state<Awaited<ReturnType<typeof Sync.checkJoin>>['summary'] | null>(null)
  let waiting = $state<{ name: string } | null>(null)

  const close = () => closeModal('sync-screen')

  const refresh = async () => {
    config = await Sync.readConfig()
    if (config) {
      if (!Sync.currentRunner()) await Sync.startFromConfig()
      devices = Sync.syncDevices()
      waiting = Sync.syncWaitingFor()
      held = await Sync.readHeld()
      kept = await Sync.readKept()
    }
  }

  onMount(() => {
    ;(async () => {
      await refresh()
      // On the web version served by the relay, its own address is the relay
      if (!relayUrl && typeof location !== 'undefined' && location.protocol === 'https:' && location.hostname !== 'localhost') {
        try {
          await Sync.checkRelay(location.origin)
          relayUrl = location.origin
        } catch (e) {}
      }
      view = config ? 'on' : startMode === 'join' ? 'join' : 'off'
    })()
    const tick = setInterval(() => (now = Date.now()), 30000)
    const unsub = SyncStatusStore.subscribe(async (s) => {
      if (!config) return
      devices = Sync.syncDevices()
      waiting = Sync.syncWaitingFor()
      if (s.phase === 'held') held = await Sync.readHeld()
      else if (held && s.phase === 'ok') held = null
    })
    return () => {
      clearInterval(tick)
      unsub()
    }
  })

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    busy = true
    error = null
    try {
      await fn()
    } catch (e: any) {
      error = (e && e.message) || String(e)
    } finally {
      busy = false
    }
  }

  const setUp = () =>
    run(async () => {
      await Sync.setUpNewGroup(relayUrl, deviceName.trim() || Sync.defaultDeviceName())
      await refresh()
      view = 'on'
    })

  // Joining replaces this device's data (docs/specs/SYNC.md §24.5): asked first when there is any
  const join = () =>
    run(async () => {
      const check = await Sync.checkJoin(relayUrl, code)
      if (check.hasData) {
        replacing = check.summary
        view = 'replace'
        return
      }
      await joinNow()
    })

  const joinNow = async () => {
    const r = await Sync.joinGroup(relayUrl, code, deviceName.trim() || Sync.defaultDeviceName())
    replacing = null
    await refresh()
    view = 'on'
    if (r === 'held') held = await Sync.readHeld()
  }

  const replaceAndJoin = () => run(joinNow)

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const summaryText = (r: NonNullable<typeof replacing>) =>
    [
      r.trackers && plural(r.trackers, 'tracker', 'trackers'),
      r.people && plural(r.people, 'person', 'people'),
      r.entries && plural(r.entries, 'entry', 'entries'),
      r.tabs && plural(r.tabs, 'tab', 'tabs'),
      r.goals && plural(r.goals, 'goal', 'goals'),
      r.dashboards && plural(r.dashboards, 'dashboard', 'dashboards'),
      r.plan && plural(r.plan, 'Plan item', 'Plan items'),
      r.workouts && plural(r.workouts, 'workout item', 'workout items'),
    ]
      .filter(Boolean)
      .join(', ')

  const useThisDevice = async () => {
    const ok = await Interact.confirm(
      "Use this device's tabs and settings?",
      `They replace the tabs, chart settings, writing prompts and plugin settings on all your devices${waiting?.name ? `, including ${waiting.name}` : ''}. Their versions are kept under Kept copies there. Only do this if that device is gone or won't be updated.`,
      'Use this device'
    )
    if (!ok) return
    await run(async () => {
      await Sync.seedFromHere()
      await refresh()
    })
  }

  const showPairing = () =>
    run(async () => {
      const d = await Sync.pairingDetails()
      const QR: any = (await import('qrcode')).default || (await import('qrcode'))
      const qr: string = await QR.toString(d.link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      pairing = { ...d, qr }
      view = 'pair'
    })

  const answer = (apply: boolean) =>
    run(async () => {
      await Sync.answerHeld(apply)
      held = await Sync.readHeld()
      kept = await Sync.readKept()
    })

  const restore = async (i: number) => {
    const c = kept[i]
    const ok = await Interact.confirm(
      'Restore this version?',
      `It replaces the current ${describeKey(c)} on all your devices. The current version is not kept.`,
      'Restore'
    )
    if (!ok) return
    await run(async () => {
      await Sync.restoreKept(i)
      kept = await Sync.readKept()
    })
  }

  const turnOff = async () => {
    const ok = await Interact.confirm(
      'Turn off sync on this device?',
      'All data stays on this device. Changes here are no longer sent, and changes from your other devices no longer arrive. You can join again later with a pairing code.',
      'Turn off'
    )
    if (!ok) return
    await run(async () => {
      await Sync.turnOff()
      config = null
      view = 'off'
    })
  }

  const startOver = async () => {
    const res = await Interact.prompt(
      'Start over with a new key',
      'For a lost device, or to move to another relay. This device uploads everything to a new group and the old one is deleted. Your other devices then join again with the new code. Relay address:',
      { value: config?.relayUrl || '' }
    )
    if (!res) return
    await run(async () => {
      await Sync.startOver(String(res))
      await refresh()
      await showPairing()
    })
  }

  const rename = async () => {
    const res = await Interact.prompt('Name of this device', 'Shown in the device list on your other devices', { value: config?.deviceName || '' })
    if (!res || !String(res).trim()) return
    await run(async () => {
      await Sync.renameDevice(String(res).trim())
      await refresh()
    })
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      Interact.alert('Copied', 'Paste it on the other device. Treat it like a password.')
    } catch (e) {
      Interact.alert('Pairing code', text)
    }
  }

  const KINDS: Record<string, string> = {
    'trackers.json': 'tracker',
    'people.json': 'person',
    'context.json': 'context',
    'goals.json': 'goal',
    'templates.json': 'template',
    'locations.json': 'location',
    'boards.json': 'tab',
    'chart-options.json': 'chart setting',
    'writing-prompts.json': 'writing prompt',
    'dashboards.json': 'dashboard',
    'plan.json': 'Plan item',
    'exercise.json': 'workout item',
  }
  const describeKey = (c: KeptCopy) => {
    if (c.path.includes('/books/')) return 'entry'
    if (/^plugins\/.+\/prefs\.json$/.test(c.path)) return 'plugin setting'
    return KINDS[c.path] || c.path.replace(/\.json$/, '')
  }
  const keptTitle = (c: KeptCopy) => {
    const v: any = c.value
    if (c.path.includes('/books/')) return (v && (v.note || '').slice(0, 80)) || 'Entry'
    return (v && (v.label || v.name || v.title || v.tag)) || c.key.replace(/^[^:]*:/, '')
  }
  const heldText = (h: HeldBatch) =>
    Object.entries(h.deletes)
      .map(([g, n]) => `${n} ${g === 'logs' ? (n === 1 ? 'entry' : 'entries') : `${KINDS[g] || g} item${n === 1 ? '' : 's'}`}`)
      .join(', ')
  const ago = (t: number) => (t ? dayjs(t).format('D MMM, HH:mm') : 'never')
</script>

<BackdropModal className="h-full" mainClass="bg-gray-100 dark:bg-gray-800">
  <header slot="header">
    <ToolbarGrid>
      <Button
        slot="left"
        primary
        clear
        on:click={() =>
          view === 'pair' || view === 'kept' ? (view = 'on') : view === 'replace' ? (view = 'join') : view === 'setup' || view === 'join' ? (view = 'off') : close()}
      >
        {view === 'pair' || view === 'kept' || ((view === 'setup' || view === 'join' || view === 'replace') && !config) ? 'Back' : 'Close'}
      </Button>
      <Title>Sync</Title>
    </ToolbarGrid>
  </header>

  <main class="py-2 px-4 lg:p-6" data-sync-view={view}>
    {#if error}
      <div class="mb-4 p-3 rounded-lg bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100 text-sm" role="alert" data-sync-error>
        {error}
      </div>
    {/if}

    {#if view === 'loading'}
      <p class="text-gray-600 dark:text-gray-300 text-sm">Loading…</p>
    {:else if view === 'off'}
      <p class="text-sm text-gray-700 dark:text-gray-200 mb-4 leading-snug">
        Keep Nomie the same on your phone, tablet and computer. Changes go through a relay you run yourself (on Cloudflare,
        or a home server), encrypted on this device first: the relay can't read anything you write.
      </p>
      <List solo className="mb-4" outside>
        <ListItem detail clickable title="Set up on this device" description="The first device: start a new sync group" on:click={() => (view = 'setup')} />
        <ListItem detail clickable title="Join with a code" description="Another device already has sync on" on:click={() => (view = 'join')} />
      </List>
      <p class="text-xs text-gray-600 dark:text-gray-300 leading-snug">
        Nothing leaves this device until you set it up. How to get a relay: the setup guide in the Nomie docs (docs/sync).
      </p>
    {:else if view === 'setup' || view === 'join'}
      <List solo className="mb-4 p-3" outside>
        <Input label="Relay address" placeholder="https://nomie-sync.you.workers.dev" bind:value={relayUrl} autocapitalize="off" autocorrect="off" type="url" />
        {#if view === 'join'}
          <div class="mt-3">
            <Input label="Pairing code" placeholder="ABCDE-FGHJK-MNPQR-STVWX-YZ0123" bind:value={code} autocapitalize="characters" autocorrect="off" />
          </div>
        {/if}
        <div class="mt-3">
          <Input label="Name of this device" bind:value={deviceName} />
        </div>
      </List>
      <Button block disabled={busy} className="bg-primary-700 text-white" on:click={view === 'setup' ? setUp : join}>
        {busy ? (view === 'setup' ? 'Setting up…' : 'Joining…') : view === 'setup' ? 'Set up sync' : 'Join'}
      </Button>
      <p class="text-xs text-gray-600 dark:text-gray-300 mt-3 leading-snug">
        {#if view === 'setup'}
          Everything on this device becomes the starting point. Next, add your other devices with the code shown.
        {:else}
          This device gets the data of your other devices. If it already has data of its own, you're asked first: it is backed
          up, then replaced. Nothing from it is sent to your other devices.
        {/if}
      </p>
    {:else if view === 'replace' && replacing}
      <List solo className="mb-4" outside>
        <div class="p-3">
        <div class="font-semibold mb-1 text-gray-900 dark:text-white" data-sync-replace>This device already has {summaryText(replacing)}</div>
        <p class="text-sm text-gray-700 dark:text-gray-200 mb-3 leading-snug">
          Joining replaces it with the data from your other devices: the same trackers, tabs and entries as there. Nothing from
          this device is sent to them. A backup of this device is made first
          {#if native}(an on-device snapshot, under On-device snapshots){:else}(a backup file is downloaded){/if}.
        </p>
        <div class="grid grid-cols-2 gap-2">
          <Button block disabled={busy} className="bg-primary-700 text-white" on:click={replaceAndJoin}>{busy ? 'Replacing…' : 'Back up and replace'}</Button>
          <Button block disabled={busy} className="bg-gray-200 text-gray-900 dark:bg-gray-700 dark:text-white" on:click={() => (view = 'join')}>Cancel</Button>
        </div>
        </div>
      </List>
    {:else if view === 'on'}
      <List solo className="mb-4" outside>
        <ListItem title={syncSubtitle($SyncStatusStore, now)} description={$SyncStatusStore.error || (config ? `Relay: ${config.relayUrl}` : '')}>
          <div slot="right">
            <Button primary clear disabled={busy || $SyncStatusStore.phase === 'syncing'} on:click={() => run(() => Sync.syncNow())}>Sync now</Button>
          </div>
        </ListItem>
      </List>

      {#if waiting}
        <List solo className="mb-4" outside>
        <div class="p-3">
          <div class="font-semibold mb-1 text-gray-900 dark:text-white" data-sync-waiting>Tabs and settings: waiting for {waiting.name || 'the device that set up sync'}</div>
          <p class="text-sm text-gray-700 dark:text-gray-200 mb-3 leading-snug">
            Your tabs, chart settings, writing prompts and plugin settings now sync too. They come from {waiting.name || 'that device'}
            once it has this update of Nomie; then they replace the ones here. Until then, changes to them here stay on this device.
          </p>
          <Button block disabled={busy} className="bg-gray-200 text-gray-900 dark:bg-gray-700 dark:text-white" on:click={useThisDevice}>
            Use this device's instead
          </Button>
        </div>
      </List>
      {/if}

      {#if held}
        <List solo className="mb-4" outside>
        <div class="p-3">
          <div class="font-semibold mb-1 text-gray-900 dark:text-white" data-sync-held>Another device deleted {heldText(held)}</div>
          <p class="text-sm text-gray-700 dark:text-gray-200 mb-3 leading-snug">
            That's a lot at once, so nothing was deleted here yet. Delete them here too, or keep them: then they come back on the
            other devices.
          </p>
          <div class="grid grid-cols-2 gap-2">
            <Button block disabled={busy} className="bg-primary-700 text-white" on:click={() => answer(true)}>Delete here too</Button>
            <Button block disabled={busy} className="bg-gray-200 text-gray-900 dark:bg-gray-700 dark:text-white" on:click={() => answer(false)}>Keep them</Button>
          </div>
        </div>
      </List>
      {/if}

      <List solo className="mb-4" outside>
        <ListItem detail clickable title="Add a device" description="QR code or pairing code" on:click={showPairing} />
        <ListItem detail clickable title={`Kept copies (${kept.length})`} description="Versions replaced by a newer change from another device" on:click={() => (view = 'kept')} />
      </List>

      <List solo className="mb-4" outside title="Devices">
        {#each devices as d (d.id)}
          <ListItem title={d.me ? `${d.name} (this device)` : d.name} description={d.me ? '' : `Last seen ${ago(d.seen)}`} on:click={d.me ? rename : undefined} clickable={d.me} detail={d.me} />
        {/each}
      </List>

      <List solo className="mb-4" outside>
        <ListItem detail clickable title="Start over with a new key" description="A lost device, or another relay" on:click={startOver} />
        <ListItem clickable title="Turn off on this device" titleClass="text-red-700 dark:text-red-300" on:click={turnOff} />
      </List>
    {:else if view === 'pair' && pairing}
      <p class="text-sm text-gray-700 dark:text-gray-200 mb-3 leading-snug">
        On the other device: scan this with its camera app, or open Nomie there, go to Settings → Sync → Join with a code, and
        type the relay address and the code. <strong>Treat both like a password.</strong>
      </p>
      <div class="bg-white p-3 rounded-xl mx-auto w-64 max-w-full" data-sync-qr>{@html pairing.qr}</div>
      <List solo className="mt-4 mb-4" outside>
        <ListItem title="Relay address" description={pairing.relayUrl} />
        <ListItem title="Pairing code" clickable on:click={() => copy(pairing!.code)}>
          <div class="font-mono text-sm tracking-wide select-all break-words" data-sync-code>{pairing.code}</div>
          <div slot="right" class="text-sm text-primary-700 dark:text-primary-300">Copy</div>
        </ListItem>
      </List>
    {:else if view === 'kept'}
      {#if !kept.length}
        <p class="text-sm text-gray-600 dark:text-gray-300">Nothing kept. When a newer change from another device replaces something you changed here, your version is kept here.</p>
      {:else}
        <List solo outside>
          {#each kept.map((c, i) => ({ c, i })).reverse() as { c, i } (i)}
            <ListItem clickable title={keptTitle(c)} description={`${describeKey(c)}${c.deleted ? ' · deleted on another device' : ''} · ${ago(c.at)}`} on:click={() => restore(i)} />
          {/each}
        </List>
      {/if}
    {/if}
  </main>
</BackdropModal>
