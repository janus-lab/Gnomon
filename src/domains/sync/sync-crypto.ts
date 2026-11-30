/**
 * Sync encryption and pairing codes (docs/specs/SYNC.md §9). Only the browser's WebCrypto:
 * HKDF-SHA256 and AES-256-GCM. Nothing homemade.
 *
 * One 128-bit secret per group. From it:
 *   - the group id (public, part of the relay address)
 *   - the access token (the relay keeps only its SHA-256)
 *   - the encryption key (never leaves WebCrypto: not extractable)
 *
 * An encrypted batch is `n1.<iv>.<ciphertext>` (`n1z.` when the JSON was deflated first), base64url.
 * The batch id is bound into the encryption (additional data), so a relay can't swap batches
 * between ids or groups without the device noticing.
 */

const SALT = 'nomie-sync-v1'
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LOWER32 = 'abcdefghijklmnopqrstuvwxyz234567'

export class SyncCryptoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SyncCryptoError'
  }
}

const subtle = () => {
  const s = globalThis.crypto?.subtle
  if (!s) throw new SyncCryptoError('This browser has no WebCrypto (an https:// page is needed)')
  return s
}

const utf8 = (s: string) => new TextEncoder().encode(s)

export const toB64url = (bytes: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const fromB64url = (text: string): Uint8Array => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new SyncCryptoError('Not base64url')
  const b = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4))
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

/** Bits to base-32 text (most significant first), padded with zero bits */
const toBase32 = (bytes: Uint8Array, alphabet: string): string => {
  let out = ''
  let acc = 0
  let bits = 0
  for (const b of bytes) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) {
      out += alphabet[(acc >> (bits - 5)) & 31]
      bits -= 5
    }
    acc &= (1 << bits) - 1
  }
  if (bits) out += alphabet[(acc << (5 - bits)) & 31]
  return out
}

export const newSecret = (): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(16))

/** The pairing code: 26 characters (Crockford base 32), grouped in fives: ABCDE-FGHJK-MNPQR-STVWX-YZ0123 */
export const secretToCode = (secret: Uint8Array): string => {
  if (secret.length !== 16) throw new SyncCryptoError('A secret is 16 bytes')
  const s = toBase32(secret, CROCKFORD)
  return [s.slice(0, 5), s.slice(5, 10), s.slice(10, 15), s.slice(15, 20), s.slice(20)].join('-')
}

/**
 * Read a typed pairing code. Forgiving the way Crockford base 32 is: any case, spaces or dashes,
 * O read as 0, I and L as 1. Returns null when it can't be a code (wrong length, a letter that
 * isn't used, or the two spare bits not zero: catches most typos in the last character).
 */
export const codeToSecret = (code: string): Uint8Array | null => {
  const s = String(code || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (s.length !== 26) return null
  let acc = 0n
  for (const ch of s) {
    const v = CROCKFORD.indexOf(ch)
    if (v < 0) return null
    acc = (acc << 5n) | BigInt(v)
  }
  if (acc & 3n) return null
  acc >>= 2n
  const out = new Uint8Array(16)
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(acc & 255n)
    acc >>= 8n
  }
  return out
}

export type SyncKeys = { groupId: string; token: string; key: CryptoKey }

/** Derive the group id, the token and the key from the secret */
export const deriveKeys = async (secret: Uint8Array): Promise<SyncKeys> => {
  if (!(secret instanceof Uint8Array) || secret.length !== 16) throw new SyncCryptoError('A secret is 16 bytes')
  const base = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey'])
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8(SALT), info: utf8(info) })
  const groupBits = new Uint8Array(await subtle().deriveBits(params('group'), base, 128))
  const tokenBits = new Uint8Array(await subtle().deriveBits(params('token'), base, 256))
  const key = await subtle().deriveKey(params('key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  return { groupId: toBase32(groupBits, LOWER32), token: toB64url(tokenBits), key }
}

const canDeflate = () => typeof (globalThis as any).CompressionStream === 'function' && typeof (globalThis as any).DecompressionStream === 'function'

const pipe = async (bytes: Uint8Array, stream: any): Promise<Uint8Array> => {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream))
  return new Uint8Array(await out.arrayBuffer())
}

const aad = (groupId: string, what: string) => utf8(`${SALT}|${groupId}|${what}`)

/** Encrypt a value (JSON) for the relay. `what` names it (a batch id, a snapshot part) */
export const sealJSON = async (keys: SyncKeys, what: string, value: any): Promise<string> => {
  let plain = utf8(JSON.stringify(value))
  let tag = 'n1'
  if (canDeflate() && plain.length > 256) {
    plain = await pipe(plain, new (globalThis as any).CompressionStream('deflate-raw'))
    tag = 'n1z'
  }
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(keys.groupId, what) }, keys.key, plain))
  return `${tag}.${toB64url(iv)}.${toB64url(ct)}`
}

/** Decrypt what sealJSON made. Throws SyncCryptoError when it was changed, or is for another id or group */
export const openJSON = async (keys: SyncKeys, what: string, text: string): Promise<any> => {
  const parts = typeof text === 'string' ? text.split('.') : []
  if (parts.length !== 3 || (parts[0] !== 'n1' && parts[0] !== 'n1z')) throw new SyncCryptoError('Not a Nomie sync batch')
  let plain: Uint8Array
  try {
    const iv = fromB64url(parts[1])
    const ct = fromB64url(parts[2])
    plain = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad(keys.groupId, what) }, keys.key, ct))
  } catch (e) {
    throw new SyncCryptoError('A batch could not be decrypted (changed, or not from this group)')
  }
  if (parts[0] === 'n1z') {
    if (!canDeflate()) throw new SyncCryptoError('This browser cannot unpack compressed batches')
    plain = await pipe(plain, new (globalThis as any).DecompressionStream('deflate-raw'))
  }
  try {
    return JSON.parse(new TextDecoder().decode(plain))
  } catch (e) {
    throw new SyncCryptoError('A batch decrypted to something that is not JSON')
  }
}

/**
 * The pairing link (QR code). The code is after `#`, which browsers never send to a server:
 * the relay doesn't see it. Opened on a phone with Nomie, the relay's page hands it to the app;
 * on a computer, it opens the web version and joins there.
 */
export const pairingLink = (relayUrl: string, code: string): string => `${relayUrl.replace(/\/+$/, '')}/join#${code.replace(/-/g, '')}`

/** The relay address and code inside a pairing link, a nomie6sync:// link, or null */
export const parsePairingLink = (link: string): { relayUrl: string; code: string } | null => {
  try {
    const text = String(link || '').trim()
    // nomie6sync://join?relay=<url>&code=<code> (how the relay's /join page hands it to the app)
    if (text.startsWith('nomie6sync:')) {
      const hash = text.indexOf('#')
      const query = text.slice(text.indexOf('?') + 1, hash < 0 ? undefined : hash)
      const params = new URLSearchParams(query)
      const relay = params.get('relay') || ''
      const code = params.get('code') || (hash < 0 ? '' : text.slice(hash + 1))
      const u = new URL(relay)
      if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return null
      return codeToSecret(code) ? { relayUrl: u.origin + u.pathname.replace(/\/+$/, ''), code } : null
    }
    const u = new URL(text)
    if (!u.pathname.endsWith('/join')) return null
    const code = decodeURIComponent(u.hash.slice(1))
    if (!codeToSecret(code)) return null
    return { relayUrl: u.origin + u.pathname.replace(/\/join$/, ''), code }
  } catch (e) {
    return null
  }
}
