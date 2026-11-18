// npm run api: serves the API on this machine over the local database. Seed it first with
// `npm run api:seed`; the schema is brought up to date on start.
//
//   API_PORT       port, default 8787
//   API_HOST       address to listen on, default 127.0.0.1 (this machine only)
//   API_DB         SQLite file, default api/local.sqlite
//   API_ORIGINS    comma-separated web origins allowed to call it; see api/src/config.ts
//   API_PEPPER     the secret codes are hashed with, 32 characters or more. Required unless
//                  API_ENV=development, which `npm run api` sets when API_ENV is not set
//   API_ENV        `development` uses the dev pepper from the repo when API_PEPPER is not set
//   API_IP_HEADER  a header with the client's address set by a proxy in front, such as
//                  CF-Connecting-IP. Unset: the connection's address is used

import path from 'node:path'
import { DEV_PEPPER, ipHeaderFrom, originsFrom, pepperFrom, portFrom } from './src/config.ts'
import { defaultDbPath, openLocalDatabase, serveLocal } from './src/local.ts'

const file = process.env.API_DB || defaultDbPath
const origins = originsFrom(process.env.API_ORIGINS)
const pepper = pepperFrom(process.env)
const ipHeader = ipHeaderFrom(process.env.API_IP_HEADER)
const db = await openLocalDatabase(file)
const server = await serveLocal({
  db,
  port: portFrom(process.env.API_PORT),
  hostname: process.env.API_HOST || '127.0.0.1',
  origins,
  pepper,
  ipHeader,
})

console.log(`API on ${server.url} over ${path.relative(process.cwd(), file)}`)
console.log(`Allowed origins: ${origins.join(', ')}`)
if (pepper === DEV_PEPPER) console.log('Codes are hashed with the dev pepper: for this machine only.')

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().finally(() => {
      db.close()
      process.exit(0)
    })
  })
}
