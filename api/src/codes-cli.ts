// The owner's code script: reads the command line and prints the answer. `api/codes.ts` runs it
// on the local database; the tests run it on an in-memory one.

import { parseArgs } from 'node:util'
import { CodeError, createCode, listCodes, replaceCode, revokeCode, type CodeInfo, type NewCode } from './admin.ts'
import type { Database } from './db.ts'
import type { Role } from './types.ts'

export const USAGE = `Usage: npm run codes -- <command>

  create --role play --deck <id> [--deck <id> ...] [--label <text>]
                          a play code for one or more decks
  create --role edit --deck <id> [--deck <id> ...] [--label <text>]
                          an edit code for one or more decks (it also plays them)
  create --role edit --all [--label <text>]
                          the master edit code, for every deck
  list                    every code: id, role, decks, label, made and revoked
  revoke <id>             the code opens nothing from now on
  replace <id>            a new code with the same role and decks; the old one is revoked

A new code is printed once and never stored, only its hash. Keep it somewhere safe.`

export interface CliContext {
  db: Database
  pepper: string
  /** Where the answer goes, line by line. */
  print: (line: string) => void
}

/** Runs one command. Returns the exit code: 0 when it worked, 1 when it did not, 2 for bad usage. */
export async function runCodes(args: readonly string[], context: CliContext): Promise<number> {
  const { db, pepper, print } = context
  const [command, ...rest] = args
  try {
    switch (command) {
      case 'create': {
        const { values } = parseArgs({
          args: [...rest],
          options: {
            role: { type: 'string' },
            deck: { type: 'string', multiple: true },
            all: { type: 'boolean', default: false },
            label: { type: 'string' },
          },
          strict: true,
          allowPositionals: false,
        })
        const created = await createCode(db, pepper, {
          role: values.role as Role,
          decks: values.deck ?? [],
          all: values.all,
          label: values.label ?? null,
        })
        printNew(print, created, (await listCodes(db)).find((code) => code.id === created.id))
        return 0
      }
      case 'list': {
        if (rest.length > 0) throw new UsageError('list takes no arguments')
        const codes = await listCodes(db)
        if (codes.length === 0) print('No codes yet.')
        for (const code of codes) print(describe(code))
        return 0
      }
      case 'revoke':
      case 'replace': {
        const id = idFrom(rest)
        if (command === 'revoke') {
          await revokeCode(db, id)
          print(`Code ${id} is revoked. It opens nothing from now on.`)
        } else {
          const created = await replaceCode(db, pepper, id)
          print(`Code ${id} is revoked.`)
          printNew(print, created, (await listCodes(db)).find((code) => code.id === created.id))
        }
        return 0
      }
      default:
        throw new UsageError(command === undefined ? 'No command given' : `Unknown command "${command}"`)
    }
  } catch (error) {
    if (error instanceof CodeError) {
      print(`Error: ${error.message}`)
      return 1
    }
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      print(`Error: ${(error as Error).message}`)
      print('')
      print(USAGE)
      return 2
    }
    throw error
  }
}

class UsageError extends Error {}

function idFrom(rest: readonly string[]): number {
  const [value, ...extra] = rest
  if (value === undefined || extra.length > 0 || !/^\d+$/.test(value)) {
    throw new UsageError('Give the id of one code, as shown by "list"')
  }
  return Number(value)
}

function opens(code: CodeInfo): string {
  if (code.allDecks) return 'every deck'
  return code.decks.map((deck) => `${deck.name} (${deck.id})`).join(', ') || 'no decks'
}

/** One line of the list. */
export function describe(code: CodeInfo): string {
  const parts = [`#${code.id}`, code.role, opens(code)]
  if (code.label) parts.push(`"${code.label}"`)
  parts.push(code.createdAt ? `made ${code.createdAt}` : 'made at an unknown time')
  parts.push(code.revokedAt ? `REVOKED ${code.revokedAt}` : 'active')
  return parts.join('  ')
}

function printNew(print: CliContext['print'], created: NewCode, info: CodeInfo | undefined) {
  const role = info?.role === 'edit' ? 'edit' : 'play'
  print(`New ${role} code #${created.id} for ${info ? opens(info) : 'its decks'}:`)
  print('')
  print(`    ${created.code}`)
  print('')
  print('It is shown this once and is not stored anywhere, only its hash. Copy it now.')
}
