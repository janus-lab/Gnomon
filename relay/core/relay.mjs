/**
 * Nomie sync relay, protocol v1 (docs/specs/SYNC.md §10): a dumb, encrypted mailbox.
 *
 * Every host (Cloudflare, the home server, tests) runs this same file with its own storage.
 * It never sees what is inside a batch: data is an opaque string the devices encrypted.
 *
 * Plain JavaScript using only the standard Fetch API (Request/Response) and WebCrypto, so it
 * runs unchanged in Node 18+, Cloudflare Workers and browsers. No dependencies.
 *
 * A host provides, per group, a store with these async methods (all must be atomic per call):
 *   getGroup()                         -> { tokenHash, created } | null
 *   createGroup(tokenHash, now)
 *   deleteGroup()
 *   append(batches [{id, data}], now)  -> seqs   (an id already stored returns its old seq)
 *   list(after, limit)                 -> { batches: [{seq, id, data}], more, first }
 *   lastSeq()                          -> number
 *   putSnapshotPart(upload, part, parts, upTo, data, now)  -> true when the snapshot is complete
 *   getSnapshot()                      -> { upTo, parts, upload, at } | null
 *   getSnapshotPart(part)              -> string | null
 *   prune(upTo, before)                -> number removed (batches seq <= upTo stored before `before`)
 */

export const PROTOCOL = 1
export const LIMITS = Object.freeze({
  /** One batch's data (the encrypted text). Cloudflare's SQLite rows allow 2 MB */
  maxBatchBytes: 1_000_000,
  /** One request body */
  maxRequestBytes: 4_500_000,
  /** Batches per page */
  maxPage: 200,
  /** Batches per append */
  maxAppend: 50,
  /** One snapshot part */
  maxSnapshotPartBytes: 1_000_000,
  maxSnapshotParts: 1000,
})
/** Batches a snapshot covers are kept at least this long, for devices that were away (§10) */
export const RETAIN_MS = 30 * 24 * 3600 * 1000

const GROUP_RE = /^[a-z0-9]{16,64}$/
const ID_RE = /^[A-Za-z0-9:_.-]{1,100}$/
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/
export const LIVE_PROTOCOL = 'nomie-sync-v1'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '86400',
}

export const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra },
  })

const fail = (status, error, message) => json(status, { error, message })

export const info = () => ({ protocol: PROTOCOL, live: true, ...LIMITS })

export const sha256hex = async (text) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

const sameText = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

/** The bearer token of a request, or of a WebSocket upgrade (sent as a subprotocol `t.<token>`) */
export const requestToken = (request) => {
  const auth = request.headers.get('authorization') || ''
  const m = /^Bearer\s+(\S+)$/i.exec(auth)
  if (m) return m[1]
  const protos = (request.headers.get('sec-websocket-protocol') || '').split(',').map((s) => s.trim())
  const t = protos.find((p) => p.startsWith('t.'))
  return t ? t.slice(2) : null
}

/** Parse `/v1/g/<group>[/<what>]` */
export const parsePath = (pathname) => {
  const m = /^\/v1\/g\/([^/]+)(?:\/([a-z]+))?\/?$/.exec(pathname)
  if (!m) return null
  return { group: m[1], what: m[2] || '' }
}

const readBody = async (request, max) => {
  const len = Number(request.headers.get('content-length') || 0)
  if (len > max) throw Object.assign(new Error('too large'), { status: 413 })
  const text = await request.text()
  if (text.length > max) throw Object.assign(new Error('too large'), { status: 413 })
  return text
}

const intParam = (url, name, def) => {
  const v = url.searchParams.get(name)
  if (v === null || v === '') return def
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= 0 ? n : NaN
}

/**
 * Check the token against the group. Returns null when allowed, or the error response.
 */
export const authorize = async (store, request) => {
  const group = await store.getGroup()
  if (!group) return fail(404, 'no-group', 'No such sync group on this relay')
  const token = requestToken(request)
  if (!token || !TOKEN_RE.test(token)) return fail(401, 'unauthorized', 'Missing or malformed token')
  if (!sameText(await sha256hex(token), group.tokenHash)) return fail(401, 'unauthorized', 'Wrong token')
  return null
}

/**
 * Handle one request. `host.storeFor(group)` gives the group's store; `host.onAppend(group, seq)`
 * (optional) tells live listeners; `host.upgradeLive(request, group, store)` (optional) accepts
 * a WebSocket for /live after the token was checked. `host.now()` is the time (tests).
 */
export const handle = async (request, host) => {
  const now = host.now ? host.now() : Date.now()
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(request.url)
  if (url.pathname === '/v1/info' || url.pathname === '/v1/info/') {
    if (request.method !== 'GET') return fail(405, 'method', 'GET only')
    return json(200, info())
  }
  if (url.pathname === '/join' || url.pathname === '/join/') return joinPage()
  const route = parsePath(url.pathname)
  if (!route) return fail(404, 'not-found', 'Unknown address')
  if (!GROUP_RE.test(route.group)) return fail(400, 'bad-group', 'Malformed group id')
  const store = await host.storeFor(route.group)
  try {
    // Create the group (first device): idempotent for the same token
    if (route.what === '' && request.method === 'POST') {
      const token = requestToken(request)
      if (!token || !TOKEN_RE.test(token)) return fail(401, 'unauthorized', 'Missing or malformed token')
      const hash = await sha256hex(token)
      const existing = await store.getGroup()
      if (existing) {
        if (!sameText(existing.tokenHash, hash)) return fail(409, 'exists', 'This group already exists')
        return json(200, { created: false, lastSeq: await store.lastSeq() })
      }
      await store.createGroup(hash, now)
      return json(201, { created: true, lastSeq: 0 })
    }

    const denied = await authorize(store, request)
    if (denied) return denied

    if (route.what === '') {
      if (request.method === 'GET') {
        const snap = await store.getSnapshot()
        const page = await store.list(0, 0)
        return json(200, { lastSeq: await store.lastSeq(), first: page.first, snapshot: snap ? { upTo: snap.upTo, parts: snap.parts, at: snap.at } : null })
      }
      if (request.method === 'DELETE') {
        await store.deleteGroup()
        if (host.onDelete) await host.onDelete(route.group)
        return json(200, { deleted: true })
      }
      return fail(405, 'method', 'Not allowed here')
    }

    if (route.what === 'batches') {
      if (request.method === 'GET') {
        const after = intParam(url, 'after', 0)
        const limit = Math.min(intParam(url, 'limit', LIMITS.maxPage), LIMITS.maxPage)
        if (Number.isNaN(after) || Number.isNaN(limit) || limit < 1) return fail(400, 'bad-request', 'after and limit must be whole numbers')
        return json(200, await store.list(after, limit))
      }
      if (request.method === 'POST') {
        let body
        try {
          body = JSON.parse(await readBody(request, LIMITS.maxRequestBytes))
        } catch (e) {
          if (e.status === 413) return fail(413, 'too-large', 'Request too large')
          return fail(400, 'bad-json', 'Body must be JSON')
        }
        const batches = body && body.batches
        if (!Array.isArray(batches) || !batches.length || batches.length > LIMITS.maxAppend) return fail(400, 'bad-request', `batches: 1 to ${LIMITS.maxAppend}`)
        const seen = new Set()
        for (const b of batches) {
          if (!b || typeof b.id !== 'string' || !ID_RE.test(b.id)) return fail(400, 'bad-id', 'Malformed batch id')
          if (typeof b.data !== 'string' || !b.data.length) return fail(400, 'bad-data', 'Batch data must be a non-empty string')
          if (b.data.length > LIMITS.maxBatchBytes) return fail(413, 'too-large', 'Batch too large')
          if (seen.has(b.id)) return fail(400, 'bad-id', 'The same batch id twice')
          seen.add(b.id)
        }
        const before = await store.lastSeq()
        const seqs = await store.append(batches.map((b) => ({ id: b.id, data: b.data })), now)
        const last = await store.lastSeq()
        if (last > before && host.onAppend) await host.onAppend(route.group, last)
        return json(200, { seqs })
      }
      return fail(405, 'method', 'GET or POST')
    }

    if (route.what === 'snapshot') {
      if (request.method === 'GET') {
        const snap = await store.getSnapshot()
        if (!snap) return fail(404, 'no-snapshot', 'No snapshot yet')
        const part = intParam(url, 'part', -1)
        if (part === -1) return json(200, { upTo: snap.upTo, parts: snap.parts, upload: snap.upload, at: snap.at })
        if (Number.isNaN(part) || part >= snap.parts) return fail(400, 'bad-request', 'No such part')
        const data = await store.getSnapshotPart(part)
        if (data === null || data === undefined) return fail(404, 'no-snapshot', 'Part missing')
        return json(200, { part, data })
      }
      if (request.method === 'PUT') {
        const upTo = intParam(url, 'upTo', NaN)
        const part = intParam(url, 'part', NaN)
        const parts = intParam(url, 'parts', NaN)
        const upload = url.searchParams.get('upload') || ''
        if ([upTo, part, parts].some(Number.isNaN) || parts < 1 || parts > LIMITS.maxSnapshotParts || part >= parts || !ID_RE.test(upload))
          return fail(400, 'bad-request', 'upTo, part, parts and upload are required')
        if (upTo > (await store.lastSeq())) return fail(400, 'bad-request', 'upTo is beyond the last batch')
        let data
        try {
          data = await readBody(request, LIMITS.maxSnapshotPartBytes)
        } catch (e) {
          return fail(413, 'too-large', 'Part too large')
        }
        if (!data.length) return fail(400, 'bad-data', 'Empty part')
        const complete = await store.putSnapshotPart(upload, part, parts, upTo, data, now)
        if (complete) await store.prune(upTo, now - RETAIN_MS)
        return json(200, { complete: !!complete })
      }
      return fail(405, 'method', 'GET or PUT')
    }

    if (route.what === 'live') {
      if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return fail(426, 'upgrade', 'WebSocket only')
      if (!host.upgradeLive) return fail(501, 'no-live', 'This relay has no live connection')
      return host.upgradeLive(request, route.group, store)
    }
    return fail(404, 'not-found', 'Unknown address')
  } catch (e) {
    console.error('relay error', e)
    return fail(500, 'server', 'The relay failed; try again')
  }
}

/**
 * A store in memory (tests, and a reference for hosts). Same behaviour as the real ones.
 */
export const memoryStore = () => {
  let group = null
  let batches = []
  let ids = new Map()
  let seq = 0
  let snapshot = null
  let pending = null
  return {
    async getGroup() {
      return group
    },
    async createGroup(tokenHash, now) {
      group = { tokenHash, created: now }
    },
    async deleteGroup() {
      group = null
      batches = []
      ids = new Map()
      seq = 0
      snapshot = null
      pending = null
    },
    async append(list, now) {
      return list.map((b) => {
        if (ids.has(b.id)) return ids.get(b.id)
        seq++
        batches.push({ seq, id: b.id, data: b.data, at: now })
        ids.set(b.id, seq)
        return seq
      })
    },
    async list(after, limit) {
      const newer = batches.filter((b) => b.seq > after)
      return {
        batches: newer.slice(0, limit).map(({ seq, id, data }) => ({ seq, id, data })),
        more: newer.length > limit,
        first: batches.length ? batches[0].seq : seq + 1,
      }
    },
    async lastSeq() {
      return seq
    },
    async putSnapshotPart(upload, part, parts, upTo, data, now) {
      if (!pending || pending.upload !== upload) pending = { upload, parts, upTo, data: new Map() }
      if (pending.parts !== parts || pending.upTo !== upTo) return false
      pending.data.set(part, data)
      if (pending.data.size < parts) return false
      snapshot = { upTo, parts, upload, at: now, data: Array.from({ length: parts }, (_, i) => pending.data.get(i)) }
      pending = null
      return true
    },
    async getSnapshot() {
      return snapshot ? { upTo: snapshot.upTo, parts: snapshot.parts, upload: snapshot.upload, at: snapshot.at } : null
    },
    async getSnapshotPart(part) {
      return snapshot ? snapshot.data[part] ?? null : null
    },
    async prune(upTo, before) {
      const keep = batches.filter((b) => !(b.seq <= upTo && b.at < before))
      const removed = batches.length - keep.length
      batches = keep
      return removed
    },
  }
}

/**
 * The page a pairing QR code opens (`<relay>/join#<code>`). The code is after `#`, so it never
 * reaches the relay: this page reads it in the browser. On Android it hands it to the Gnomon app;
 * anywhere it can open the web version of Nomie (when this relay serves it) to join there.
 */
export const joinPage = () =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Join Gnomon sync</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>body{font:16px/1.45 system-ui,sans-serif;margin:0;padding:24px;background:#f3f4f6;color:#111827}
main{max-width:28rem;margin:0 auto}a.b{display:block;text-align:center;padding:14px;border-radius:12px;margin:12px 0;text-decoration:none;font-weight:600}
.p{background:#1d4ed8;color:#fff}.s{background:#e5e7eb;color:#111827}code{font-size:15px;word-break:break-all}
@media (prefers-color-scheme:dark){body{background:#111827;color:#f9fafb}.s{background:#374151;color:#f9fafb}}</style></head>
<body><main><h1>Join Gnomon sync</h1><p id="m">Open this on the device you want to add.</p>
<a class="b p" id="app" href="#" hidden>Open in the Gnomon app</a><a class="b s" id="web" href="/" hidden>Use Gnomon in this browser</a>
<p id="c" hidden>Or type this pairing code in Gnomon (Settings → Sync → Join with a code), with this relay address:<br><code id="code"></code><br><code id="relay"></code></p>
<p><small>Treat this link like a password.</small></p></main>
<script>(function(){var code=decodeURIComponent(location.hash.slice(1)).replace(/[^A-Za-z0-9]/g,'');if(code.length!==26){document.getElementById('m').textContent='This link has no pairing code. Show the QR code again on your first device.';return}
var relay=location.origin;history.replaceState(null,'',location.pathname);document.getElementById('code').textContent=code.replace(/(.{5})(?=.)/g,'$1-');document.getElementById('relay').textContent=relay;document.getElementById('c').hidden=false;
var q='relay='+encodeURIComponent(relay)+'&code='+code;var app=document.getElementById('app');
if(/Android/i.test(navigator.userAgent)){app.href='intent://join?'+q+'#Intent;scheme=nomie6sync;end';app.hidden=false}
var web=document.getElementById('web');web.href='/#sync-join='+code;
fetch('/index.html',{method:'HEAD'}).then(function(r){if(r.ok)web.hidden=false}).catch(function(){})})()</script></body></html>`,
    { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' } },
  )
