import { useSyncExternalStore } from 'react'
import { addToEntry } from '@renderer/editor/additions'

// Transcriptions run in the background, so their state lives outside the
// editor: it is still there when the user leaves the entry and comes back.

export type TranscriptionState = { kind: 'working' } | { kind: 'failed'; message: string }

const states = new Map<number, TranscriptionState>()
const listeners = new Set<() => void>()

function setState(entryId: number, state: TranscriptionState | null): void {
  if (state) states.set(entryId, state)
  else states.delete(entryId)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The entry's running or failed transcription, or null. */
export function useTranscription(entryId: number): TranscriptionState | null {
  return useSyncExternalStore(subscribe, () => states.get(entryId) ?? null)
}

export function dismissTranscription(entryId: number): void {
  setState(entryId, null)
}

/** Transcribes a media file and adds the text to the end of the entry. */
export async function transcribeInto(entryId: number, fileName: string): Promise<void> {
  if (states.get(entryId)?.kind === 'working') return
  setState(entryId, { kind: 'working' })
  try {
    const result = await window.api.media.transcribe(fileName)
    if ('error' in result) {
      setState(entryId, { kind: 'failed', message: result.error })
      return
    }
    await addToEntry(entryId, { paragraphs: result.paragraphs })
    setState(entryId, null)
  } catch (error) {
    console.error('Transcription failed:', error)
    setState(entryId, { kind: 'failed', message: 'The video could not be transcribed.' })
  }
}
