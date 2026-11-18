import { describe, expect, it } from 'vitest'
import { createCode, listCodes } from './admin.ts'
import { DEV_PEPPER } from './config.ts'
import { wranglerD1, type Wrangler } from './wrangler-d1.ts'

/** A stand-in for wrangler that records the SQL and answers with the given results, in turn. */
function fakeWrangler(answers: unknown[][][] = []) {
  const sent: string[] = []
  const wrangler: Wrangler = async (args) => {
    expect(args.slice(0, 5)).toEqual(['d1', 'execute', 'tidslinje', '--remote', '--json'])
    expect(args[5]).toBe('--command')
    sent.push(args[6] ?? '')
    const results = answers.shift() ?? [[]]
    return JSON.stringify(results.map((rows) => ({ results: rows, success: true })))
  }
  return { wrangler, sent }
}

describe('wranglerD1', () => {
  it('writes the parameters into the SQL and reads the rows back', async () => {
    const { wrangler, sent } = fakeWrangler([[[{ id: 'historie' }]], [[]]])
    const db = wranglerD1(wrangler)
    expect(await db.all('SELECT id FROM decks WHERE name = ? AND year > ?', ["O'Brien", 3])).toEqual([
      { id: 'historie' },
    ])
    expect(await db.first('SELECT id FROM decks WHERE id = ?', ['x'])).toBeNull()
    expect(sent).toEqual([
      "SELECT id FROM decks WHERE name = 'O''Brien' AND year > 3;",
      "SELECT id FROM decks WHERE id = 'x';",
    ])
  })

  it('sends a batch as one command and skips an empty one', async () => {
    const { wrangler, sent } = fakeWrangler()
    const db = wranglerD1(wrangler)
    await db.batch([])
    await db.batch([
      { sql: 'INSERT INTO a VALUES (?)', params: [1] },
      { sql: 'INSERT INTO b VALUES (?)', params: [null] },
    ])
    expect(sent).toEqual(['INSERT INTO a VALUES (1);\nINSERT INTO b VALUES (NULL);'])
  })

  it('fails loudly when wrangler prints no JSON or D1 refuses', async () => {
    await expect(wranglerD1(async () => 'Not logged in').all('SELECT 1')).rejects.toThrow(/did not print JSON/)
    const refused = wranglerD1(async () => JSON.stringify([{ success: false }]))
    await expect(refused.all('SELECT 1')).rejects.toThrow(/D1 refused/)
  })

  it('is enough for the owner’s code script', async () => {
    // createCode looks up the decks, checks the hash is new, writes the code and its decks, and
    // reads back the new id.
    const { wrangler, sent } = fakeWrangler([[[{ id: 'venner' }]], [[]], [[]], [[{ id: 7 }]]])
    const created = await createCode(wranglerD1(wrangler), DEV_PEPPER, { role: 'play', decks: ['venner'] })
    expect(created.id).toBe(7)
    expect(sent[2]).toMatch(/^INSERT INTO codes/)
    expect(sent[2]).toContain("'venner'")
    expect(sent.join('\n')).not.toContain(created.code)
    const listed = fakeWrangler([[[]], [[]]])
    expect(await listCodes(wranglerD1(listed.wrangler))).toEqual([])
  })
})
