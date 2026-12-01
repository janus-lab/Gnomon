/**
 * The connection to a relay (docs/specs/SYNC.md §10, §12): protocol v1 over HTTPS, encryption
 * around it, and the optional live connection. The engine sees only a RelayConnector.
 */
import type { BatchData, RelayBatch, RelayConnector } from './sync-device'
import { openJSON, sealJSON, SyncCryptoError, type SyncKeys } from './sync-crypto'

export type RelayErrorKind = 'offline' | 'auth' | 'no-group' | 'exists' | 'too-large' | 'server' | 'protocol' | 'away-too-long' | 'unreadable'

export class RelayError extends Error {
  constructor(public kind: RelayErrorKind, message: string, public status = 0) {
    super(message)
    this.name = 'RelayError'
  }
}

export type RelayInfo = { protocol: number; live: boolean; maxBatchBytes: number; maxRequestBytes: number; maxPage: number; maxAppend: number }

/** Normalise what someone typed as a relay address. Null when it can't be one */
export const normaliseRelayUrl = (text: string): string | null => {
  let t = String(text || '').trim()
  if (!t) return null
  if (!/^[a-z]+:\/\//i.test(t)) t = `https://${t}`
  try {
    const u = new URL(t)
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null
    if (u.search || u.hash || u.username) return null
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`
  } catch (e) {
    return null
  }
}

type Fetch = typeof globalThis.fetch

/** Plain protocol v1 calls. Batch data here is already encrypted text */
export class HttpRelay {
  info: RelayInfo | null = null
  constructor(public base: string, public groupId: string, private token: string, private opts: { fetch?: Fetch; timeoutMs?: number } = {}) {}

  private async call(method: string, path: string, body?: any): Promise<any> {
    const f = this.opts.fetch || globalThis.fetch.bind(globalThis)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs || 20000)
    let res: Response
    try {
      res = await f(`${this.base}${path}`, {
        method,
        headers: {
          ...(path === '/v1/info' ? {} : { authorization: `Bearer ${this.token}` }),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        cache: 'no-store',
      })
    } catch (e) {
      throw new RelayError('offline', 'The relay could not be reached')
    } finally {
      clearTimeout(timer)
    }
    let json: any = null
    try {
      json = await res.json()
    } catch (e) {}
    if (res.ok) {
      if (json === null || typeof json !== 'object') throw new RelayError('protocol', 'The relay answered something that is not a Nomie relay', res.status)
      return json
    }
    const code = json?.error
    if (res.status === 401) throw new RelayError('auth', 'The relay refused this device (wrong code)', 401)
    if (res.status === 404 && code === 'no-group') throw new RelayError('no-group', 'This sync group is not on the relay', 404)
    if (res.status === 409) throw new RelayError('exists', 'This sync group already exists', 409)
    if (res.status === 413) throw new RelayError('too-large', 'A change is too large for the relay', 413)
    if (res.status >= 500 || res.status === 429) throw new RelayError('server', `The relay had a problem (${res.status})`, res.status)
    throw new RelayError('protocol', `The relay answered ${res.status}${code ? ` (${code})` : ''}`, res.status)
  }

  async getInfo(): Promise<RelayInfo> {
    const j = await this.call('GET', '/v1/info')
    if (j.protocol !== 1) throw new RelayError('protocol', j.protocol > 1 ? 'The relay is newer than this Gnomon: update Gnomon' : 'Not a Nomie relay')
    this.info = {
      protocol: 1,
      live: !!j.live,
      maxBatchBytes: j.maxBatchBytes || 1000000,
      maxRequestBytes: j.maxRequestBytes || 4000000,
      maxPage: j.maxPage || 100,
      maxAppend: j.maxAppend || 20,
    }
    return this.info
  }

  createGroup = () => this.call('POST', `/v1/g/${this.groupId}`)
  groupStatus = (): Promise<{ lastSeq: number; first: number; snapshot: any }> => this.call('GET', `/v1/g/${this.groupId}`)
  deleteGroup = () => this.call('DELETE', `/v1/g/${this.groupId}`)

  async pushRaw(batches: Array<{ id: string; data: string }>): Promise<Array<number>> {
    const info = this.info || (await this.getInfo())
    const seqs: Array<number> = []
    let chunk: Array<{ id: string; data: string }> = []
    let bytes = 0
    const flush = async () => {
      if (!chunk.length) return
      const r = await this.call('POST', `/v1/g/${this.groupId}/batches`, { batches: chunk })
      if (!Array.isArray(r.seqs) || r.seqs.length !== chunk.length) throw new RelayError('protocol', 'The relay did not confirm every batch')
      seqs.push(...r.seqs)
      chunk = []
      bytes = 0
    }
    for (const b of batches) {
      if (b.data.length > info.maxBatchBytes) throw new RelayError('too-large', 'A change is too large for the relay')
      if (chunk.length >= info.maxAppend || bytes + b.data.length + 200 > info.maxRequestBytes) await flush()
      chunk.push(b)
      bytes += b.data.length + b.id.length + 20
    }
    await flush()
    return seqs
  }

  async pullRaw(after: number, limit: number): Promise<{ batches: Array<{ seq: number; id: string; data: string }>; more: boolean; first: number }> {
    const info = this.info || (await this.getInfo())
    const r = await this.call('GET', `/v1/g/${this.groupId}/batches?after=${after}&limit=${Math.min(limit, info.maxPage)}`)
    if (!Array.isArray(r.batches)) throw new RelayError('protocol', 'The relay sent no batch list')
    // Batches this device never saw were removed (it was away longer than the relay keeps them)
    if (typeof r.first === 'number' && r.first > after + 1 && (r.batches.length === 0 || r.batches[0].seq > after + 1))
      throw new RelayError('away-too-long', 'This device was away longer than the relay keeps changes: join again')
    return r
  }
}

/** The engine's view: batches go out encrypted, come back decrypted; tampering is refused */
export class EncryptedRelay implements RelayConnector {
  constructor(public http: HttpRelay, private keys: SyncKeys) {}

  async push(batches: Array<{ id: string; data: BatchData }>): Promise<Array<number>> {
    const sealed = []
    for (const b of batches) sealed.push({ id: b.id, data: await sealJSON(this.keys, `batch|${b.id}`, b.data) })
    return this.http.pushRaw(sealed)
  }

  async pull(after: number, limit: number): Promise<{ batches: Array<RelayBatch>; more: boolean }> {
    const r = await this.http.pullRaw(after, limit)
    const out: Array<RelayBatch> = []
    let last = after
    for (const b of r.batches) {
      if (typeof b.seq !== 'number' || b.seq <= last) throw new RelayError('protocol', 'The relay sent batches out of order')
      last = b.seq
      let data: any
      try {
        data = await openJSON(this.keys, `batch|${b.id}`, b.data)
      } catch (e) {
        if (e instanceof SyncCryptoError) throw new RelayError('unreadable', `Batch ${b.seq} on the relay can't be read: ${e.message}`)
        throw e
      }
      out.push({ seq: b.seq, id: b.id, data })
    }
    return { batches: out, more: !!r.more }
  }
}

/**
 * The live connection: tells when a new batch arrived. Optional: without it, the app checks on
 * open, on resume and on a timer while on screen. Never reconnects by itself; the caller decides
 * (only while Nomie is on screen).
 */
export const openLive = (
  http: HttpRelay,
  token: string,
  on: { batch(seq: number): void; closed(): void },
  WS: typeof WebSocket | undefined = (globalThis as any).WebSocket,
): { close(): void } | null => {
  if (!WS) return null
  const url = `${http.base.replace(/^http/, 'ws')}/v1/g/${http.groupId}/live`
  let ws: WebSocket
  try {
    ws = new WS(url, ['nomie-sync-v1', `t.${token}`])
  } catch (e) {
    return null
  }
  let closed = false
  let keepAlive: any = null
  const finish = () => {
    if (closed) return
    closed = true
    if (keepAlive) clearInterval(keepAlive)
    on.closed()
  }
  ws.onopen = () => {
    // Keeps mobile networks from dropping an idle connection; answered by the relay without waking it
    keepAlive = setInterval(() => {
      try {
        ws.send('ping')
      } catch (e) {}
    }, 45000)
  }
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string' || ev.data === 'pong') return
    try {
      const m = JSON.parse(ev.data)
      if (typeof m.seq === 'number') on.batch(m.seq)
    } catch (e) {}
  }
  ws.onclose = finish
  ws.onerror = finish
  return {
    close() {
      if (keepAlive) clearInterval(keepAlive)
      closed = true
      try {
        ws.close(1000)
      } catch (e) {}
    },
  }
}
