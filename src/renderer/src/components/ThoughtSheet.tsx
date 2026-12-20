import { useEffect, useRef, useState } from 'react'

// The New Thought sheet (File → New Thought, Shift+Cmd+N): a plain-text
// field for a quick idea. It opens over any screen, also over another sheet
// or Quick Open, and changes nothing under it. Cmd+Return saves, Esc
// cancels; the caller puts the focus back where it was.
export function ThoughtSheet({
  onSave,
  onCancel
}: {
  onSave: (text: string) => Promise<void>
  onCancel: () => void
}): JSX.Element {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const canSave = text.trim().length > 0 && !busy

  useEffect(() => {
    field.current?.focus()
  }, [])

  async function submit(): Promise<void> {
    if (!canSave) return
    setBusy(true)
    try {
      await onSave(text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      // Above Quick Open and the Checkpoint sheet, which it can open over.
      className="fixed inset-0 z-[60] flex justify-center bg-black/[0.06] pt-[52px]"
      onMouseDown={(e) => {
        // A click outside a sheet does nothing on macOS; keep the focus in it.
        if (e.target === e.currentTarget) e.preventDefault()
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="thought-sheet-title"
        className="sheet h-fit w-[420px] p-5"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => {
          // Keep the keys from the sheet or palette under this one.
          e.stopPropagation()
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          } else if (e.key === 'Enter' && e.metaKey) {
            e.preventDefault()
            void submit()
          }
        }}
      >
        <h2 id="thought-sheet-title" className="text-[13px] font-bold">
          New Thought
        </h2>
        <label className="mt-3 block">
          <span className="sr-only">Thought</span>
          <textarea
            ref={field}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What’s on your mind?"
            aria-label="Thought"
            rows={5}
            spellCheck
            className="text-field block h-auto resize-none py-1 leading-[1.45]"
          />
        </label>
        <div className="mt-5 flex items-center justify-end gap-2">
          <p className="mr-auto text-[11px] text-label-3">⌘↩ to save</p>
          <button type="button" className="push-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="push-button is-default" disabled={!canSave}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}
