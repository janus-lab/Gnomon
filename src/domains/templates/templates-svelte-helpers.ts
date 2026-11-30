import { closeModal, openModal } from '../../components/backdrop/BackdropStore2'
import NPaths from '../../paths'
import { createArrayStore } from '../../store/ArrayStore'
import { Template } from './templates-utils'
import { Trackable } from '../trackable/Trackable.class'
import TemplateEditorModal from './template-editor-modal.svelte'
import TemplateManagerModal from './template-manager-modal.svelte'
import { Interact } from '../../store/interact'
import { TemplateToImport } from '../storage/storage-export.helper'
import templatePreviewModalSvelte from './template-preview-modal.svelte'
import { importStorageArchive } from '../storage/import-export'
import { showToast } from '../../components/toast/ToastStore'
import { getRawPrefs } from '../preferences/Preferences'
import { InitTrackableStore, TrackableStore } from '../trackable/TrackableStore'
import { initializeDashStore } from '../dashboard2/DashStore'
import { initUniboardStore } from '../board/UniboardStore'
import { LocationStore } from '../locations/LocationStore'
import { GoalStore } from '../goals/GoalStore'
import { PivotStore } from '../analytics/PivotStore'
import { PluginStore } from '../plugins/PluginStore'
import is from '../../utils/is/is'
import { navigate } from '../../vendor/svelte-navigator'
import { get } from 'svelte/store'
import { TrackerStore } from '../tracker/TrackerStore'
import { loadExercise, updateExercise } from '../exercise/ExerciseStore'
import { addTemplateRoutines, describeRoutineProblems, normalizeTemplateRoutines, planRoutineInstall, type RoutineInstallPlan } from './template-routines'

/* Creating a store for the templates. */
export const TemplateStore = createArrayStore(NPaths.storage.templates(), {
  key: 'id',
  label: 'Template',
  itemInitializer: (item) => {
    return new Template(item)
  },
  itemSerializer: (item: Template) => {
    return item.asObject
  },
})

/**
 * It opens a modal with the id `template-manager` and the component `TemplateManagerModal`
 */
export const openTemplateManager = () => {
  openModal({
    id: 'template-manager',
    component: TemplateManagerModal,
  })
}

export const openAnalytics = () => {
  navigate('/analytics')
}

export const openAfterNomie = () => {
  navigate('/afternomie')
}

/**
 * It closes the template manager modal
 */
export const closeTemplateManager = () => {
  closeModal('template-manager')
}

/**
 * It prompts the user for a URL, then opens the template at that URL
 */
export const openExternalTemplate = async (_url?:string) => {
  try {
    const url = _url || await Interact.prompt('Template URL', 'Full url to the template', {
      placeholder: `https://url-to-template`,
    })
    if (`${url || ''}`.length) {
      if (is.url(url)) {
        openTemplateRef(url)
      } else {
        throw new Error('Invalid URL, please try again')
      }
    }
  } catch (e) {
    Interact.error(`${e.message}`)
  }
}

/**
 * It takes a URL, fetches the JSON from that URL, and then opens a preview of the template
 * @param {string} url - The URL of the template you want to open.
 * @returns A function that takes a url and returns a promise that resolves to a template preview.
 */
export const openTemplateRef = async (url: string) => {
  try {
    const call = await fetch(url)
    const payload = await call.json()
    if (payload && payload.type == 'template') {
      // Convert trackables to Trackable instances for proper reactivity
      if (payload.trackables && Array.isArray(payload.trackables)) {
        payload.trackables = payload.trackables.map((t: any) =>
          t instanceof Trackable ? t : new Trackable(t)
        )
      }
      const template = new Template(payload)
      return openTemplatePreview(template, true)
    } else {
      throw new Error('Invalid Template Type')
    }
  } catch (e) {
    Interact.error(`${e}`)
  }
}

/**
 * It opens a modal with the template preview component
 * @param {Template | undefined} [template] - The template to preview.
 */
export const openTemplatePreview = (template?: Template | undefined, copyable: boolean = false) => {
  openModal({
    id: 'template-preview',
    component: templatePreviewModalSvelte,
    componentProps: {
      template,
      copyable,
    },
  })
}

/**
 * It opens a modal with the id `template-editor` and the component `TemplateEditorModal`
 */
export const openTemplateEditor = (template?: Template | undefined) => {
  openModal({
    id: 'template-editor',
    component: TemplateEditorModal,
    componentProps: {
      template,
    },
  })
}

/**
 * It closes the modal with the id of 'template-editor'
 */
export const closeTemplateEditor = () => {
  closeModal('template-editor')
}

/**
 * Asks, then installs the template (installTemplate) and says what happened
 * @param {Template} template - Template - this is the template object that is passed to the function.
 * @param {string} closeModalId - Optional modal ID to close after import (defaults to 'template-preview')
 */
export const useTemplate = async (template: Template, closeModalId: string = 'template-preview') => {
  const confirmed = await Interact.confirm(`Install the ${template.name} template?`)
  if (confirmed) {
    const result = await installTemplate(template)
    if (!result.ok) {
      await Interact.alert(`${template.name} could not be fully installed`, `${result.error} Nothing already on this phone was changed; installing again completes it.`)
      return
    }
    const problems = result.routines ? describeRoutineProblems(result.routines) : []
    if (problems.length) await Interact.alert(`${template.name} installed`, problems.join('\n'))
    else showToast({ message: `${template.name} installed` })
    closeModal(closeModalId)
  }
}

export type InstallResult = { ok: boolean; error?: string; routines?: RoutineInstallPlan }

/**
 * Install a template, adding only what is missing, in a fixed order:
 * 1. trackers, tabs, dashboards, goals, pivots, locations, plugins (the backup importer);
 * 2. workout routines, through the exercise queue (exercise.json is never written whole),
 *    only after step 1 succeeded, so their trackers exist.
 * Installing again is safe: what is already there is kept, so it finishes the job.
 */
export const installTemplate = async (template: Template): Promise<InstallResult> => {
  const backup: any = TemplateToImport(template, getRawPrefs().useMetric)
  const installed = await importStorageArchive(backup, { silent: true, addMissingOnly: true })
  if (!installed) return { ok: false, error: 'Some items could not be saved.' }

  // Reinitialize all stores to load newly imported data
  let trackables = await InitTrackableStore();
  initializeDashStore();
  initUniboardStore(trackables);
  LocationStore.init();
  GoalStore.init();
  PivotStore.init();
  PluginStore.init();

  const routines = normalizeTemplateRoutines((template as any).routines)
  if (!routines.length) return { ok: true }
  try {
    const file = await loadExercise()
    const plan = planRoutineInstall(routines, file, get(TrackerStore) as any)
    if (plan.add.length) await updateExercise((f) => addTemplateRoutines(f, plan.add, Date.now()))
    return { ok: true, routines: plan }
  } catch (e: any) {
    console.error('Template routines could not be saved', e)
    return { ok: false, error: `Its trackers were added, but its workout routines could not be saved (${e?.message || e}).` }
  }
}
