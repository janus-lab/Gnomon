// @vitest-environment node
/**
 * Relay hosts (docs/specs/SYNC.md §11): the conformance suite against the in-memory core and the
 * home server, plus what only the home server must prove (durability on disk, its web files).
 * Cloudflare: `npx wrangler dev` in relay/cloudflare, then `node relay/conformance/run.mjs http://127.0.0.1:8787`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, appendFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-ignore plain JS modules
import { handle, memoryStore, sha256hex } from './core/relay.mjs'
// @ts-ignore
import { runConformance } from './conformance/suite.mjs'
// @ts-ignore
import { startRelay } from './node/server.mjs'

const tok = 'T'.repeat(43)
const grp = 'abcdefghijklmnop'

describe('relay core with the in-memory store', () => {
  it('passes the conformance suite', async () => {
    const stores = new Map()
    const host = { storeFor: async (g: string) => (stores.has(g) ? stores.get(g) : (stores.set(g, memoryStore()), stores.get(g))) }
    const shim = async (url: string, init: any) => handle(new Request(url, init), host)
    const { failed, passed } = await runConformance('http://memory', { fetch: shim, live: false })
    expect(failed).toEqual([])
    expect(passed.length).toBeGreaterThanOrEqual(9)
  })

  it('stores only the hash of the token', async () => {
    const store = memoryStore()
    await handle(new Request(`http://m/v1/g/${grp}`, { method: 'POST', headers: { authorization: `Bearer ${tok}` } }), { storeFor: async () => store })
    const g = await store.getGroup()
    expect(g.tokenHash).toBe(await sha256hex(tok))
    expect(JSON.stringify(g)).not.toContain(tok)
  })
})

describe('home server (relay/node/server.mjs)', () => {
  let dir: string
  let relay: any
  const start = async () => (relay = await startRelay({ data: join(dir, 'data'), port: 0, host: '127.0.0.1', quiet: true, web: join(dir, 'web') }))
  const call = (method: string, path: string, body?: any) =>
    fetch(`${relay.url}${path}`, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nomie-relay-'))
    mkdirSync(join(dir, 'web', 'assets'), { recursive: true })
    writeFileSync(join(dir, 'web', 'index.html'), '<html>nomie</html>')
    writeFileSync(join(dir, 'web', 'assets', 'index-abc.js'), 'console.log(1)')
    writeFileSync(join(dir, 'secret.txt'), 'outside')
    await start()
  })
  afterAll(async () => {
    await relay?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('passes the conformance suite, with the live connection', async () => {
    const { failed, passed } = await runConformance(relay.url, { live: true })
    expect(failed).toEqual([])
    expect(passed.length).toBeGreaterThanOrEqual(11)
  }, 30000)

  it('keeps confirmed batches across a restart, and their ids (no duplicate after a retry)', async () => {
    expect((await call('POST', `/v1/g/${grp}`)).status).toBe(201)
    const a = await (await call('POST', `/v1/g/${grp}/batches`, { batches: [{ id: 'd:1', data: 'one' }, { id: 'd:2', data: 'two' }] })).json()
    expect(a.seqs).toEqual([1, 2])
    await relay.close()
    await start()
    const b = await (await call('POST', `/v1/g/${grp}/batches`, { batches: [{ id: 'd:2', data: 'two' }, { id: 'd:3', data: 'three' }] })).json()
    expect(b.seqs).toEqual([2, 3])
    const l = await (await call('GET', `/v1/g/${grp}/batches?after=0`)).json()
    expect(l.batches.map((x: any) => x.data)).toEqual(['one', 'two', 'three'])
  })

  it('a torn last line (crash mid-write, never confirmed) is cut off; the log stays usable', async () => {
    await relay.close()
    const log = join(dir, 'data', grp, 'batches.log')
    appendFileSync(log, '{"s":4,"i":"d:4","a":1,"d":"torn')
    await start()
    const l = await (await call('GET', `/v1/g/${grp}/batches?after=0`)).json()
    expect(l.batches.map((x: any) => x.seq)).toEqual([1, 2, 3])
    const c = await (await call('POST', `/v1/g/${grp}/batches`, { batches: [{ id: 'd:4', data: 'four' }] })).json()
    expect(c.seqs).toEqual([4])
    await relay.close()
    await start()
    const l2 = await (await call('GET', `/v1/g/${grp}/batches?after=0`)).json()
    expect(l2.batches.map((x: any) => x.data)).toEqual(['one', 'two', 'three', 'four'])
    expect(readFileSync(log, 'utf8').endsWith('\n')).toBe(true)
  })

  it('a damaged line in the middle is refused (500), never served as if fine', async () => {
    await relay.close()
    const log = join(dir, 'data', grp, 'batches.log')
    const lines = readFileSync(log, 'utf8').split('\n')
    lines[1] = lines[1].replace('"two"', '"tw0"')
    writeFileSync(log, lines.join('\n'))
    await start()
    expect((await call('GET', `/v1/g/${grp}/batches?after=0`)).status).toBe(500)
    lines[1] = lines[1].replace('"tw0"', '"two"')
    writeFileSync(log, lines.join('\n'))
    await relay.close()
    await start()
    expect((await call('GET', `/v1/g/${grp}/batches?after=0`)).status).toBe(200)
  })

  it('serves the web version: files, app routes, never outside its folder; the relay under /v1', async () => {
    const index = await fetch(`${relay.url}/`)
    expect(await index.text()).toBe('<html>nomie</html>')
    expect(index.headers.get('cache-control')).toBe('no-cache')
    const asset = await fetch(`${relay.url}/assets/index-abc.js`)
    expect(asset.headers.get('cache-control')).toContain('immutable')
    expect(asset.headers.get('content-type')).toContain('javascript')
    expect(await (await fetch(`${relay.url}/history`)).text()).toBe('<html>nomie</html>')
    expect((await fetch(`${relay.url}/missing.js`)).status).toBe(404)
    const sneaky = await fetch(`${relay.url}/..%2Fsecret.txt`)
    expect(await sneaky.text()).not.toContain('outside')
    expect((await (await fetch(`${relay.url}/v1/info`)).json()).protocol).toBe(1)
  })

  it('keeps nothing readable: the data folder holds the token hash, never the token', async () => {
    const files = readdirSync(join(dir, 'data', grp))
    for (const f of files) expect(readFileSync(join(dir, 'data', grp, f), 'utf8')).not.toContain(tok)
  })
})
