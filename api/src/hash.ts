// Keyed hashes: HMAC-SHA256 with the server's pepper, through Web Crypto, which Node and hosted
// runtimes such as Cloudflare Workers both have. Codes are stored only as such a hash. Without the
// pepper, which lives in the server's environment and never in the database or the repo, a leaked
// database does not let anyone try short play codes offline.

const encoder = new TextEncoder()
const keys = new Map<string, Promise<CryptoKey>>()

function keyFor(pepper: string): Promise<CryptoKey> {
  let key = keys.get(pepper)
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ])
    keys.set(pepper, key)
  }
  return key
}

async function hmacHex(pepper: string, message: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await keyFor(pepper), encoder.encode(message))
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The stored hash of a code in its normal form (see `normalizeCode`). */
export function codeHash(pepper: string, normalCode: string): Promise<string> {
  return hmacHex(pepper, `code:${normalCode}`)
}

/** The key the rate limit counts a client's failed attempts under: its address, hashed. */
export function clientKey(pepper: string, address: string): Promise<string> {
  return hmacHex(pepper, `client:${address}`)
}
