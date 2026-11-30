#!/usr/bin/env node
/**
 * Nomie sync relay, home-server host (docs/specs/SYNC.md §11). One file, no dependencies,
 * no database: Node.js 18 or newer.
 *
 *   node relay/node/server.mjs --data ./relay-data [--port 8787] [--host 0.0.0.0] [--web ./dist]
 *
 * Storage, per group in <data>/<group>/:
 *   group.json     the token's hash (written to a temporary file, then renamed)
 *   batches.log    one JSON line per batch with a checksum; appended and flushed to disk
 *                  before the reply, so a confirmed batch survives a power cut. A torn last
 *                  line (a crash mid-write, never confirmed) is cut off when the group is loaded.
 *   snapshot.json  the current snapshot, plus its parts snap-<upload>-<n>
 *
 * Serve it over HTTPS (Tailscale `tailscale serve`, Caddy, or Cloudflare Tunnel): Nomie on
 * Android cannot talk to plain http://. See docs/sync/HOME_SERVER.md.
 */
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { promises as fsp, existsSync } from 'node:fs'
import { join, resolve, extname, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handle, authorize, LIVE_PROTOCOL } from '../core/relay.mjs'

const lineSum = (b) => createHash('sha256').update(`${b.s}|${b.i}|${b.a}|${b.d}`).digest('hex').slice(0, 16)

const writeAtomic = async (file, text) => {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  const fh = await fsp.open(tmp, 'w')
  try {
    await fh.writeFile(text)
    await fh.sync()
  } finally {
    await fh.close()
  }
  await fsp.rename(tmp, file)
}

/** A group's store on disk (the interface of relay/core/relay.mjs) */
export const fileStore = (dir) => {
  let loaded = null
  let chain = Promise.resolve()
  /** Run one operation at a time per group: appends, snapshot writes and deletes never interleave */
  const serial = (fn) => {
    const next = chain.then(fn, fn)
    chain = next.catch(() => {})
    return next
  }
  const load = async () => {
    if (loaded) return loaded
    const state = { group: null, batches: [], ids: new Map(), seq: 0, snapshot: null }
    try {
      state.group = JSON.parse(await fsp.readFile(join(dir, 'group.json'), 'utf8'))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    if (state.group) {
      let text = ''
      try {
        text = await fsp.readFile(join(dir, 'batches.log'), 'utf8')
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
      const lines = text.split('\n')
      let good = 0
      for (let n = 0; n < lines.length; n++) {
        const line = lines[n]
        if (!line) continue
        let b = null
        try {
          b = JSON.parse(line)
        } catch (e) {}
        const ok = b && typeof b.s === 'number' && b.h === lineSum(b) && b.s > state.seq
        const last = lines.slice(n + 1).every((l) => !l)
        if (!ok) {
          if (last) break // torn write, never confirmed: dropped below
          throw new Error(`relay: ${dir}/batches.log is damaged at line ${n + 1}`)
        }
        state.batches.push({ seq: b.s, id: b.i, at: b.a, data: b.d })
        state.ids.set(b.i, b.s)
        state.seq = b.s
        good += Buffer.byteLength(line) + 1
      }
      const total = Buffer.byteLength(text)
      if (good > total) {
        // The last line is whole but its newline never reached the disk: finish the line
        await fsp.appendFile(join(dir, 'batches.log'), '\n')
      } else if (good < total) {
        // Cut the torn tail off, so the next append starts on a clean line
        const fh = await fsp.open(join(dir, 'batches.log'), 'r+')
        try {
          await fh.truncate(good)
          await fh.sync()
        } finally {
          await fh.close()
        }
      }
      try {
        state.snapshot = JSON.parse(await fsp.readFile(join(dir, 'snapshot.json'), 'utf8'))
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
      if (state.group.lastSeq && state.group.lastSeq > state.seq) state.seq = state.group.lastSeq
    }
    loaded = state
    return state
  }
  return {
    async getGroup() {
      const s = await load()
      return s.group
    },
    createGroup: (tokenHash, now) =>
      serial(async () => {
        const s = await load()
        await fsp.mkdir(dir, { recursive: true })
        s.group = { tokenHash, created: now }
        await writeAtomic(join(dir, 'group.json'), JSON.stringify(s.group))
      }),
    deleteGroup: () =>
      serial(async () => {
        await fsp.rm(dir, { recursive: true, force: true })
        loaded = null
      }),
    append: (list, now) =>
      serial(async () => {
        const s = await load()
        const out = []
        const fresh = []
        let seq = s.seq
        for (const b of list) {
          if (s.ids.has(b.id)) {
            out.push(s.ids.get(b.id))
            continue
          }
          seq++
          const rec = { s: seq, i: b.id, a: now, d: b.data }
          rec.h = lineSum(rec)
          fresh.push(rec)
          out.push(seq)
        }
        if (fresh.length) {
          const fh = await fsp.open(join(dir, 'batches.log'), 'a')
          try {
            await fh.appendFile(fresh.map((r) => JSON.stringify(r)).join('\n') + '\n')
            await fh.sync()
          } finally {
            await fh.close()
          }
          // Only after the disk has them
          for (const r of fresh) {
            s.batches.push({ seq: r.s, id: r.i, at: r.a, data: r.d })
            s.ids.set(r.i, r.s)
          }
          s.seq = seq
        }
        return out
      }),
    async list(after, limit) {
      const s = await load()
      // Batches are in order: find the first one after `after`
      let lo = 0
      let hi = s.batches.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (s.batches[mid].seq <= after) lo = mid + 1
        else hi = mid
      }
      const i = lo
      const page = s.batches.slice(i, i + limit).map(({ seq, id, data }) => ({ seq, id, data }))
      return { batches: page, more: i + limit < s.batches.length, first: s.batches.length ? s.batches[0].seq : s.seq + 1 }
    },
    async lastSeq() {
      return (await load()).seq
    },
    putSnapshotPart: (upload, part, parts, upTo, data, now) =>
      serial(async () => {
        const s = await load()
        await writeAtomic(join(dir, `snap-${upload}-${part}`), data)
        for (let n = 0; n < parts; n++) if (!existsSync(join(dir, `snap-${upload}-${n}`))) return false
        s.snapshot = { upTo, parts, upload, at: now }
        await writeAtomic(join(dir, 'snapshot.json'), JSON.stringify(s.snapshot))
        // Remove parts of older uploads
        for (const f of await fsp.readdir(dir)) if (f.startsWith('snap-') && !f.startsWith(`snap-${upload}-`)) await fsp.rm(join(dir, f), { force: true })
        return true
      }),
    async getSnapshot() {
      return (await load()).snapshot
    },
    async getSnapshotPart(part) {
      const s = await load()
      if (!s.snapshot) return null
      try {
        return await fsp.readFile(join(dir, `snap-${s.snapshot.upload}-${part}`), 'utf8')
      } catch (e) {
        return null
      }
    },
    prune: (upTo, before) =>
      serial(async () => {
        const s = await load()
        const keep = s.batches.filter((b) => !(b.seq <= upTo && b.at < before))
        const removed = s.batches.length - keep.length
        if (!removed) return 0
        const text = keep.map((b) => {
          const r = { s: b.seq, i: b.id, a: b.at, d: b.data }
          r.h = lineSum(r)
          return JSON.stringify(r)
        })
        // Keep the numbering when every batch is pruned
        s.group = { ...s.group, lastSeq: s.seq }
        await writeAtomic(join(dir, 'group.json'), JSON.stringify(s.group))
        await writeAtomic(join(dir, 'batches.log'), text.length ? text.join('\n') + '\n' : '')
        s.batches = keep
        return removed
      }),
  }
}

// ------------------------------------------------------------------ minimal WebSocket (server → device pings)

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const frame = (opcode, payload = Buffer.alloc(0)) => {
  const len = payload.length
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
  return Buffer.concat([head, payload])
}

const liveSockets = new Map() // group -> Set<socket>

const acceptLive = (req, socket, group) => {
  const key = req.headers['sec-websocket-key']
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${LIVE_PROTOCOL}\r\n\r\n`,
  )
  const set = liveSockets.get(group) || new Set()
  set.add(socket)
  liveSockets.set(group, set)
  let buf = Buffer.alloc(0)
  const ping = setInterval(() => socket.writable && socket.write(frame(0x9)), 30000)
  const done = () => {
    clearInterval(ping)
    set.delete(socket)
    if (!set.size) liveSockets.delete(group)
  }
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk])
    while (buf.length >= 2) {
      const op = buf[0] & 15
      let len = buf[1] & 127
      let off = 2
      if (len === 126) {
        if (buf.length < 4) return
        len = buf.readUInt16BE(2)
        off = 4
      } else if (len === 127) return socket.destroy() // devices never send large frames
      const masked = buf[1] & 128
      const total = off + (masked ? 4 : 0) + len
      if (buf.length < total) return
      const mask = masked ? buf.subarray(off, off + 4) : null
      const data = Buffer.from(buf.subarray(off + (masked ? 4 : 0), total))
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]
      buf = buf.subarray(total)
      if (op === 0x8) {
        socket.end(frame(0x8))
        return
      }
      if (op === 0x9) socket.write(frame(0xa, data))
    }
  })
  socket.on('close', done)
  socket.on('error', done)
}

const notifyLive = (group, seq) => {
  const set = liveSockets.get(group)
  if (!set) return
  const msg = frame(0x1, Buffer.from(JSON.stringify({ seq })))
  for (const s of set) if (s.writable) s.write(msg)
}

const closeLive = (group) => {
  const set = liveSockets.get(group)
  if (!set) return
  for (const s of set) s.end(frame(0x8))
  liveSockets.delete(group)
}

// ------------------------------------------------------------------ static files (the web version, §14)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
}

const serveStatic = async (webDir, pathname, res) => {
  let rel = decodeURIComponent(pathname)
  if (rel.endsWith('/')) rel += 'index.html'
  const file = normalize(join(webDir, rel))
  if (!file.startsWith(webDir + sep) && file !== webDir) {
    res.writeHead(400).end()
    return
  }
  let target = file
  let stat = await fsp.stat(target).catch(() => null)
  if (!stat || !stat.isFile()) {
    // A route of the app (no file extension): the app itself
    if (extname(rel)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
      return
    }
    target = join(webDir, 'index.html')
    stat = await fsp.stat(target).catch(() => null)
    if (!stat) {
      res.writeHead(404).end()
      return
    }
  }
  const immutable = target.includes(`${sep}assets${sep}`)
  res.writeHead(200, {
    'content-type': TYPES[extname(target)] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  })
  res.end(await fsp.readFile(target))
}

// ------------------------------------------------------------------ the server

/** Start a relay. Returns { server, url, close } (used by the tests too) */
export const startRelay = async ({ data, port = 8787, host = '0.0.0.0', web = null, quiet = false, now } = {}) => {
  const dataDir = resolve(data || './relay-data')
  await fsp.mkdir(dataDir, { recursive: true })
  const webDir = web ? resolve(web) : null
  const stores = new Map()
  const storeFor = (group) => {
    if (!stores.has(group)) stores.set(group, fileStore(join(dataDir, group)))
    return stores.get(group)
  }
  const relayHost = {
    storeFor,
    now,
    onAppend: (group, seq) => notifyLive(group, seq),
    onDelete: (group) => {
      stores.delete(group)
      closeLive(group)
    },
  }
  const toRequest = async (req) => {
    const chunks = []
    let size = 0
    for await (const c of req) {
      size += c.length
      if (size > 5_000_000) throw Object.assign(new Error('too large'), { status: 413 })
      chunks.push(c)
    }
    const body = chunks.length ? Buffer.concat(chunks) : null
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
    return new Request(`http://${req.headers.host || 'relay'}${req.url}`, {
      method: req.method,
      headers,
      body: body && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
    })
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://relay')
      if (url.pathname.startsWith('/v1/') || url.pathname === '/join' || url.pathname === '/join/') {
        const response = await handle(await toRequest(req), relayHost)
        const headers = {}
        response.headers.forEach((v, k) => (headers[k] = v))
        res.writeHead(response.status, headers)
        res.end(Buffer.from(await response.arrayBuffer()))
        return
      }
      if (webDir && (req.method === 'GET' || req.method === 'HEAD')) return await serveStatic(webDir, url.pathname, res)
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Nomie sync relay. Nothing here.')
    } catch (e) {
      if (!res.headersSent) res.writeHead(e.status || 500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: e.status === 413 ? 'too-large' : 'server' }))
      if (e.status !== 413) console.error('relay:', e)
    }
  })
  server.on('upgrade', async (req, socket) => {
    try {
      const url = new URL(req.url, 'http://relay')
      const m = /^\/v1\/g\/([a-z0-9]{16,64})\/live$/.exec(url.pathname)
      const protos = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim())
      if (!m || !protos.includes(LIVE_PROTOCOL) || !req.headers['sec-websocket-key']) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
        return
      }
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const denied = await authorize(storeFor(m[1]), new Request(`http://relay${req.url}`, { headers }))
      if (denied) {
        socket.end(`HTTP/1.1 ${denied.status} Denied\r\n\r\n`)
        return
      }
      acceptLive(req, socket, m[1])
    } catch (e) {
      socket.destroy()
    }
  })
  await new Promise((ok, no) => {
    server.once('error', no)
    server.listen(port, host, ok)
  })
  const addr = server.address()
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${addr.port}`
  if (!quiet) {
    console.log(`Nomie sync relay on ${url}  (data: ${dataDir}${webDir ? `, web: ${webDir}` : ''})`)
    console.log('Put HTTPS in front of it (docs/sync/HOME_SERVER.md); Nomie needs an https:// address.')
  }
  return {
    server,
    url,
    close: () =>
      new Promise((ok) => {
        for (const g of [...liveSockets.keys()]) closeLive(g)
        server.close(() => ok())
        server.closeAllConnections?.()
      }),
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = process.argv.slice(2)
  const opt = (name, def) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? args[i + 1] : def
  }
  if (args.includes('--help')) {
    console.log('node server.mjs --data <dir> [--port 8787] [--host 0.0.0.0] [--web <dir with the web build>]')
    process.exit(0)
  }
  startRelay({
    data: opt('data', process.env.NOMIE_RELAY_DATA || './relay-data'),
    port: Number(opt('port', process.env.PORT || 8787)),
    host: opt('host', process.env.HOST || '0.0.0.0'),
    web: opt('web', process.env.NOMIE_RELAY_WEB || null),
  }).catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
