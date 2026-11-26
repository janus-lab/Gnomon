// @vitest-environment jsdom
/**
 * Nomie's dialogs (round 9 review):
 * - A prompt's Cancel kept the typed text, and Interact.prompt resolved with it: Cancel
 *   acted as OK ("Add New Tab": type a name, Cancel -> the tab was created). Upstream bug.
 * - Android back closed alert / confirm / prompt without resolving them, so the caller
 *   waited forever (the Workout screen stayed busy after Back on "Finish this workout?").
 * - Android back did not close drop-down and header menus, and could remove the
 *   "busy" blocker of a running backup or import.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  if (!window.matchMedia)
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }) })
})
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), minimizeApp: vi.fn(() => Promise.resolve()) } }))

import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import Prompt from './prompt.svelte'
import AlertBox from './alertbox.svelte'
import { BackdropStore2, closeModal, openModal } from '../backdrop/BackdropStore2'
import { DropdownMenuStore } from '../menu/dropdown-menu.store'
import { MenuBlockerStore, showMenuBlocker } from '../menu/useDropmenu'
import { Interact } from '../../store/interact'
import { CLOSE_MENUS_EVENT, handleBackButton } from '../../modules/native/lifecycle'

const render = (component: any, payload: any) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const app = mount(component, { target, props: { id: 'test-dialog', payload } })
  flushSync()
  const click = (sel: string) => {
    ;(target.querySelector(sel) as HTMLButtonElement).click()
    flushSync()
  }
  return { target, click, done: () => unmount(app) }
}

afterEach(() => {
  BackdropStore2.set([])
  MenuBlockerStore.set(false)
  DropdownMenuStore.close()
})

describe('prompt and alert box buttons', () => {
  it('Cancel on a prompt with typed text answers false, not the text', () => {
    const onInteract = vi.fn()
    const d = render(Prompt, { title: 'Add New Tab', value: 'Gym', valueType: 'text', ok: 'Next', cancel: 'Cancel', onInteract })
    d.click('#alert-cancel')
    expect(onInteract).toHaveBeenCalledTimes(1)
    expect(onInteract.mock.calls[0][0].value).toBe(false)
    d.done()
  })

  it('OK on a prompt answers the typed text', () => {
    const onInteract = vi.fn()
    const d = render(Prompt, { title: 'Add New Tab', value: 'Gym', valueType: 'text', ok: 'Next', cancel: 'Cancel', onInteract })
    d.click('#alert-ok')
    expect(onInteract.mock.calls[0][0].value).toBe('Gym')
    d.done()
  })

  it('a confirm still answers true / false', () => {
    const yes = vi.fn()
    const a = render(AlertBox, { title: 'Delete?', ok: 'Delete', cancel: 'Cancel', onInteract: yes })
    a.click('#alert-ok')
    expect(yes.mock.calls[0][0].value).toBe(true)
    a.done()
    const no = vi.fn()
    const b = render(AlertBox, { title: 'Delete?', ok: 'Delete', cancel: 'Cancel', onInteract: no })
    b.click('#alert-cancel')
    expect(no.mock.calls[0][0].value).toBe(false)
    b.done()
  })
})

describe('Interact dialogs closed with Android back', () => {
  const top = () => get(BackdropStore2).slice(-1)[0]

  it('confirm resolves false', async () => {
    const answer = Interact.confirm('Finish this workout?', undefined, 'Finish')
    expect(top()).toBeTruthy()
    expect(handleBackButton(true)).toBe('sheet')
    await expect(answer).resolves.toBe(false)
    expect(get(BackdropStore2).length).toBe(0)
  })

  it('prompt resolves false (cancel), not the prefilled value', async () => {
    const answer = Interact.prompt('New Name', undefined, { value: 'Gym' })
    handleBackButton(true)
    await expect(answer).resolves.toBe(false)
  })

  it('alert resolves', async () => {
    const answer = Interact.alert('Saved')
    handleBackButton(true)
    await expect(answer).resolves.toBeUndefined()
  })

  it('OK then the normal close resolves once, with OK', async () => {
    const answer = Interact.confirm('Delete this routine?', undefined, 'Delete')
    const modal = top()
    modal.componentProps.payload.onInteract({ value: true })
    closeModal(modal.id)
    await expect(answer).resolves.toBe(true)
  })
})

describe('Android back with menus and the busy blocker', () => {
  it('closes an open drop-down menu first, leaving the sheet below', () => {
    openModal({ id: 'goal-editor', component: AlertBox, componentProps: { payload: {} } })
    DropdownMenuStore.present([{ title: 'x', click() {} }] as any)
    expect(handleBackButton(true)).toBe('menu')
    expect(get(DropdownMenuStore).visible).toBe(false)
    expect(get(BackdropStore2).map((m) => m.id)).toEqual(['goal-editor'])
  })

  it('closes an open header menu (menu-inline) by event', () => {
    const closed = vi.fn()
    window.addEventListener(CLOSE_MENUS_EVENT, closed)
    showMenuBlocker()
    expect(handleBackButton(true)).toBe('menu')
    expect(closed).toHaveBeenCalledTimes(1)
    expect(get(MenuBlockerStore)).toBe(false)
    window.removeEventListener(CLOSE_MENUS_EVENT, closed)
  })

  it('never removes the busy blocker of a running backup or import', () => {
    openModal({ id: 'blocker', component: AlertBox, componentProps: { payload: {} } })
    expect(handleBackButton(true)).toBe('busy')
    expect(get(BackdropStore2).map((m) => m.id)).toEqual(['blocker'])
  })

  it('with nothing open, goes back in the app', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)
    window.history.pushState({}, '', '/track')
    expect(handleBackButton(true)).toBe('back')
    expect(back).toHaveBeenCalled()
    back.mockRestore()
  })
})

let unmountOnEmpty = () => undefined as any
describe('closing a sheet with a tap outside it (round 10)', () => {
  it('runs its onClose, like Android back (it used to drop the sheet silently)', async () => {
    const Backdrop2 = (await import('../backdrop/backdrop2.svelte')).default
    // jsdom has no Web Animations (the sheets' fly transition)
    if (!(Element.prototype as any).animate)
      (Element.prototype as any).animate = () => ({ cancel() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0 })
    const target = document.createElement('div')
    document.body.appendChild(target)
    const onClose = vi.fn()
    // App.svelte mounts the backdrop while a sheet is open
    openModal({ id: 'popmenu-x', component: AlertBox, tappable: true, onClose, componentProps: { payload: {} }, position: 'bottom' })
    const app = mount(Backdrop2, { target })
    flushSync()
    unmountOnEmpty = () => unmount(app)
    ;(target.querySelector('.backdrop2') as HTMLElement).click()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(get(BackdropStore2)).toEqual([])
    unmountOnEmpty()
  })

  it('the backup destination menu answers "cancel" when closed without a choice', async () => {
    const { chooseBackupDestination } = await import('../../domains/storage/import-export')
    const p = chooseBackupDestination(10, 2048)
    await vi.waitFor(() => expect(get(BackdropStore2).length).toBe(1))
    closeModal(get(BackdropStore2)[0].id)
    expect(await p).toBe('cancel')
  })

  it('a choice in the backup destination menu wins over its closing', async () => {
    const { chooseBackupDestination } = await import('../../domains/storage/import-export')
    const p = chooseBackupDestination(10, 2048)
    await vi.waitFor(() => expect(get(BackdropStore2).length).toBe(1))
    const top = get(BackdropStore2)[0]
    top.componentProps.menu.buttons[0].click()
    closeModal(top.id)
    expect(await p).toBe('folder')
  })
})

describe('prompts (round 10)', () => {
  it('a one-step prompt answers with Done, not Next', async () => {
    Interact.prompt('Add New Tab')
    const top = get(BackdropStore2)[get(BackdropStore2).length - 1]
    expect(top.componentProps.payload.ok).toBe('Done')
    closeModal(top.id)
  })

  it('the field takes focus when the prompt opens, with a name to change selected', () => {
    vi.useFakeTimers()
    const d = render(Prompt, { title: 'New Name', value: 'Gym', valueType: 'text', ok: 'Done', cancel: 'Cancel', onInteract: vi.fn() })
    const input = d.target.querySelector('input') as HTMLInputElement
    expect(document.activeElement).not.toBe(input)
    vi.advanceTimersByTime(150)
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3])
    d.done()
    vi.useRealTimers()
  })
})

describe('the dimmed background (round 10)', () => {
  it('stays dimmed when a transparent busy screen opens over an editor', async () => {
    const Backdrop2 = (await import('../backdrop/backdrop2.svelte')).default
    if (!(Element.prototype as any).animate)
      (Element.prototype as any).animate = () => ({ cancel() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0 })
    openModal({ id: 'goal-editor', component: AlertBox, componentProps: { payload: {} } })
    openModal({ id: 'blocker', component: AlertBox, transparent: true, componentProps: { payload: {} } })
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(Backdrop2, { target })
    flushSync()
    const root = target.querySelector('.backdrop2') as HTMLElement
    expect(root.classList.contains('bg-transparent')).toBe(false)
    unmount(app)
  })
})
