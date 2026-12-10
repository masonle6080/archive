import { mkdirSync } from 'fs'
import Database from 'better-sqlite3'
import { createEntryStore, type EntryStore } from './entry-store'
import { createMediaLibrary, type MediaLibrary } from './media'
import { upgradeSchema } from './schema'
import type { Clock } from './history'

export interface ArchiveInputs {
  /** An open SQLite handle, or a path to open (`:memory:` works). */
  db: Database.Database | string
  /** The folder that holds imported media files. Created if missing. */
  mediaDir: string
  /** The ffmpeg executable used to remux imported videos, if any. */
  ffmpegPath?: string | null
  /** The current time, for history dates. Tests inject one. */
  clock?: Clock
  /** The locale for Today's date titles; the runtime default when omitted. */
  locale?: string
}

export interface Archive {
  entries: EntryStore
  media: MediaLibrary
  close(): void
}

// Copies the database file beside itself before a migration changes it.
// VACUUM INTO reads through this connection, so the copy includes WAL
// content. An in-memory or temporary database has no file to protect.
function backupBeforeMigration(database: Database.Database): void {
  if (database.memory || !database.name) return
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = `${database.name}.pre-migration-${stamp}.bak`
  database.prepare(`VACUUM INTO ?`).run(target)
  console.log(`[archive] backed up the database before migration: ${target}`)
}

// The one seam into the archive: the app and the tests both open it here.
export function openArchive({
  db,
  mediaDir,
  ffmpegPath = null,
  clock = () => new Date(),
  locale
}: ArchiveInputs): Archive {
  mkdirSync(mediaDir, { recursive: true })

  const database = typeof db === 'string' ? new Database(db) : db
  try {
    database.pragma('journal_mode = WAL')
    database.pragma('foreign_keys = ON')
    upgradeSchema(database, { backup: () => backupBeforeMigration(database) })
  } catch (error) {
    if (typeof db === 'string') database.close()
    throw error
  }

  const media = createMediaLibrary(database, mediaDir, ffmpegPath)
  // Free imports from drafts that were never saved, and files that earlier
  // versions leaked. This permanently deletes them, by design.
  media.sweep()

  return {
    entries: createEntryStore(database, media.sweep, clock, locale),
    media,
    close: () => database.close()
  }
}
