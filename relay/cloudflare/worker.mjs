/**
 * Nomie sync relay, Cloudflare host (docs/specs/SYNC.md §11, setup: docs/sync/CLOUDFLARE.md).
 *
 * A Worker sends /v1/g/<group>/... to that group's Durable Object (SQLite storage, one per
 * group); everything else is the web version of Nomie (static assets in ./web, free).
 * The protocol itself is relay/core/relay.mjs, shared with the home server.
 *
 * Live pings use WebSocket hibernation: an open connection costs nothing while idle, and the
 * device's keep-alive "ping" is answered without waking the object.
 */
import { DurableObject } from 'cloudflare:workers'
import { handle, LIVE_PROTOCOL } from '../core/relay.mjs'

const GROUP_RE = /^\/v1\/g\/([a-z0-9]{16,64})(?:\/|$)/

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/join' || url.pathname === '/join/') return handle(request, { storeFor: async () => null })
    if (url.pathname.startsWith('/v1/')) {
      const m = GROUP_RE.exec(url.pathname)
      if (m) return env.RELAY_GROUP.get(env.RELAY_GROUP.idFromName(m[1])).fetch(request)
      // /v1/info, malformed addresses, CORS preflights
      return handle(request, { storeFor: async () => null })
    }
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return new Response('Nomie sync relay', { status: 404 })
  },
}

export class RelayGroup extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.ready = false
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  ensure() {
    if (this.ready) return
    const sql = this.ctx.storage.sql
    sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
    sql.exec('CREATE TABLE IF NOT EXISTS batches (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, data TEXT NOT NULL)')
    sql.exec('CREATE TABLE IF NOT EXISTS snap_parts (upload TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (upload, part))')
    this.ready = true
  }

  meta(k) {
    this.ensure()
    const row = this.ctx.storage.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]
    return row ? JSON.parse(row.v) : null
  }

  setMeta(k, v) {
    this.ctx.storage.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v))
  }

  store() {
    const sql = () => {
      this.ensure()
      return this.ctx.storage.sql
    }
    return {
      getGroup: async () => this.meta('group'),
      createGroup: async (tokenHash, now) => {
        this.ensure()
        this.setMeta('group', { tokenHash, created: now })
        if (this.meta('seq') === null) this.setMeta('seq', 0)
      },
      deleteGroup: async () => {
        for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'group deleted')
        await this.ctx.storage.deleteAll()
        this.ready = false
      },
      append: async (list, now) => {
        const db = sql()
        return this.ctx.storage.transactionSync(() => {
          let seq = this.meta('seq') || 0
          const out = []
          for (const b of list) {
            const old = db.exec('SELECT seq FROM batches WHERE id = ?', b.id).toArray()[0]
            if (old) {
              out.push(old.seq)
              continue
            }
            const known = this.meta(`id:${b.id}`)
            if (known) {
              out.push(known)
              continue
            }
            seq++
            db.exec('INSERT INTO batches (seq, id, at, data) VALUES (?, ?, ?, ?)', seq, b.id, now, b.data)
            out.push(seq)
          }
          this.setMeta('seq', seq)
          return out
        })
      },
      list: async (after, limit) => {
        const db = sql()
        const rows = db.exec('SELECT seq, id, data FROM batches WHERE seq > ? ORDER BY seq LIMIT ?', after, limit + 1).toArray()
        const first = db.exec('SELECT MIN(seq) AS s FROM batches').toArray()[0]
        const seq = this.meta('seq') || 0
        return {
          batches: rows.slice(0, limit).map((r) => ({ seq: r.seq, id: r.id, data: r.data })),
          more: rows.length > limit,
          first: first && first.s !== null ? first.s : seq + 1,
        }
      },
      lastSeq: async () => this.meta('seq') || 0,
      putSnapshotPart: async (upload, part, parts, upTo, data, now) => {
        const db = sql()
        return this.ctx.storage.transactionSync(() => {
          db.exec('INSERT OR REPLACE INTO snap_parts (upload, part, data) VALUES (?, ?, ?)', upload, part, data)
          const have = db.exec('SELECT COUNT(*) AS n FROM snap_parts WHERE upload = ? AND part < ?', upload, parts).toArray()[0].n
          if (have < parts) return false
          this.setMeta('snapshot', { upTo, parts, upload, at: now })
          db.exec('DELETE FROM snap_parts WHERE upload != ?', upload)
          return true
        })
      },
      getSnapshot: async () => this.meta('snapshot'),
      getSnapshotPart: async (part) => {
        const snap = this.meta('snapshot')
        if (!snap) return null
        const row = sql().exec('SELECT data FROM snap_parts WHERE upload = ? AND part = ?', snap.upload, part).toArray()[0]
        return row ? row.data : null
      },
      prune: async (upTo, before) => {
        const db = sql()
        return this.ctx.storage.transactionSync(() => {
          // Remember pruned ids, so a very late retry of one is still not stored twice
          const gone = db.exec('SELECT seq, id FROM batches WHERE seq <= ? AND at < ?', upTo, before).toArray()
          for (const r of gone) this.setMeta(`id:${r.id}`, r.seq)
          db.exec('DELETE FROM batches WHERE seq <= ? AND at < ?', upTo, before)
          return gone.length
        })
      },
    }
  }

  async fetch(request) {
    const store = this.store()
    return handle(request, {
      storeFor: async () => store,
      onAppend: (group, seq) => {
        const msg = JSON.stringify({ seq })
        for (const ws of this.ctx.getWebSockets()) {
          try {
            ws.send(msg)
          } catch (e) {}
        }
      },
      upgradeLive: async () => {
        const pair = new WebSocketPair()
        this.ctx.acceptWebSocket(pair[1])
        return new Response(null, { status: 101, webSocket: pair[0], headers: { 'sec-websocket-protocol': LIVE_PROTOCOL } })
      },
    })
  }

  async webSocketMessage() {}

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, 'closed')
    } catch (e) {}
  }
}
