import { useCallback, useEffect, useRef } from 'react'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Entry } from '../../../shared/types'
import { serializeMarkdown } from './markdown'

// A stand-in for autosave (#13 replaces this hook): saves the title and body
// about 1s after the last change, and when the entry closes (the editor
// unmounts). It writes only when the Markdown differs from what was loaded,
// so opening and leaving an entry writes nothing.

const SAVE_DELAY_MS = 1000

interface Draft {
  title: string
  /** The body document; serialized only when a save runs. */
  doc: PMNode
}

export interface EntrySave {
  /** The content as loaded, read back through the editor. Call once, on load. */
  setBaseline: (title: string, doc: PMNode) => void
  /** Records an edit and restarts the save timer. */
  change: (title: string, doc: PMNode) => void
  /** Saves now if anything changed. */
  flush: () => Promise<void>
}

export function useEntrySave(entry: Entry, onSaved: (entry: Entry) => void): EntrySave {
  const baseline = useRef<{ title: string; body: string } | null>(null)
  const draft = useRef<Draft | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest entry and callback, so a save after a list refresh uses the
  // current folder and brainstorm.
  const entryRef = useRef(entry)
  entryRef.current = entry
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const base = baseline.current
    const next = draft.current
    if (!base || !next) return
    const body = serializeMarkdown(next.doc)
    if (next.title === base.title && body === base.body) return
    baseline.current = { title: next.title, body }
    const current = entryRef.current
    const saved = await window.api.entries.update(current.id, {
      title: next.title,
      body,
      brainstorm: current.brainstorm,
      folderId: current.folderId
    })
    onSavedRef.current(saved)
  }, [])

  const setBaseline = useCallback((title: string, doc: PMNode) => {
    baseline.current = { title, body: serializeMarkdown(doc) }
    draft.current = { title, doc }
  }, [])

  const change = useCallback(
    (title: string, doc: PMNode) => {
      draft.current = { title, doc }
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS)
    },
    [flush]
  )

  // Leaving the entry unmounts the editor: save what is pending.
  useEffect(() => () => void flush(), [flush])

  return { setBaseline, change, flush }
}
