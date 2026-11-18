import { useId, useRef, useState } from 'react'
import type { CodeOutcome } from '../data/useDecks.ts'
import type { Precision } from '../game/index.ts'
import { CodeEntry } from './CodeEntry.tsx'
import { LogoMark, MinusIcon, PlusIcon } from './icons.tsx'
import type { Settings } from './settings.ts'
import {
  canPlay,
  canStepTarget,
  cardsInPlay,
  isTicked,
  mixKind,
  MIX_STEP,
  stepTarget,
  targetFor,
  toggleDeck,
  type Deck,
} from './setup.ts'
import { tapCounter } from './taps.ts'
import { mixText, precisionNote } from './text.ts'
import './start.css'

interface StartProps {
  decks: readonly Deck[]
  settings: Settings
  onChange: (next: Settings) => void
  onStart: () => void
  /** Checks a code from the hidden code field. */
  onCode: (code: string) => Promise<CodeOutcome>
}

const PRECISIONS: { value: Precision; label: string }[] = [
  { value: 'year', label: 'År' },
  { value: 'month', label: 'Måned' },
  { value: 'day', label: 'Dag' },
]

/**
 * The start screen: which decks, how much of each kind, how many cards to win, how strict. Five
 * quick taps on the title open the code field (ADR 0003); the title stays a plain heading, with no
 * tab stop and nothing that shows it can be tapped.
 */
export function Start({ decks, settings, onChange, onStart, onCode }: StartProps) {
  const id = useId()
  const taps = useRef(tapCounter())
  const [entering, setEntering] = useState(false)
  const cardCount = cardsInPlay(decks, settings).length
  const playable = canPlay(cardCount)
  const kind = mixKind(decks, settings)
  const target = targetFor(settings, cardCount)
  const mix = mixText(kind, settings.personalPercent)

  return (
    <main className="tl-start">
      <header className="tl-start__hode">
        <div className="tl-start__merke">
          <LogoMark />
          <h1
            className="tl-start__tittel"
            onClick={() => {
              if (taps.current.tap(Date.now())) setEntering(true)
            }}
          >
            Tidslinje
          </h1>
        </div>
        <p className="tl-start__ingress">Legg kortene i riktig rekkefølge. Lås inn før det glipper.</p>
      </header>

      <section className="tl-start__del">
        <h2 id={`${id}-kortstokker`} className="tl-etikett">
          Kortstokker
        </h2>
        <div role="group" aria-labelledby={`${id}-kortstokker`} className="tl-stokker">
          {decks.map((deck) => (
            <label key={deck.id} className="tl-stokk">
              <input
                type="checkbox"
                className="tl-stokk__kryss"
                checked={isTicked(settings, deck)}
                onChange={() => onChange(toggleDeck(settings, deck))}
              />
              <span className="tl-stokk__navn">{deck.name}</span>
              <span className="tl-stokk__type">{deck.visibility === 'public' ? 'Felles' : 'Privat'}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="tl-start__del tl-start__del--tett">
        <div className="tl-blanding__hode">
          <label htmlFor={`${id}-blanding`} className="tl-etikett">
            Blanding
          </label>
          <span className="tl-blanding__verdi" aria-hidden="true">
            {mix}
          </span>
        </div>
        <input
          id={`${id}-blanding`}
          className="tl-blanding"
          type="range"
          min={0}
          max={100}
          step={MIX_STEP}
          value={settings.personalPercent}
          aria-valuetext={mix}
          disabled={kind !== 'both'}
          onChange={(event) => onChange({ ...settings, personalPercent: Number(event.target.value) })}
        />
        <div className="tl-blanding__ender" aria-hidden="true">
          <span>Bare historie</span>
          <span>Bare personlige</span>
        </div>
      </section>

      <section className="tl-start__del tl-start__del--rad">
        <h2 id={`${id}-mal`} className="tl-etikett">
          Kort for å vinne
        </h2>
        <div role="group" aria-labelledby={`${id}-mal`} className="tl-teller">
          <button
            type="button"
            className="tl-teller__knapp"
            aria-label="Færre kort"
            disabled={!canStepTarget(settings, cardCount, -1)}
            onClick={() => onChange(stepTarget(settings, cardCount, -1))}
          >
            <MinusIcon size="xl" />
          </button>
          <output className="tl-teller__tall" aria-live="polite">
            {target}
          </output>
          <button
            type="button"
            className="tl-teller__knapp"
            aria-label="Flere kort"
            disabled={!canStepTarget(settings, cardCount, 1)}
            onClick={() => onChange(stepTarget(settings, cardCount, 1))}
          >
            <PlusIcon size="xl" />
          </button>
        </div>
      </section>

      <section className="tl-start__del">
        <h2 id={`${id}-noyaktighet`} className="tl-etikett">
          Nøyaktighet
        </h2>
        <div role="group" aria-labelledby={`${id}-noyaktighet`} className="tl-presisjon">
          {PRECISIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="tl-presisjon__knapp"
              aria-pressed={settings.precision === value}
              onClick={() => onChange({ ...settings, precision: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="tl-start__merknad">{precisionNote(settings.precision)}</p>
      </section>

      <div className="tl-start__spill">
        {!playable && (
          <p className="tl-start__merknad" role="status">
            {kind === 'none' ? 'Kryss av minst én kortstokk.' : 'Det er for få kort å spille med.'}
          </p>
        )}
        <button
          type="button"
          className="tl-knapp tl-knapp--stor tl-start__knapp"
          data-farge="last"
          disabled={!playable}
          onClick={onStart}
        >
          Spill
        </button>
      </div>
      {entering && <CodeEntry onSubmit={onCode} onClose={() => setEntering(false)} />}
    </main>
  )
}
