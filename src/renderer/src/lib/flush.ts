// Every pending save in the window registers here: the entry editor's body
// save and the inspector's brainstorm save. flushAll saves them all now. It
// runs on Cmd+S, when the window loses focus, before a restore or a
// checkpoint, and when the main process asks before the window closes or the
// app quits.

type Flush = () => Promise<void> | void

const flushes = new Set<Flush>()

/** Registers a pending-save flush; returns the function that removes it. */
export function registerFlush(flush: Flush): () => void {
  flushes.add(flush)
  return () => flushes.delete(flush)
}

/** Saves every pending edit, and resolves when all the saves are done. */
export async function flushAll(): Promise<void> {
  await Promise.all([...flushes].map(async (flush) => flush()))
}
