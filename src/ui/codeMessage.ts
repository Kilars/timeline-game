// The words the code field shows. Kept apart from CodeEntry.tsx, which may export only components.

import type { CodeOutcome } from '../data/useDecks.ts'

/** What to say when a code did not open anything. Plain and short, and the same for every miss. */
export function codeMessage(outcome: CodeOutcome): string | null {
  switch (outcome.status) {
    case 'opened':
      return null
    case 'empty':
      return 'Skriv inn en kode.'
    case 'wrong':
      return 'Koden virker ikke.'
    case 'limited':
      return 'For mange forsøk. Vent litt og prøv igjen.'
    case 'failed':
      return 'Fikk ikke sjekket koden. Sjekk nettet og prøv igjen.'
    case 'no-server':
      return 'Koder kan ikke sjekkes i denne versjonen.'
  }
}
