-- Codes in use (ADR 0003, T5): what the owner's code script needs to list, revoke and replace
-- codes, and the failed code attempts behind the rate limit. The attempts live in the database,
-- not in memory, so the limit holds on a host that runs many short-lived copies of the API.

-- A note from the owner, such as who the code was given to. Never the code itself.
ALTER TABLE codes ADD COLUMN label TEXT;
-- When the code was made, and when it was revoked or replaced (ISO 8601, UTC). A revoked code
-- opens nothing; its row stays so the code script can show it.
ALTER TABLE codes ADD COLUMN created_at TEXT;
ALTER TABLE codes ADD COLUMN revoked_at TEXT;

-- Failed code attempts per client in the current window. `client` is a keyed hash of the client's
-- address, so the table holds no addresses.
CREATE TABLE code_attempts (
  client TEXT PRIMARY KEY,
  -- When the window started, in milliseconds since 1970.
  window_start INTEGER NOT NULL,
  failures INTEGER NOT NULL CHECK (failures >= 0)
);
