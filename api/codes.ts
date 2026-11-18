// npm run codes -- <command>: the owner makes, lists, revokes and replaces codes. Run
// `npm run codes` with no command for the usage.
//
//   API_DB      SQLite file, default api/local.sqlite; `remote` for the hosted database (D1),
//               through wrangler
//   API_PEPPER  the secret codes are hashed with. It must be the same as the server's, or the codes
//               made here open nothing there. `npm run codes` sets API_ENV=development when API_ENV
//               is not set, which uses the dev pepper from the repo for local development
//
// With API_DB=remote, the pepper must be the Worker's secret API_PEPPER, and wrangler needs
// CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. All three may be in .env (the token and account
// also as `token` and `account`). The dev pepper is refused there.
//
// The work is done by api/src/admin.ts over the `Database` interface. There is no way to manage
// codes over HTTP.

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { runCodes } from './src/codes-cli.ts'
import { DEV_PEPPER, pepperFrom } from './src/config.ts'
import type { Database } from './src/db.ts'
import { defaultDbPath, openLocalDatabase } from './src/local.ts'
import { wranglerD1 } from './src/wrangler-d1.ts'

const WRANGLER = 'wrangler@4.156.0'

async function open(): Promise<{ db: Database; where: string; pepper: string; close: () => void }> {
  if (process.env.API_DB === 'remote') {
    if (existsSync('.env')) process.loadEnvFile('.env')
    const token = process.env.CLOUDFLARE_API_TOKEN ?? process.env.token
    const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? process.env.account
    if (!token || !account) throw new Error('API_DB=remote needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID')
    if (!process.env.API_PEPPER) throw new Error('API_DB=remote needs API_PEPPER, the Worker secret, set or in .env')
    // Never the dev pepper for the hosted database: API_ENV is left out.
    const pepper = pepperFrom({ API_PEPPER: process.env.API_PEPPER })
    const env = { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false' }
    const run = promisify(execFile)
    const db = wranglerD1(async (args) => (await run('npx', ['-y', WRANGLER, ...args], { env })).stdout)
    return { db, where: 'the hosted database', pepper, close: () => {} }
  }
  const file = process.env.API_DB || defaultDbPath
  const db = await openLocalDatabase(file)
  return { db, where: path.relative(process.cwd(), file), pepper: pepperFrom(process.env), close: () => db.close() }
}

const { db, where, pepper, close } = await open()
try {
  console.log(`Codes in ${where}${pepper === DEV_PEPPER ? ', with the dev pepper' : ''}`)
  console.log('')
  process.exitCode = await runCodes(process.argv.slice(2), { db, pepper, print: (line) => console.log(line) })
} finally {
  close()
}
