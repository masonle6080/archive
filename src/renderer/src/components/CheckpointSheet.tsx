import { useEffect, useRef, useState } from 'react'

// The Create Checkpoint sheet (File → Create Checkpoint…, Shift+Cmd+S, or
// the toolbar's Checkpoint button). It slides down from under the toolbar
// and blocks the window: Return creates, Esc cancels.
export function CheckpointSheet({
  onCreate,
  onCancel
}: {
  onCreate: (name: string) => Promise<void>
  onCancel: () => void
}): JSX.Element {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const canCreate = name.trim().length > 0 && !busy

  useEffect(() => {
    field.current?.focus()
  }, [])

  async function submit(): Promise<void> {
    if (!canCreate) return
    setBusy(true)
    try {
      await onCreate(name.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/[0.06] pt-[52px]"
      onMouseDown={(e) => {
        // A click outside a sheet does nothing on macOS; keep the focus in it.
        if (e.target === e.currentTarget) e.preventDefault()
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkpoint-sheet-title"
        className="sheet h-fit w-[380px] p-5"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
      >
        <h2 id="checkpoint-sheet-title" className="text-[13px] font-bold">
          Create Checkpoint
        </h2>
        <p className="mt-1 text-[12px] text-label-2">
          A checkpoint keeps this version of the entry. Checkpoints are never removed.
        </p>
        <label className="mt-3 block">
          <span className="sr-only">Checkpoint name</span>
          <input
            ref={field}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name, e.g. First draft"
            aria-label="Checkpoint name"
            className="text-field"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="push-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="push-button is-default" disabled={!canCreate}>
            Create
          </button>
        </div>
      </form>
    </div>
  )
}
