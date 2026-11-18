// A `Database` on the hosted D1 database, reached through `wrangler d1 execute --remote`, for the
// owner's scripts on this machine (the codes script). Slow, one wrangler run per call, and fine for
// a handful of statements. Parameters are written into the SQL as literals (sql-dump.ts).

import type { Database, Statement, Value } from './db.ts'
import { inline } from './sql-dump.ts'

/** Runs wrangler with these arguments and returns what it printed. Throws when it fails. */
export type Wrangler = (args: readonly string[]) => Promise<string>

/** The D1 database the Worker uses (wrangler.jsonc). */
export const D1_NAME = 'tidslinje'

interface D1Result {
  results?: unknown[]
  success?: boolean
}

export function wranglerD1(wrangler: Wrangler, name = D1_NAME): Database {
  async function run(sql: string): Promise<unknown[][]> {
    const out = await wrangler(['d1', 'execute', name, '--remote', '--json', '--command', sql])
    let parsed: unknown
    try {
      parsed = JSON.parse(out)
    } catch {
      throw new Error(`wrangler did not print JSON: ${out.slice(0, 200)}`)
    }
    if (!Array.isArray(parsed)) throw new Error('wrangler printed something other than a list of results')
    return (parsed as D1Result[]).map((result) => {
      if (result.success === false) throw new Error(`D1 refused: ${sql}`)
      return result.results ?? []
    })
  }

  const statement = (sql: string, params: readonly Value[] = []) => inline({ sql, params })

  return {
    async all<Row>(sql: string, params?: readonly Value[]) {
      return ((await run(statement(sql, params)))[0] ?? []) as Row[]
    },
    async first<Row>(sql: string, params?: readonly Value[]) {
      return (((await run(statement(sql, params)))[0] ?? [])[0] ?? null) as Row | null
    },
    async batch(statements: readonly Statement[]) {
      // Sent as one command, run in order. A code row left without its decks opens nothing.
      if (statements.length > 0) await run(statements.map(inline).join('\n'))
    },
    async exec(sql: string) {
      await run(sql)
    },
  }
}
