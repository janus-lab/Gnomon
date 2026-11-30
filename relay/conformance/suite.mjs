/**
 * Relay conformance suite (docs/specs/SYNC.md §11, §18). A host is supported only when it
 * passes all of this. Run against any running relay:
 *
 *   node relay/conformance/run.mjs https://your-relay.example
 *
 * Every check uses a fresh random group, and deletes it at the end.
 */
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const rand = (n) => crypto.getRandomValues(new Uint8Array(n))
const groupId = () => Array.from(rand(16), (b) => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('')
const token = () => b64url(rand(32))

const check = (cond, msg) => {
  if (!cond) throw new Error(msg)
}
const eq = (a, b, msg) => check(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`)

/**
 * @param base  relay address, e.g. http://127.0.0.1:8787
 * @param opts  { fetch, WebSocket, live: true|false (test the live connection), log }
 * @returns { passed: string[], failed: {name, error}[] }
 */
export const runConformance = async (base, opts = {}) => {
  const f = opts.fetch || globalThis.fetch
  const WS = opts.WebSocket || globalThis.WebSocket
  const log = opts.log || (() => {})
  base = base.replace(/\/+$/, '')
  const req = async (method, path, { tok, body, raw, headers = {} } = {}) => {
    const h = { ...headers }
    if (tok) h.authorization = `Bearer ${tok}`
    if (body !== undefined) h['content-type'] = 'application/json'
    const res = await f(`${base}${path}`, { method, headers: h, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch (e) {}
    return { status: res.status, json, headers: res.headers }
  }
  const made = []
  const newGroup = async () => {
    const g = groupId()
    const t = token()
    const r = await req('POST', `/v1/g/${g}`, { tok: t })
    eq(r.status, 201, 'create group')
    made.push([g, t])
    return { g, t }
  }
  const append = (g, t, batches) => req('POST', `/v1/g/${g}/batches`, { tok: t, body: { batches } })

  const tests = []
  const test = (name, fn) => tests.push({ name, fn })

  let infoBody = null
  test('info: protocol 1, limits', async () => {
    const r = await req('GET', '/v1/info')
    eq(r.status, 200, 'status')
    eq(r.json.protocol, 1, 'protocol')
    check(Number.isInteger(r.json.maxBatchBytes) && r.json.maxBatchBytes >= 100000, 'maxBatchBytes')
    check(Number.isInteger(r.json.maxPage) && Number.isInteger(r.json.maxAppend), 'maxPage/maxAppend')
    check(typeof r.json.live === 'boolean', 'live flag')
    infoBody = r.json
  })

  test('CORS: open, preflight answered, on errors too', async () => {
    const pre = await f(`${base}/v1/g/${groupId()}/batches`, {
      method: 'OPTIONS',
      headers: { origin: 'https://localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' },
    })
    check(pre.status === 204 || pre.status === 200, `preflight status ${pre.status}`)
    eq(pre.headers.get('access-control-allow-origin'), '*', 'allow-origin')
    check(/authorization/i.test(pre.headers.get('access-control-allow-headers') || ''), 'allows authorization header')
    const r = await req('GET', `/v1/g/${groupId()}/batches`, { tok: token() })
    eq(r.headers.get('access-control-allow-origin'), '*', 'allow-origin on a 404')
  })

  test('groups: token needed; created once; another token refused', async () => {
    const g = groupId()
    const t = token()
    eq((await req('POST', `/v1/g/${g}`)).status, 401, 'create without token')
    eq((await req('GET', `/v1/g/${g}/batches`, { tok: t })).status, 404, 'unknown group')
    eq((await req('POST', `/v1/g/${g}`, { tok: t })).status, 201, 'create')
    made.push([g, t])
    const again = await req('POST', `/v1/g/${g}`, { tok: t })
    eq(again.status, 200, 'create again, same token')
    eq(again.json.created, false, 'not created twice')
    eq((await req('POST', `/v1/g/${g}`, { tok: token() })).status, 409, 'create with another token')
    eq((await req('GET', `/v1/g/${g}/batches`, { tok: token() })).status, 401, 'wrong token')
    eq((await req('GET', `/v1/g/${g}/batches`)).status, 401, 'no token')
    eq((await req('GET', `/v1/g/NOT-A-GROUP/batches`, { tok: t })).status, 400, 'malformed group')
  })

  test('append: numbered in order; idempotent by id (a retry after a lost reply)', async () => {
    const { g, t } = await newGroup()
    const a = await append(g, t, [
      { id: 'dev1:0000000001', data: 'AAA' },
      { id: 'dev1:0000000002', data: 'BBB é✓' },
      { id: 'dev2:0000000001', data: 'CCC' },
    ])
    eq(a.status, 200, 'append')
    eq(a.json.seqs, [1, 2, 3], 'seqs')
    const b = await append(g, t, [
      { id: 'dev1:0000000002', data: 'BBB é✓' },
      { id: 'dev1:0000000003', data: 'DDD' },
    ])
    eq(b.json.seqs, [2, 4], 'retry keeps its number, new one appended')
    const l = await req('GET', `/v1/g/${g}/batches?after=0`, { tok: t })
    eq(l.status, 200, 'list')
    eq(
      l.json.batches.map((x) => [x.seq, x.id, x.data]),
      [
        [1, 'dev1:0000000001', 'AAA'],
        [2, 'dev1:0000000002', 'BBB é✓'],
        [3, 'dev2:0000000001', 'CCC'],
        [4, 'dev1:0000000003', 'DDD'],
      ],
      'batches',
    )
    eq(l.json.more, false, 'more')
    eq(l.json.first, 1, 'first kept batch')
  })

  test('concurrent appends: no number twice, none lost; the same id at once stored once', async () => {
    const { g, t } = await newGroup()
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => append(g, t, [{ id: `c:${i}`, data: `x${i}` }])))
    const seqs = results.map((r) => r.json.seqs[0]).sort((x, y) => x - y)
    eq(seqs, Array.from({ length: 12 }, (_, i) => i + 1), 'distinct numbers 1..12')
    const same = await Promise.all(Array.from({ length: 5 }, () => append(g, t, [{ id: 'same:1', data: 'S' }])))
    const s = new Set(same.map((r) => r.json.seqs[0]))
    eq(s.size, 1, 'one number for the same id')
    const l = await req('GET', `/v1/g/${g}/batches?after=0&limit=100`, { tok: t })
    eq(l.json.batches.length, 13, 'stored once')
  })

  test('paging', async () => {
    const { g, t } = await newGroup()
    await append(g, t, Array.from({ length: 11 }, (_, i) => ({ id: `p:${i}`, data: `d${i}` })))
    const p1 = await req('GET', `/v1/g/${g}/batches?after=0&limit=5`, { tok: t })
    eq([p1.json.batches.map((b) => b.seq), p1.json.more], [[1, 2, 3, 4, 5], true], 'page 1')
    const p2 = await req('GET', `/v1/g/${g}/batches?after=5&limit=5`, { tok: t })
    eq([p2.json.batches.map((b) => b.seq), p2.json.more], [[6, 7, 8, 9, 10], true], 'page 2')
    const p3 = await req('GET', `/v1/g/${g}/batches?after=10&limit=5`, { tok: t })
    eq([p3.json.batches.map((b) => b.seq), p3.json.more], [[11], false], 'page 3')
    const p4 = await req('GET', `/v1/g/${g}/batches?after=11`, { tok: t })
    eq([p4.json.batches, p4.json.more], [[], false], 'nothing newer')
    const big = await req('GET', `/v1/g/${g}/batches?after=0&limit=100000`, { tok: t })
    check(big.json.batches.length === 11, 'limit capped, not refused')
    eq((await req('GET', `/v1/g/${g}/batches?after=-1`, { tok: t })).status, 400, 'negative after')
    eq((await req('GET', `/v1/g/${g}/batches?after=abc`, { tok: t })).status, 400, 'non-number after')
  })

  test('validation: ids, data, sizes, JSON', async () => {
    const { g, t } = await newGroup()
    eq((await append(g, t, [{ id: 'bad id', data: 'x' }])).status, 400, 'bad id')
    eq((await append(g, t, [{ id: 'ok:1', data: '' }])).status, 400, 'empty data')
    eq((await append(g, t, [{ id: 'ok:1', data: 5 }])).status, 400, 'data not text')
    eq((await append(g, t, [])).status, 400, 'no batches')
    eq((await append(g, t, [{ id: 'd:1', data: 'x' }, { id: 'd:1', data: 'x' }])).status, 400, 'same id twice in one request')
    const max = (infoBody && infoBody.maxBatchBytes) || 1000000
    eq((await append(g, t, [{ id: 'big:1', data: 'x'.repeat(max + 1) }])).status, 413, 'batch too large')
    eq((await req('POST', `/v1/g/${g}/batches`, { tok: t, raw: '{not json' })).status, 400, 'bad JSON')
    const l = await req('GET', `/v1/g/${g}/batches?after=0`, { tok: t })
    eq(l.json.batches.length, 0, 'nothing stored by refused requests')
    const okBig = await append(g, t, [{ id: 'big:2', data: 'y'.repeat(max) }])
    eq(okBig.status, 200, 'a batch of exactly the limit')
  })

  test('snapshot: stored in parts, visible only when complete, replaced by a newer one', async () => {
    const { g, t } = await newGroup()
    await append(g, t, Array.from({ length: 4 }, (_, i) => ({ id: `s:${i}`, data: `d${i}` })))
    eq((await req('GET', `/v1/g/${g}/snapshot`, { tok: t })).status, 404, 'none yet')
    const put = (q, raw) => req('PUT', `/v1/g/${g}/snapshot?${q}`, { tok: t, raw, headers: { 'content-type': 'text/plain' } })
    eq((await put('upTo=9&part=0&parts=1&upload=u0', 'Z')).status, 400, 'upTo beyond the last batch')
    eq((await put('upTo=3&part=0&parts=2&upload=u1', 'PART-ZERO')).json.complete, false, 'part 0')
    eq((await req('GET', `/v1/g/${g}/snapshot`, { tok: t })).status, 404, 'incomplete is not visible')
    eq((await put('upTo=3&part=1&parts=2&upload=u1', 'PART-ONE')).json.complete, true, 'part 1 completes')
    const meta = await req('GET', `/v1/g/${g}/snapshot`, { tok: t })
    eq([meta.json.upTo, meta.json.parts, meta.json.upload], [3, 2, 'u1'], 'snapshot info')
    eq((await req('GET', `/v1/g/${g}/snapshot?part=0`, { tok: t })).json.data, 'PART-ZERO', 'part 0 data')
    eq((await req('GET', `/v1/g/${g}/snapshot?part=1`, { tok: t })).json.data, 'PART-ONE', 'part 1 data')
    eq((await put('upTo=4&part=0&parts=1&upload=u2', 'NEWER')).json.complete, true, 'newer snapshot')
    const meta2 = await req('GET', `/v1/g/${g}/snapshot`, { tok: t })
    eq([meta2.json.upTo, meta2.json.parts], [4, 1], 'replaced')
    eq((await req('GET', `/v1/g/${g}/snapshot?part=0`, { tok: t })).json.data, 'NEWER', 'new data')
    // Batches stay for devices that were away (at least 30 days)
    const l = await req('GET', `/v1/g/${g}/batches?after=0`, { tok: t })
    eq(l.json.batches.length, 4, 'recent batches kept after a snapshot')
    const st = await req('GET', `/v1/g/${g}`, { tok: t })
    eq([st.json.lastSeq, st.json.snapshot && st.json.snapshot.upTo], [4, 4], 'group status')
  })

  if (opts.live !== false && WS) {
    test('live: a connection with the token hears about new batches', async () => {
      const { g, t } = await newGroup()
      const wsBase = base.replace(/^http/, 'ws')
      const heard = await new Promise((resolve, reject) => {
        const ws = new WS(`${wsBase}/v1/g/${g}/live`, ['nomie-sync-v1', `t.${t}`])
        const timer = setTimeout(() => {
          try {
            ws.close()
          } catch (e) {}
          reject(new Error('no live ping within 5 s'))
        }, 5000)
        ws.onopen = async () => {
          const r = await append(g, t, [{ id: 'live:1', data: 'L' }])
          if (r.status !== 200) reject(new Error(`append ${r.status}`))
        }
        ws.onmessage = (ev) => {
          clearTimeout(timer)
          ws.close()
          resolve(JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)))
        }
        ws.onerror = () => {
          clearTimeout(timer)
          reject(new Error('live connection failed'))
        }
      })
      eq(heard.seq, 1, 'ping carries the new last number')
    })

    test('live: refused without the right token', async () => {
      const { g } = await newGroup()
      const wsBase = base.replace(/^http/, 'ws')
      const opened = await new Promise((resolve) => {
        const ws = new WS(`${wsBase}/v1/g/${g}/live`, ['nomie-sync-v1', `t.${token()}`])
        const timer = setTimeout(() => resolve(false), 3000)
        ws.onopen = () => {
          clearTimeout(timer)
          ws.close()
          resolve(true)
        }
        ws.onerror = () => {
          clearTimeout(timer)
          resolve(false)
        }
        ws.onclose = () => {
          clearTimeout(timer)
          resolve(false)
        }
      })
      eq(opened, false, 'not opened')
    })
  }

  test('delete: the group and its batches are gone; the id can start again', async () => {
    const { g, t } = await newGroup()
    await append(g, t, [{ id: 'x:1', data: 'X' }])
    eq((await req('DELETE', `/v1/g/${g}`, { tok: token() })).status, 401, 'delete with another token')
    eq((await req('DELETE', `/v1/g/${g}`, { tok: t })).status, 200, 'delete')
    eq((await req('GET', `/v1/g/${g}/batches?after=0`, { tok: t })).status, 404, 'gone')
    eq((await req('POST', `/v1/g/${g}`, { tok: t })).status, 201, 'created again')
    const a = await append(g, t, [{ id: 'x:1', data: 'X2' }])
    eq(a.json.seqs, [1], 'numbering starts again')
  })

  const passed = []
  const failed = []
  for (const t of tests) {
    try {
      await t.fn()
      passed.push(t.name)
      log(`ok   ${t.name}`)
    } catch (e) {
      failed.push({ name: t.name, error: String((e && e.message) || e) })
      log(`FAIL ${t.name}: ${e && e.message}`)
    }
  }
  for (const [g, t] of made) {
    try {
      await req('DELETE', `/v1/g/${g}`, { tok: t })
    } catch (e) {}
  }
  return { passed, failed }
}
