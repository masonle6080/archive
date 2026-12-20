import { useCallback, useEffect, useRef, useState } from 'react'
import type { Thought } from '../../../shared/types'
import { formatLongDate, parseDbDate } from '@renderer/lib/date'
import { registerFlush } from '@renderer/lib/flush'
import { PromoteIcon, TrashIcon } from '@renderer/components/icons'

const THOUGHT_SAVE_DELAY_MS = 1000

// The editor area in the Thoughts view: the selected thought as plain text
// that saves itself, with Promote and Delete in the toolbar.
export function ThoughtPane({
  thought,
  insetForTrafficLights,
  onSaved,
  onPromote,
  onDelete
}: {
  /** The selected thought; null when none is selected. */
  thought: Thought | null
  insetForTrafficLights: boolean
  onSaved: () => void
  /** Asks for a folder, then promotes the thought. */
  onPromote: (thought: Thought) => void
  onDelete: (thought: Thought) => void
}): JSX.Element {
  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-content" aria-label="Thought">
      <div
        className={['toolbar justify-end gap-1 pr-2.5', insetForTrafficLights ? 'pl-[86px]' : 'pl-2.5'].join(' ')}
      >
        <button
          type="button"
          disabled={!thought}
          onClick={() => thought && onPromote(thought)}
          className="tool-button"
          aria-label="Promote to Entry"
          title="Promote to Entry"
        >
          <PromoteIcon size={18} />
        </button>
        <button
          type="button"
          disabled={!thought}
          onClick={() => thought && onDelete(thought)}
          className="tool-button"
          aria-label="Delete Thought"
          title="Delete Thought"
        >
          <TrashIcon size={17} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {thought ? (
          <ThoughtField key={thought.id} thought={thought} onSaved={onSaved} />
        ) : (
          <p className="mt-[30vh] text-center text-[20px] font-medium text-label-3">No Thought Selected</p>
        )}
      </div>
    </section>
  )
}

// One thought's text. Keyed by thought id, so it loads the text once and a
// list reload never resets what the user types. It saves about 1s after the
// last change, when it loses focus, when it closes, and on flushAll. Blank
// text is never saved: the thought keeps its last text (Delete removes it).
function ThoughtField({ thought, onSaved }: { thought: Thought; onSaved: () => void }): JSX.Element {
  const [text, setText] = useState(thought.text)
  const saved = useRef(thought.text)
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const id = thought.id

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next === null || next.trim() === '' || next.trim() === saved.current) return
    saved.current = next.trim()
    try {
      await window.api.thoughts.update(id, next)
      onSavedRef.current()
    } catch (error) {
      // The thought was deleted or promoted while the save waited.
      console.error('Thought save failed:', error)
    }
  }, [id])

  useEffect(() => registerFlush(flush), [flush])
  useEffect(() => () => void flush(), [flush])

  function change(value: string): void {
    setText(value)
    pending.current = value
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), THOUGHT_SAVE_DELAY_MS)
  }

  return (
    <article className="mx-auto flex min-h-full max-w-[760px] flex-col px-10 pb-10 pt-3">
      <p className="mb-5 text-center text-[12px] text-label-3">
        Captured {formatLongDate(parseDbDate(thought.createdAt))}
      </p>
      <textarea
        value={text}
        onChange={(e) => change(e.target.value)}
        onBlur={() => void flush()}
        placeholder="Thought"
        aria-label="Thought text"
        spellCheck
        className="entry-text min-h-[40vh] w-full flex-1 resize-none bg-transparent text-[17px] leading-[1.6] text-label outline-none placeholder:text-label-3"
        style={{ caretColor: 'rgb(var(--accent))' }}
      />
      {text.trim() === '' && (
        <p className="mt-2 text-[12px] text-label-3" role="status">
          An empty thought is not saved. Delete it instead.
        </p>
      )}
    </article>
  )
}
