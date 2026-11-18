import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { CodeOutcome } from '../data/useDecks.ts'
import { codeMessage } from './codeMessage.ts'
import './code.css'

interface CodeEntryProps {
  /** Checks a code. The dialog closes itself (through `onClose`) when the code opens something. */
  onSubmit: (code: string) => Promise<CodeOutcome>
  onClose: () => void
}

/**
 * The code field (board "6 Code entry"): one text field in a modal dialog, made for pasting a long
 * code. No autocorrect, no capitals, no spell check, no length limit; spaces around the code are
 * ignored. Escape and "Avbryt" close it.
 */
export function CodeEntry({ onSubmit, onClose }: CodeEntryProps) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => element?.close()
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const outcome = await onSubmit(code.trim())
    setBusy(false)
    if (outcome.status === 'opened') {
      onClose()
      return
    }
    setMessage(codeMessage(outcome))
    // Ready for the next try: pasting again replaces what is there.
    input.current?.select()
  }

  return (
    <dialog
      ref={dialog}
      className="tl-kode"
      aria-labelledby={`${id}-tittel`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <form className="tl-kode__skjema" onSubmit={(event) => void submit(event)} noValidate>
        <h2 id={`${id}-tittel`} className="tl-kode__tittel">
          Skriv inn kode
        </h2>
        <div className="tl-kode__felt">
          <label htmlFor={`${id}-kode`} className="tl-kode__etikett">
            Kode
          </label>
          <input
            ref={input}
            id={`${id}-kode`}
            className="tl-kode__input"
            type="text"
            inputMode="text"
            enterKeyHint="done"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={code}
            aria-invalid={message !== null}
            aria-describedby={message !== null ? `${id}-melding` : undefined}
            onChange={(event) => {
              setCode(event.target.value)
              setMessage(null)
            }}
          />
        </div>
        {message !== null && (
          <p id={`${id}-melding`} className="tl-kode__melding" role="alert">
            {message}
          </p>
        )}
        <div className="tl-kode__knapper">
          <button type="button" className="tl-kode__knapp" onClick={onClose}>
            Avbryt
          </button>
          <button type="submit" className="tl-kode__knapp" data-farge="last" disabled={busy}>
            OK
          </button>
        </div>
      </form>
    </dialog>
  )
}
