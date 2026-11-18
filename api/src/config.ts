// Settings for running the API, read from the environment.

/** The live site, and the client run locally by `npm run dev` and `npm run preview`. */
export const defaultOrigins = [
  'https://kilars.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]

/**
 * The allowed origins: `API_ORIGINS` as a comma-separated list, or the defaults when it is unset
 * or blank. An origin is scheme, host and port, with no path: `https://kilars.github.io`.
 */
export function originsFrom(value: string | undefined): string[] {
  const origins = (value ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin !== '')
  return origins.length > 0 ? origins : [...defaultOrigins]
}

/** The port from `API_PORT`, or 8787. */
export function portFrom(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 8787
  const port = Number(value)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`API_PORT must be a port number, got "${value}"`)
  }
  return port
}

/**
 * The pepper used by local development and the tests. It is in the repo, so it is no secret: a code
 * hashed with it opens nothing on a server that runs with a real pepper.
 */
export const DEV_PEPPER = 'tidslinje-dev-pepper-not-a-secret-local-only'

/** A real pepper is at least this long. */
export const MIN_PEPPER_LENGTH = 32

/**
 * The pepper the codes are hashed with, from the environment:
 *
 * - `API_PEPPER`: the secret, at least 32 characters. A host keeps it as a secret; it is never
 *   in the repo. The same pepper must be used by the server and by the code script, or no code
 *   will open anything.
 * - `API_ENV=development`: with no `API_PEPPER`, use `DEV_PEPPER`. The npm scripts that run on
 *   this machine (`api`, `api:seed`, `codes`) set this unless `API_ENV` is already set.
 *
 * Anything else is refused, so a server not marked as development will not start without a real
 * pepper, and never with the dev pepper.
 */
export function pepperFrom(env: { API_PEPPER?: string; API_ENV?: string }): string {
  const dev = env.API_ENV === 'development'
  const pepper = env.API_PEPPER ?? ''
  if (pepper === '') {
    if (dev) return DEV_PEPPER
    throw new Error(
      'API_PEPPER is not set. Set it to a secret of at least 32 characters, or set API_ENV=development to use the dev pepper on this machine.',
    )
  }
  if (pepper === DEV_PEPPER && !dev) {
    throw new Error('API_PEPPER is the dev pepper from the repo, which is no secret. Use a real one.')
  }
  if (pepper.length < MIN_PEPPER_LENGTH) {
    throw new Error(`API_PEPPER must be at least ${MIN_PEPPER_LENGTH} characters long.`)
  }
  return pepper
}

/**
 * The request header that holds the client's address, such as `CF-Connecting-IP` behind
 * Cloudflare, from `API_IP_HEADER`. Null when unset: the address of the connection is used. Set it
 * only behind a proxy that sets the header itself, or a client could pick its own address.
 */
export function ipHeaderFrom(value: string | undefined): string | null {
  const name = (value ?? '').trim()
  return name === '' ? null : name
}
