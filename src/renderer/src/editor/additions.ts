import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { markdownSchema, serializeMarkdown } from './markdown'
import { joinBody, splitBody, type StripItem } from './strip'

// Adding a recorded video or a transcript to an entry. A transcript can take
// minutes, so the entry may be closed, or open again, when it arrives. An
// open entry takes it through its editor, whose autosave would overwrite a
// change made behind it; a closed one is changed in the store.

export interface Addition {
  /** Go to the end of the media strip. */
  media?: StripItem[]
  /** Plain text; goes to the end of the text. */
  paragraphs?: string[]
}

export function paragraphNodes(schema: Schema, paragraphs: string[]): PMNode[] {
  return paragraphs.map((text) => schema.nodes.paragraph.create(null, schema.text(text)))
}

/** An entry body with the addition. */
export function appendToBody(body: string, { media = [], paragraphs = [] }: Addition): string {
  const current = splitBody(body)
  const added = paragraphs.length
    ? serializeMarkdown(markdownSchema.nodes.doc.create(null, paragraphNodes(markdownSchema, paragraphs)))
    : ''
  const text = [current.text, added].filter((part) => part !== '').join('\n\n')
  return joinBody([...current.media, ...media], text)
}

type Add = (addition: Addition) => void
const openEntries = new Map<number, Add>()

/** Registers an open entry's editor; returns the function that removes it. */
export function registerOpenEntry(entryId: number, add: Add): () => void {
  openEntries.set(entryId, add)
  return () => {
    // The entry may have a newer editor already.
    if (openEntries.get(entryId) === add) openEntries.delete(entryId)
  }
}

/** Adds to an entry, open or not. */
export async function addToEntry(entryId: number, addition: Addition): Promise<void> {
  const entry = openEntries.has(entryId) ? null : await window.api.entries.get(entryId)
  // It may have opened during the read.
  const add = openEntries.get(entryId)
  if (add) {
    add(addition)
    return
  }
  if (!entry) return
  await window.api.entries.updateContent(entryId, {
    title: entry.title,
    body: appendToBody(entry.body, addition)
  })
  await window.api.entries.endSession(entryId)
}
