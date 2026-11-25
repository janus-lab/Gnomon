/**
 * A small file interface used by native backups and snapshots.
 *
 * The Capacitor implementation writes into app-private storage on Android
 * (Directory.Data for snapshots, Directory.Cache for files that are shared).
 * Tests use createMemoryFileStore, which can fail on demand.
 */
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'

export type FileEntry = { name: string; size: number }

export interface FileStore {
  /** Create or replace a file (parent folders are created) */
  write(path: string, text: string): Promise<void>
  append(path: string, text: string): Promise<void>
  read(path: string): Promise<string>
  /** Files directly inside a folder; [] when the folder does not exist */
  list(dir: string): Promise<Array<FileEntry>>
  rename(from: string, to: string): Promise<void>
  remove(path: string): Promise<void>
  exists(path: string): Promise<boolean>
  /** file:// URI, for the share sheet */
  uri(path: string): Promise<string>
}

export const createCapacitorFileStore = (directory: Directory): FileStore => ({
  async write(path, text) {
    await Filesystem.writeFile({ path, data: text, directory, encoding: Encoding.UTF8, recursive: true })
  },
  async append(path, text) {
    await Filesystem.appendFile({ path, data: text, directory, encoding: Encoding.UTF8 })
  },
  async read(path) {
    const result = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 })
    return typeof result.data === 'string' ? result.data : await (result.data as Blob).text()
  },
  async list(dir) {
    try {
      const result = await Filesystem.readdir({ path: dir, directory })
      return result.files.filter((f) => f.type === 'file').map((f) => ({ name: f.name, size: f.size }))
    } catch (e) {
      return []
    }
  },
  async rename(from, to) {
    await Filesystem.rename({ from, to, directory, toDirectory: directory })
  },
  async remove(path) {
    await Filesystem.deleteFile({ path, directory })
  },
  async exists(path) {
    try {
      await Filesystem.stat({ path, directory })
      return true
    } catch (e) {
      return false
    }
  },
  async uri(path) {
    return (await Filesystem.getUri({ path, directory })).uri
  },
})

/** In-memory FileStore for tests. `fail` holds operations that should throw, e.g. 'rename:a.json' */
export const createMemoryFileStore = () => {
  const files = new Map<string, string>()
  const fail = new Set<string>()
  const check = (op: string, path: string) => {
    if (fail.has(`${op}:${path}`) || fail.has(`${op}:*`)) throw new Error(`${op} failed: ${path}`)
  }
  // Each write is stored as UTF-8, like the real Filesystem plugin: a lone surrogate
  // (half an emoji) becomes U+FFFD, so tests see the same corruption a device would.
  const utf8 = (text: string) => new TextDecoder().decode(new TextEncoder().encode(text))
  const store: FileStore = {
    async write(path, text) {
      check('write', path)
      files.set(path, utf8(text))
    },
    async append(path, text) {
      check('append', path)
      files.set(path, (files.get(path) || '') + utf8(text))
    },
    async read(path) {
      check('read', path)
      if (!files.has(path)) throw new Error(`no such file: ${path}`)
      return files.get(path) as string
    },
    async list(dir) {
      const prefix = `${dir}/`
      return Array.from(files.keys())
        .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
        .map((p) => ({ name: p.slice(prefix.length), size: (files.get(p) as string).length }))
    },
    async rename(from, to) {
      check('rename', from)
      if (!files.has(from)) throw new Error(`no such file: ${from}`)
      files.set(to, files.get(from) as string)
      files.delete(from)
    },
    async remove(path) {
      check('remove', path)
      files.delete(path)
    },
    async exists(path) {
      return files.has(path)
    },
    async uri(path) {
      return `file:///memory/${path}`
    },
  }
  return { store, files, fail }
}

/** SHA-256 of a text (UTF-8), as lowercase hex */
export const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

const CHUNK = 512 * 1024

/**
 * Write a file so it is either complete and verified, or not there at all:
 * write `<path>.partial` in chunks, read it back, compare the SHA-256, then
 * rename it to `<path>`. A crash at any point leaves at most a .partial file,
 * which recovery deletes. Returns the hash and size of what was written.
 */
export const writeVerified = async (
  store: FileStore,
  path: string,
  text: string
): Promise<{ sha256: string; bytes: number }> => {
  const partial = `${path}.partial`
  const expected = await sha256Hex(text)
  if (await store.exists(partial)) await store.remove(partial)
  // Chunks never end inside a surrogate pair: each chunk is encoded to UTF-8 on its
  // own, and half an emoji would become U+FFFD and fail the check below.
  let start = 0
  let first = true
  while (first || start < text.length) {
    let end = Math.min(start + CHUNK, text.length)
    const last = text.charCodeAt(end - 1)
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1
    const chunk = text.slice(start, end)
    if (first) await store.write(partial, chunk)
    else await store.append(partial, chunk)
    first = false
    start = end
  }
  const readBack = await store.read(partial)
  const actual = await sha256Hex(readBack)
  if (actual !== expected) {
    await store.remove(partial).catch(() => undefined)
    throw new Error(`The file ${path} did not verify after writing (hash mismatch); it was not kept.`)
  }
  await store.rename(partial, path)
  // Size in UTF-8 bytes, as stored on disk (what the native side counts)
  return { sha256: expected, bytes: new TextEncoder().encode(readBack).length }
}
