// The rate limit on code attempts, kept in the database (code_attempts) so it holds however many
// copies of the API a host runs. Only failures count: a code that opens something is never held
// against a client, so a device that sends its good codes with every request is never locked out.
//
// A client is locked out once it has `limit` failed codes inside one window. While locked out, its
// codes are not checked at all, good or bad: otherwise a guess could still be told from a miss. The
// window starts at the first failure and the count starts over when it has run out.

import type { Database } from './db.ts'

export interface AttemptLimit {
  /** Failed codes allowed in one window. */
  limit: number
  /** The length of a window in milliseconds. */
  windowMs: number
}

export const DEFAULT_ATTEMPT_LIMIT: AttemptLimit = { limit: 10, windowMs: 15 * 60 * 1000 }

/** How many milliseconds are left of this client's lockout, or 0 when it is not locked out. */
export async function lockedFor(db: Database, client: string, now: number, rule: AttemptLimit): Promise<number> {
  const row = await db.first<{ window_start: number; failures: number }>(
    'SELECT window_start, failures FROM code_attempts WHERE client = ?',
    [client],
  )
  if (!row) return 0
  const left = row.window_start + rule.windowMs - now
  return left > 0 && row.failures >= rule.limit ? left : 0
}

/** Counts `count` failed codes for this client, in the current window or a new one. */
export async function recordFailures(
  db: Database,
  client: string,
  count: number,
  now: number,
  rule: AttemptLimit,
): Promise<void> {
  if (count <= 0) return
  const expired = now - rule.windowMs
  await db.batch([
    // Every expression here reads the row as it was before the update.
    {
      sql: `INSERT INTO code_attempts (client, window_start, failures) VALUES (?, ?, ?)
            ON CONFLICT (client) DO UPDATE SET
              failures = CASE WHEN window_start <= ? THEN excluded.failures ELSE failures + excluded.failures END,
              window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END`,
      params: [client, now, count, expired, expired],
    },
    // Windows that have run out are of no more use.
    { sql: 'DELETE FROM code_attempts WHERE window_start <= ?', params: [expired] },
  ])
}
