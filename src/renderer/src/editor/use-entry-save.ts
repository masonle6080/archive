import { useCallback, useEffect, useRef } from 'react'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Entry } from '../../../shared/types'
import { serializeMarkdown } from './markdown'
import { joinBody, type StripItem } from './strip'
import { registerFlush } from '@renderer/lib/flush'

// Autosave for one entry's title and body. It saves about 1s after the last
// change, and flushes the pending save when:
//
// - the entry closes (the editor unmounts), which also ends the editing
//   session, so the store can make its one snapshot of the session;
// - anything calls flushAll (Cmd+S, window blur, close, quit, a restore, a
//   checkpoint).
//
// The body is the media strip's block, then the text (see strip.ts). It
// writes only when that Markdown differs from what was loaded or saved last,
// so opening and leaving an entry writes nothing, even when its media are
// not yet at the top. It saves the title and body
// only: the inspector changes the brainstorm and folder through their own
// calls, and this save must not overwrite them.

const SAVE_DELAY_MS = 1000

/** Editing: a change is waiting to be saved. Saved: everything is stored. */
export type SaveStatus = 'saved' | 'editing'

interface Draft {
  title: string
  /** The strip, in order. */
  media: readonly StripItem[]
  /** The text document; serialized only when a save runs. */
  doc: PMNode
}

function bodyOf(draft: Draft): string {
  return joinBody(draft.media, serializeMarkdown(draft.doc))
}

export interface EntrySave {
  /** The content as loaded, read back through the editor. Call once, on load. */
  setBaseline: (title: string, media: readonly StripItem[], doc: PMNode) => void
  /** Records an edit and restarts the save timer. */
  change: (title: string, media: readonly StripItem[], doc: PMNode) => void
  /** Saves now if anything changed, and waits for any save in flight. */
  flush: () => Promise<void>
}

export function useEntrySave(
  entry: Entry,
  onSaved: (entry: Entry) => void,
  onStatus: (status: SaveStatus) => void
): EntrySave {
  const baseline = useRef<{ title: string; body: string } | null>(null)
  const draft = useRef<Draft | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<Promise<void>>(Promise.resolve())
  const entryId = entry.id
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const base = baseline.current
    const next = draft.current
    if (base && next) {
      const body = bodyOf(next)
      if (next.title !== base.title || body !== base.body) {
        // Saves run one after another, so an older save never lands last.
        baseline.current = { title: next.title, body }
        const save = inFlight.current.then(async () => {
          const saved = await window.api.entries.updateContent(entryId, { title: next.title, body })
          onSavedRef.current(saved)
        })
        inFlight.current = save.catch((error) => console.error('Autosave failed:', error))
      }
    }
    await inFlight.current
    if (!timer.current) onStatusRef.current('saved')
  }, [entryId])

  const setBaseline = useCallback((title: string, media: readonly StripItem[], doc: PMNode) => {
    draft.current = { title, media, doc }
    baseline.current = { title, body: bodyOf(draft.current) }
  }, [])

  const change = useCallback(
    (title: string, media: readonly StripItem[], doc: PMNode) => {
      draft.current = { title, media, doc }
      onStatusRef.current('editing')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS)
    },
    [flush]
  )

  useEffect(() => registerFlush(flush), [flush])

  // Leaving the entry unmounts the editor: save what is pending, then end
  // the editing session.
  useEffect(
    () => () => {
      void flush().finally(() => window.api.entries.endSession(entryId))
    },
    [flush, entryId]
  )

  return { setBaseline, change, flush }
}
