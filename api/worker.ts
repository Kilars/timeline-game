// The API on Cloudflare Workers (ADR 0007). Deployed by `wrangler deploy` with wrangler.jsonc.
// The schema is applied with `wrangler d1 migrations apply`, from api/migrations/.
//
// The pepper the codes are hashed with is the Worker secret API_PEPPER, set once with
// `wrangler secret put API_PEPPER`, never in the repo. The Worker refuses to answer without it.

import { createApp } from './src/app.ts'
import { originsFrom, pepperFrom } from './src/config.ts'
import { d1Database, type D1Database } from './src/d1.ts'

interface Env {
  DB: D1Database
  /** Comma-separated origins allowed to call the API; the defaults when unset. */
  API_ORIGINS?: string
  /** The secret the codes are hashed with, 32 characters or more (config.ts, `pepperFrom`). */
  API_PEPPER?: string
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    const app = createApp({
      db: d1Database(env.DB),
      origins: originsFrom(env.API_ORIGINS),
      // Never the dev pepper here: API_ENV is not passed on, so a missing secret is an error.
      pepper: pepperFrom({ API_PEPPER: env.API_PEPPER }),
      // Cloudflare puts the client's address in this header, and a client cannot set it.
      ipHeader: 'CF-Connecting-IP',
    })
    return app.fetch(request)
  },
}
