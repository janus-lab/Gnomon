// @vitest-environment node
/**
 * Round 16: encryption, pairing codes, the HTTP connector, and two devices syncing through a
 * real home-server relay over HTTP (docs/specs/SYNC.md §9, §10, §18).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  codeToSecret,
  deriveKeys,
  fromB64url,
  newSecret,
  openJSON,
  pairingLink,
  parsePairingLink,
  sealJSON,
  secretToCode,
  SyncCryptoError,
  toB64url,
} from './sync-crypto'
import { EncryptedRelay, HttpRelay, normaliseRelayUrl, openLive, RelayError } from './sync-http'
import { MemoryDevice } from './testing/memory-device'
// @ts-ignore plain JS
import { startRelay } from '../../../relay/node/server.mjs'

describe('pairing codes', () => {
  it('round-trips every secret, 26 characters in groups of five', () => {
    for (let i = 0; i < 200; i++) {
      const s = newSecret()
      const code = secretToCode(s)
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/)
      expect(code.replace(/-/g, '').length).toBe(26)
      expect(Array.from(codeToSecret(code)!)).toEqual(Array.from(s))
    }
  })

  it('forgives case, spaces, O/0 and I/L/1; refuses wrong lengths, unused letters and most last-letter typos', () => {
    const s = new Uint8Array(16).fill(0)
    s[0] = 0x8b
    s[15] = 0x01
    const code = secretToCode(s)
    expect(Array.from(codeToSecret(code.toLowerCase().replace(/-/g, ' '))!)).toEqual(Array.from(s))
    expect(Array.from(codeToSecret(code.replace(/0/g, 'O').replace(/1/g, 'l'))!)).toEqual(Array.from(s))
    expect(codeToSecret(code.slice(0, -2))).toBeNull()
    expect(codeToSecret(code.replace(/-/g, '') + 'A')).toBeNull()
    expect(codeToSecret(code.slice(0, -1) + 'U')).toBeNull()
    // The last character holds 3 bits + 2 zero bits: 3 of every 4 typos there are caught
    const bad = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'.split('').filter((ch) => codeToSecret(code.slice(0, -1) + ch) === null).length
    expect(bad).toBe(24)
  })

  it('pairing links carry the relay and the code; nomie6sync:// links too; http only for localhost', () => {
    const code = secretToCode(newSecret())
    const link = pairingLink('https://nomie-sync.me.workers.dev/', code)
    expect(link).toBe(`https://nomie-sync.me.workers.dev/join#${code.replace(/-/g, '')}`)
    expect(parsePairingLink(link)).toEqual({ relayUrl: 'https://nomie-sync.me.workers.dev', code: code.replace(/-/g, '') })
    const app = `nomie6sync://join?relay=${encodeURIComponent('https://pi.tail1234.ts.net')}&code=${code.replace(/-/g, '')}`
    expect(parsePairingLink(app)).toEqual({ relayUrl: 'https://pi.tail1234.ts.net', code: code.replace(/-/g, '') })
    expect(parsePairingLink(`nomie6sync://join?relay=${encodeURIComponent('http://evil.example')}&code=${code}`)).toBeNull()
    expect(parsePairingLink('https://x.example/join#notacode')).toBeNull()
    expect(parsePairingLink('https://x.example/other#' + code)).toBeNull()
  })

  it('relay addresses: https, or http for this computer only', () => {
    expect(normaliseRelayUrl('nomie-sync.me.workers.dev/')).toBe('https://nomie-sync.me.workers.dev')
    expect(normaliseRelayUrl(' https://pi.ts.net/relay/ ')).toBe('https://pi.ts.net/relay')
    expect(normaliseRelayUrl('http://192.168.1.5:8787')).toBeNull()
    expect(normaliseRelayUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787')
    expect(normaliseRelayUrl('https://x.example/?a=1')).toBeNull()
    expect(normaliseRelayUrl('')).toBeNull()
  })
})

describe('encryption', () => {
  it('the same secret gives the same group, token and key; another secret gives others', async () => {
    const s = newSecret()
    const a = await deriveKeys(s)
    const b = await deriveKeys(new Uint8Array(s))
    expect(a.groupId).toMatch(/^[a-z2-7]{26}$/)
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect([a.groupId, a.token]).toEqual([b.groupId, b.token])
    const sealed = await sealJSON(a, 'batch|d:1', { hello: 'wörld' })
    expect(await openJSON(b, 'batch|d:1', sealed)).toEqual({ hello: 'wörld' })
    const other = await deriveKeys(newSecret())
    expect(other.groupId).not.toBe(a.groupId)
    await expect(openJSON(other, 'batch|d:1', sealed)).rejects.toBeInstanceOf(SyncCryptoError)
    // The secret itself is never one of the derived values
    expect(a.token).not.toBe(toB64url(s))
  })

  it('refuses a changed batch, and a batch moved to another id or group', async () => {
    const k = await deriveKeys(newSecret())
    const sealed = await sealJSON(k, 'batch|d:1', { n: 1, note: 'x'.repeat(1000) })
    expect(sealed.startsWith('n1z.')).toBe(true) // compressed before encryption
    const [tag, iv, ct] = sealed.split('.')
    const bytes = fromB64url(ct)
    bytes[5] ^= 1
    await expect(openJSON(k, 'batch|d:1', `${tag}.${iv}.${toB64url(bytes)}`)).rejects.toBeInstanceOf(SyncCryptoError)
    await expect(openJSON(k, 'batch|d:2', sealed)).rejects.toBeInstanceOf(SyncCryptoError)
    await expect(openJSON(k, 'batch|d:1', 'n1.garbage')).rejects.toBeInstanceOf(SyncCryptoError)
    expect(await openJSON(k, 'batch|d:1', sealed)).toEqual({ n: 1, note: 'x'.repeat(1000) })
  })

  it('nothing readable reaches the relay: no note text, tracker name or device name', async () => {
    const k = await deriveKeys(newSecret())
    const sealed = await sealJSON(k, 'batch|d:1', { v: 1, dev: 'phone', name: 'Janus phone', changes: [{ p: 'trackers.json', k: 'coffee', c: 'x', v: { label: 'Coffee secret' } }] })
    for (const word of ['Janus', 'Coffee', 'coffee', 'trackers', 'phone']) expect(sealed).not.toContain(word)
  })
})

describe('two devices through a real home-server relay over HTTP', () => {
  let dir: string
  let relay: any
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nomie-sync-net-'))
    relay = await startRelay({ data: dir, port: 0, host: '127.0.0.1', quiet: true })
  })
  afterAll(async () => {
    await relay?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const connect = async (secret: Uint8Array) => {
    const keys = await deriveKeys(secret)
    const http = new HttpRelay(relay.url, keys.groupId, keys.token)
    return { keys, http, enc: new EncryptedRelay(http, keys) }
  }

  it('an entry on the phone reaches the tablet; the relay only ever stored ciphertext', async () => {
    const secret = newSecret()
    const p = await connect(secret)
    await p.http.createGroup()
    const phone = await MemoryDevice.start('phone', p.enc as any, { deviceName: 'Janus OPPO' })
    phone.addLog('2026-11-3', { _id: 'a1', note: '#water(250) the secret note', end: 1764500000000 })
    await phone.sync.create()
    await phone.syncNow()

    const t = await connect(new Uint8Array(secret))
    const tablet = await MemoryDevice.start('tablet', t.enc as any, { deviceName: 'Galaxy Tab' })
    expect(await tablet.sync.join()).toBe('joined')
    expect(tablet.book('2026-11-3').map((l: any) => l.note)).toEqual(['#water(250) the secret note'])

    tablet.addLog('2026-11-3', { _id: 'b1', note: 'from the tablet', end: 1764500001000 })
    await tablet.syncNow()
    await phone.syncNow()
    expect(phone.book('2026-11-3').map((l: any) => l._id).sort()).toEqual(['a1', 'b1'])

    for (const f of readdirSync(join(dir, p.keys.groupId))) {
      const text = readFileSync(join(dir, p.keys.groupId, f), 'utf8')
      // Batch ids hold the random device id and a number, nothing else
      for (const word of ['secret note', 'water', 'Janus', 'OPPO', 'Galaxy', '"b1"', '"a1"']) expect(text).not.toContain(word)
    }
    // The names travel inside the encryption: the devices list works
    expect(phone.sync.state.devices?.[tablet.sync.state.deviceId]?.name).toBe('Galaxy Tab')
    expect(tablet.sync.state.devices?.[phone.sync.state.deviceId]?.name).toBe('Janus OPPO')
  })

  it('a wrong code is refused by the relay; an unknown group is reported as such', async () => {
    const secret = newSecret()
    const p = await connect(secret)
    await p.http.createGroup()
    const stranger = new HttpRelay(relay.url, p.keys.groupId, 'A'.repeat(43))
    await expect(stranger.groupStatus()).rejects.toMatchObject({ kind: 'auth' })
    const nobody = await connect(newSecret())
    await expect(nobody.http.groupStatus()).rejects.toMatchObject({ kind: 'no-group' })
  })

  it('a batch changed on the relay stops sync with a clear error, instead of being applied or skipped', async () => {
    const secret = newSecret()
    const p = await connect(secret)
    await p.http.createGroup()
    const phone = await MemoryDevice.start('phone', p.enc as any)
    phone.addLog('2026-11-3', { _id: 'a1', note: 'x', end: 1 })
    await phone.sync.create()
    await phone.syncNow()
    // Someone with access to the server edits the stored batch
    const log = join(dir, p.keys.groupId, 'batches.log')
    const { writeFileSync } = await import('node:fs')
    await relay.close()
    const line = JSON.parse(readFileSync(log, 'utf8').split('\n')[0])
    const swapped = line.d.slice(0, -4) + (line.d.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA')
    const { createHash } = await import('node:crypto')
    const rec: any = { s: line.s, i: line.i, a: line.a, d: swapped }
    rec.h = createHash('sha256').update(`${rec.s}|${rec.i}|${rec.a}|${rec.d}`).digest('hex').slice(0, 16)
    writeFileSync(log, JSON.stringify(rec) + '\n')
    relay = await startRelay({ data: dir, port: Number(new URL(relay.url).port), host: '127.0.0.1', quiet: true })
    const t = await connect(new Uint8Array(secret))
    const tablet = await MemoryDevice.start('tablet', t.enc as any)
    await expect(tablet.sync.join()).rejects.toMatchObject({ kind: 'unreadable' })
    expect(tablet.book('2026-11-3')).toEqual([])
    expect(tablet.sync.state.lastSeq).toBe(0)
  })

  it('the relay unreachable: changes wait in the outbox and go when it is back', async () => {
    const secret = newSecret()
    const p = await connect(secret)
    await p.http.createGroup()
    const phone = await MemoryDevice.start('phone', p.enc as any)
    await phone.sync.create()
    const port = Number(new URL(relay.url).port)
    await relay.close()
    phone.addLog('2026-11-3', { _id: 'w1', note: 'offline entry', end: 1 })
    await phone.sync.idle()
    await expect(phone.sync.push()).rejects.toBeInstanceOf(RelayError)
    expect(await phone.sync.outboxSize()).toBeGreaterThan(0)
    relay = await startRelay({ data: dir, port, host: '127.0.0.1', quiet: true })
    await phone.syncNow()
    expect(await phone.sync.outboxSize()).toBe(0)
    const t = await connect(new Uint8Array(secret))
    const tablet = await MemoryDevice.start('tablet', t.enc as any)
    await tablet.sync.join()
    expect(tablet.book('2026-11-3').map((l: any) => l._id)).toEqual(['w1'])
  })

  it('the live connection tells the tablet when the phone sent something', async () => {
    const secret = newSecret()
    const p = await connect(secret)
    await p.http.createGroup()
    const t = await connect(new Uint8Array(secret))
    const heard: Array<number> = []
    const live = openLive(t.http, t.keys.token, { batch: (s) => heard.push(s), closed: () => {} })
    expect(live).not.toBeNull()
    await new Promise((r) => setTimeout(r, 300))
    const phone = await MemoryDevice.start('phone', p.enc as any)
    phone.addLog('2026-11-3', { _id: 'l1', note: 'live', end: 1 })
    await phone.sync.create()
    await phone.syncNow()
    await new Promise((r) => setTimeout(r, 300))
    live!.close()
    expect(heard.length).toBeGreaterThan(0)
  })
})
