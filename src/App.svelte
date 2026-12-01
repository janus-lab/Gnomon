<svelte:options runes={true} />

<script lang="ts">
  import UpdateAvailable from './components/update-available/update-available.svelte'

  // Svelte
  // import { Router, Route, navigate } from "svelte-routing";
  import Tailwindcss from './style/Tailwind.svelte'
  import './style/main.css'

  import { onMount, untrack } from 'svelte'

  // import DynamicPage from './DynamicPage.svelte'

  // Vendors
  import { gestures } from '@composi/gestures'
  import dayjs from 'dayjs'

  // Components
  import Confetti from './components/confetti/confetti.svelte'

  import DropdownMenu from './components/menu/dropdown-menu.svelte'

  // Domains
  import Interactions from './domains/interactions/interactions.svelte'
  import { TodayStore } from './domains/usage/today/TodayStore'

  import { Prefs, getRawPrefs, setDocumentTheme } from './domains/preferences/Preferences'

  // Utils

  import { wait } from './utils/tick/tick'

  // Storage
  import Storage from './domains/storage/storage'

  // Routes
  import RouterView from './routes/routes.svelte'

  // Stores
  import { Interact } from './store/interact' //  global alerts, popm../deprecated/commandertc

  import AppKeyCommands from './AppKeyCommands.svelte'

  import { showToast, ToastStore } from './components/toast/ToastStore'
  import Toasts from './components/toast/toasts.svelte'

  import Backdrop2 from './components/backdrop/backdrop2.svelte'
  import { BackdropStore2 } from './components/backdrop/BackdropStore2'

  import { bootCoreComponents, bootNomie } from './BootStore'

  import { TrackableStore } from './domains/trackable/TrackableStore'
  import { GoalStore, loadGoalsForToday } from './domains/goals/GoalStore'
  import { LedgerStore } from './domains/ledger/LedgerStore'

  import { trackLaunch } from './domains/preferences/LaunchCount'
  import PluginLoader from './domains/plugins/plugin-loader.svelte'
  import PointerLoader from './domains/pointers/pointer-loader.svelte'
  import { PluginStore, initializeBuildinPlugins, registerPluginPreferencesListeners } from './domains/plugins/PluginStore'
  import { registerChartOptionsListener } from './domains/usage/ChartOptionsStore'
  import { autoCleanupPlugins } from './domains/plugins/PluginCleanupStore'
  import Setup from './domains/setup/setup.svelte'
  import { warmLocation } from './modules/locate/locate'
  import { everyWhileVisible } from './modules/clock/clock'
  import { refreshPlanToday, startPlanTasks } from './domains/plan/plan-task-store'
  import { startSnapshotScheduler } from './domains/backup/snapshot-scheduler'
  import { listenForPairingLinks, startSyncWhenOn } from './domains/sync/sync-boot'
  import { startLifecycle } from './modules/native/lifecycle'
  import { isNative } from './modules/native/native'
  import { notifyAppReady, readSystemColors } from './modules/native/window-mode'
  import { applyColorScheme, refreshSystemColors } from './domains/theme/apply-color-scheme'
  // Last: it reaches LedgerStore, which must not load before the storage modules above
  import WorkoutPill from './domains/exercise/workout-pill.svelte'

  
  // initiailze gestures
  gestures()

  window['Feature'] = {
    beta() {
      $Prefs.betaFeatures = true
    },
  }

  /**
   * Day / Time Change Monitoring
   * Fire off the MinuteChecker30 every 30 minutes
   * This will check if the day changed
   */
  let todayCheckPeriod = 1000 * 60 * 2 
  
  

  let todayCheckFormat = 'YYYY-MM-DD'
  // let todayKey = dayjs().format(todayCheckFormat)
  let todayKey = $state(dayjs().format(todayCheckFormat))

  let loading = $state(true)
  let onBoarding: Boolean | undefined = $state(undefined)
  let last_firstdate = $state(undefined)

  /**
   * Check if New Day
   * If the app is left open
   * we need to know when the day changes
   * so we can refresh the various views.
   */
  const checkIfNewDay = () => {
    const checkKey = dayjs().format(todayCheckFormat)
    if (todayKey === checkKey) return
    showToast({ message: `It's ${dayjs().format('dddd')}!` })
    // Track moves to the new day first: the screens re-created below must not see yesterday
    // (the note box copied it into the next entry's time until today had loaded)
    TodayStore.update((st) => ({ ...st, date: dayjs() }))
    // The screens are keyed by the day ({#key todayKey} below): they start again on the new day
    todayKey = checkKey
    // Only what depends on the date (today's values, boards, goals, …). Never the whole
    // start-up again: boot() waited for storage's "ready" signal, which is sent once, so
    // after midnight the app stayed a blank page with a spinner (Preview 12, owner's report).
    bootCoreComponents($TrackableStore.trackables)
    checkGoals('new-day')
  }

  // Check every X minutes daychange (while on screen: modules/clock/clock.ts; coming back
  // to the app checks at once, see onResume below)
  everyWhileVisible(() => {
    checkIfNewDay()
    refreshPlanToday()
    // Check if the theme has Changed
    setDocParams()
  }, todayCheckPeriod)

  
  const hideSplashScreen = () => {
    if (isNative()) {
      // Android: the native launch screen is still covering the page. Remove the web
      // loading screen at once, let one frame with the app paint, then end the native
      // launch screen: the app appears in one step, with no second loading screen.
      document.querySelectorAll('.delete-on-app').forEach((d) => d.remove())
      requestAnimationFrame(() => setTimeout(() => notifyAppReady(), 0))
      return
    }
    document.querySelectorAll('.delete-on-app').forEach((d) => {
      d.classList.add('deleted')
      setTimeout(() => {
        d.remove()
      }, 500)
    })
  }

  const setDocParams = () => {
    setDocumentTheme($Prefs.theme)
  }
  // Colour scheme (Settings > Color scheme): independent of the theme above, which
  // replaces <html>'s classes; the scheme lives in inline variables (theme/apply-color-scheme.ts)
  $effect(() => {
    applyColorScheme($Prefs.colorScheme)
  })
  // Wallpaper scheme: Android's Material You colours can change with the wallpaper
  const refreshWallpaperColors = () => {
    if (!isNative()) return
    refreshSystemColors(readSystemColors).then(() => applyColorScheme(getRawPrefs()?.colorScheme))
  }
  // TODO: Migrate these away from the method.function name - to just function name
  window.addEventListener('load', async () => {
    setDocParams()
  })

  // Used to make sure that boards and trackers are loaded

  // Initialize Offline Queue regardless if we're offline
  // OfflineQueue.init()

  let mounted = $state(false)
  let storageInitStarted = false // plain variable on purpose: not reactive

  if (window.location.href.search(/\?bypass/gi) > -1) {
    $Prefs.storageType = 'local'
    window.location.href = '/'
  }

  $effect(() => {
    if (mounted && !$Prefs.onboarded) {
      /**
       * If we're mounted, and no Storage Type
       * - go to Onboarding
       */
      untrack(() => {
        onBoarding = !$Prefs.onboarded
        Interact.stopBlocker()
        loading = false
        hideSplashScreen()
      })
    } else if (mounted && $Prefs.storageType && !storageInitStarted) {
      // Runs once. This effect reads $Prefs, so without the flag every change to a
      // preference started Storage.init() and a location lookup again.
      storageInitStarted = true
      /**
       * If Mounted and Storage Type set
       * - initialize Storage
       */

      wait(200).then(() => {
        hideSplashScreen()
      })

      /**
       * Fetch location onload if configured
       * This caches a location to speed up Log creation on some mobile devices
       */
      if ($Prefs.alwaysLocate) {
        // In the background: saving never waits for it (modules/locate/locate.ts).
        // prompt: on Android, ask for the location permission here, as before.
        warmLocation({ prompt: true })
      }

      Storage.init().then(async () => {
        // await initGoals()
        wait(2000).then(() => {
          checkGoals('storage-init')
          trackLaunch()
        })
      })
    }
  })

  const checkGoals = async (caller) => {
    return loadGoalsForToday($GoalStore, $TrackableStore.trackables, { caller })
  }

  const boot = async () => {
    mounted = false
    loading = true
    mounted = true
    Interact.blocker('')
    try {
      await bootNomie($Prefs)
    } catch (e) {
      Interact.error(e.message)
    }
    Interact.stopBlocker()
    loading = false
  }

  let pluginsInitizlied: boolean = $state(false)

  onMount(async () => {
    await boot()

    // Initialize the Plugins - must await to load from storage before adding buildin plugins
    // Plugins on their own: a plugin file that can't be read used to stop everything below
    // (snapshots, sync, the back button and saving drafts on pause)
    try {
      await PluginStore.init({})
      initializeBuildinPlugins()
      // Register listeners for real-time plugin preference sync via CouchDB
      await registerPluginPreferencesListeners()
      pluginsInitizlied = true

      // Register listeners for real-time chart options sync via CouchDB
      await registerChartOptionsListener()

      // Run auto-cleanup if scheduled
      autoCleanupPlugins()
    } catch (e) {
      console.error('Plugins could not start; the rest of the app does', e)
    }

    // Android app: automatic on-device snapshots and the start-up data check
    startSnapshotScheduler()

    // One-time tasks: plan.json read once when idle (Plan tab dot); a deleted note reopens its task
    startPlanTasks()

    // Sync between devices: started only when it's on for this device (docs/specs/SYNC.md)
    startSyncWhenOn()
    listenForPairingLinks(isNative())

    // Save pending edits before the app goes to the background; refresh on return; back button
    refreshWallpaperColors()
    startLifecycle({
      onResume: () => {
        checkIfNewDay()
        refreshPlanToday()
        setDocParams()
        // A current position for the first entry after coming back
        if (getRawPrefs().alwaysLocate) warmLocation()
        refreshWallpaperColors()
      },
    })

    LedgerStore.hook('onLogSaved', (res) => {
      setTimeout(() => {
        checkGoals('on-log-save')
      }, 3500)
    })
    LedgerStore.hook('onLogsDeleted', (res) => {
      setTimeout(() => {
        checkGoals('on-log-deleted')
      }, 3500)
    })
    if (document.location.pathname.search('/modal') > -1) {
      document.location.href = '/'
    }
  })
</script>

<Tailwindcss />

{#if onBoarding}
  <Setup />
  <!-- <DynamicPage route="setup" /> -->
{/if}

{#if !onBoarding && $Prefs.storageType && !loading}
  {#key todayKey}
    <RouterView />
  {/key}
{/if}

<!-- General Key Command Listener -->
<AppKeyCommands />

{#if $BackdropStore2.length}
  <Backdrop2 />
{/if}

<Interactions />

<UpdateAvailable />

{#if $Interact.confetti.show}
  <Confetti />
{/if}

{#if $ToastStore.length}
  <Toasts />
{/if}
<WorkoutPill />

<DropdownMenu />

<PluginLoader />

<PointerLoader />

<div id="photo-holder" class="hidden" style="display:none">
  <img id="photo-holder-image " alt="avatar-holder" />
</div>

<style lang="postcss" global>
  .bg-primary-gradient,
  .priamry-gradient {
    @apply bg-gradient-to-tr from-primary-400 via-primary-500;
    --tw-gradient-to: rgb(var(--nomie-gradient-end));
    text-shadow: 0px 2px 4px rgba(0, 0, 0, 0.24);
  }
</style>
