// @vitest-environment jsdom
/**
 * The virtual list must hand each item to its slot unchanged, and must not let
 * Svelte's legacy deep read reach inside the items (it called every getter of every
 * log on each scroll step). A getter on the items counts how often it is read.
 */
import { describe, expect, it, vi } from 'vitest'
// jsdom has no layout: every element is 100px high, and a ResizeObserver reports it
// (bind:offsetHeight uses one), so the list renders rows as in a browser
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 100 })
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(private cb: Function) {}
    observe(target: Element) {
      const size = [{ blockSize: 100, inlineSize: 100 }]
      setTimeout(() => this.cb([{ target, contentRect: { width: 100, height: 100 }, borderBoxSize: size, contentBoxSize: size }], this), 0)
    }
    unobserve() {}
    disconnect() {}
  }
)
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import Fixture from './__fixtures__/list-of-items.svelte'

class Item {
  static reads = 0
  constructor(public id: number) {}
  get expensive() {
    Item.reads++
    return `item ${this.id}`
  }
}

describe('nvirtual-list', () => {
  it('renders the items it is given, and never reads their getters', async () => {
    Item.reads = 0
    const target = document.createElement('div')
    document.body.appendChild(target)
    const items = Array.from({ length: 50 }, (_, i) => new Item(i))
    const app = mount(Fixture, { target, props: { items } })
    flushSync()
    await new Promise((r) => setTimeout(r, 50))
    flushSync()
    const rendered = Array.from(target.querySelectorAll('[data-id]')).map((e) => Number(e.getAttribute('data-id')))
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.every((id) => items[id] instanceof Item)).toBe(true)
    expect(Item.reads).toBe(0)
    unmount(app)
  })
})
