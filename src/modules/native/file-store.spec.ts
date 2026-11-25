/**
 * writeVerified with text that is not plain ASCII. The memory store encodes each write
 * as UTF-8, like the Android Filesystem plugin.
 */
import { describe, expect, it } from 'vitest'
import { createMemoryFileStore, writeVerified } from './file-store'

const CHUNK = 512 * 1024

describe('writeVerified', () => {
  it('keeps an emoji that falls on a chunk boundary (it used to be split and fail the check)', async () => {
    const { store, files } = createMemoryFileStore()
    const text = 'a'.repeat(CHUNK - 1) + '😀' + 'b'.repeat(10)
    const res = await writeVerified(store, 'x.json', text)
    expect(files.get('x.json')).toBe(text)
    expect(res.bytes).toBe(new TextEncoder().encode(text).length)
  })

  it('reports the size in UTF-8 bytes', async () => {
    const { store } = createMemoryFileStore()
    const text = JSON.stringify({ note: 'καφές ☕ #mood(4) 😀' })
    const res = await writeVerified(store, 'y.json', text)
    expect(res.bytes).toBe(new TextEncoder().encode(text).length)
    expect(res.bytes).toBeGreaterThan(text.length)
  })

  it('handles many boundaries and an empty text', async () => {
    const { store, files } = createMemoryFileStore()
    const text = ('x'.repeat(CHUNK - 1) + '🙂').repeat(3)
    await writeVerified(store, 'z.json', text)
    expect(files.get('z.json')).toBe(text)
    await writeVerified(store, 'e.json', '')
    expect(files.get('e.json')).toBe('')
  })
})
