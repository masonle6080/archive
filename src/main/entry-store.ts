import type Database from 'better-sqlite3'
import type {
  Entry,
  EntryContent,
  EntryInput,
  EntrySort,
  EntrySummary,
  Folder,
  Revision,
  RevisionDetail,
  Thought
} from '../shared/types'
import { previewLine } from '../shared/preview'

/** An entry's content: everything a revision captures. */
type Content = Pick<EntryInput, 'title' | 'body' | 'brainstorm'>

function contentChanged(current: Content, next: Content): boolean {
  // An empty brainstorm and a missing one count as equal.
  return (
    current.title !== next.title ||
    current.body !== next.body ||
    (current.brainstorm ?? '') !== (next.brainstorm ?? '')
  )
}

interface EntryRow {
  id: number
  folder_id: number | null
  title: string
  body: string
  brainstorm: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

interface RevisionRow {
  id: number
  created_at: string
  kind: Revision['kind']
  name: string | null
  title: string
  body: string
  brainstorm: string | null
}

export interface EntryStore {
  /**
   * Entries not in the trash; all of them when `folderId` is null. Sorted by
   * date modified (the default) or created, newest first, or by title A to Z.
   */
  list(folderId: number | null, sort?: EntrySort): EntrySummary[]
  /** Entries in Recently Deleted, most recently deleted first. */
  listTrashed(): EntrySummary[]
  /** An entry by id, trashed or not; null when there is none. */
  get(id: number): Entry | null
  create(input: EntryInput): Entry
  update(id: number, input: EntryInput): Entry
  /**
   * Saves the title and body only: the editor's save. The stored brainstorm
   * and folder stay, so a save cannot overwrite them with stale values.
   */
  updateContent(id: number, content: EntryContent): Entry
  /** Saves the brainstorm. It creates no revision and keeps the date modified. */
  updateBrainstorm(id: number, text: string): void
  /** Moves an entry to a folder, or out of every folder with null. No revision. */
  moveToFolder(id: number, folderId: number | null): void
  /** Moves an entry to Recently Deleted. Its media stay referenced. */
  trash(id: number): void
  /** Brings an entry back from Recently Deleted. */
  restore(id: number): void
  /** Deletes an entry and its revisions for good, then frees its media. */
  delete(id: number): void
  listRevisions(entryId: number): Revision[]
  getRevision(entryId: number, revisionId: number): RevisionDetail | null
  revertToRevision(entryId: number, revisionId: number): Entry
  listFolders(): Folder[]
  createFolder(name: string): Folder
  renameFolder(id: number, name: string): void
  /** Deletes a folder. Its entries stay, with no folder. */
  deleteFolder(id: number): void
  reorderFolders(orderedIds: number[]): void
  /** Thoughts, newest first. */
  listThoughts(): Thought[]
  createThought(text: string): Thought
  countThoughts(): number
}

// The entry store reads and writes entries, folders, revisions, and thoughts
// in the given database. Every create, update, revert, and delete runs in one
// transaction. The store never deletes files: after each of those commits it
// calls `sweep`, which lets the media library free unreferenced files. A sweep
// failure is logged and never fails the committed write.
export function createEntryStore(db: Database.Database, sweep: () => void): EntryStore {
  const ENTRY_COLUMNS = `id, folder_id, title, body, brainstorm, created_at, updated_at, deleted_at`

  function toSummary(row: EntryRow): EntrySummary {
    return {
      id: row.id,
      title: row.title,
      folderId: row.folder_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      preview: previewLine(row.body)
    }
  }

  function toEntry(row: EntryRow): Entry {
    const { preview: _preview, ...summary } = toSummary(row)
    return { ...summary, body: row.body, brainstorm: row.brainstorm }
  }

  const ORDER_BY: Record<EntrySort, string> = {
    modified: 'updated_at DESC, id DESC',
    created: 'created_at DESC, id DESC',
    title: 'title COLLATE NOCASE ASC, id ASC'
  }

  function list(folderId: number | null, sort: EntrySort = 'modified'): EntrySummary[] {
    const orderBy = ORDER_BY[sort] ?? ORDER_BY.modified
    const rows =
      folderId === null
        ? db
            .prepare(
              `SELECT ${ENTRY_COLUMNS} FROM entry WHERE deleted_at IS NULL ORDER BY ${orderBy}`
            )
            .all()
        : db
            .prepare(
              `SELECT ${ENTRY_COLUMNS} FROM entry
               WHERE deleted_at IS NULL AND folder_id = ? ORDER BY ${orderBy}`
            )
            .all(folderId)
    return (rows as EntryRow[]).map(toSummary)
  }

  function listTrashed(): EntrySummary[] {
    const rows = db
      .prepare(
        `SELECT ${ENTRY_COLUMNS} FROM entry
         WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC`
      )
      .all()
    return (rows as EntryRow[]).map(toSummary)
  }

  function get(id: number): Entry | null {
    const row = db.prepare(`SELECT ${ENTRY_COLUMNS} FROM entry WHERE id = ?`).get(id) as
      | EntryRow
      | undefined
    return row ? toEntry(row) : null
  }

  function getExisting(id: number): Entry {
    const entry = get(id)
    if (!entry) throw new Error('Entry not found')
    return entry
  }

  function snapshotRevision(entryId: number, content: Content): void {
    db.prepare(
      `INSERT INTO revision (entry_id, kind, title, body, brainstorm) VALUES (?, 'auto', ?, ?, ?)`
    ).run(entryId, content.title, content.body, content.brainstorm)
  }

  // The one content-write path for update and revert. Call it inside a
  // transaction. Snapshots the current content when the new content differs.
  function writeContent(entryId: number, content: Content, folderId?: number | null): void {
    const current = getExisting(entryId)
    if (contentChanged(current, content)) snapshotRevision(entryId, current)
    db.prepare(
      `UPDATE entry SET title = ?, body = ?, brainstorm = ?, folder_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      content.title,
      content.body,
      content.brainstorm,
      folderId === undefined ? current.folderId : folderId,
      entryId
    )
  }

  // Runs the sweep after a committed write. The write has already succeeded,
  // so a sweep failure only leaves unreferenced files for the next sweep.
  function sweepAfterCommit(): void {
    try {
      sweep()
    } catch (error) {
      console.error('Media sweep failed after a committed write:', error)
    }
  }

  function create(input: EntryInput): Entry {
    const id = db.transaction(() => {
      const result = db
        .prepare(`INSERT INTO entry (folder_id, title, body, brainstorm) VALUES (?, ?, ?, ?)`)
        .run(input.folderId, input.title, input.body, input.brainstorm)
      return Number(result.lastInsertRowid)
    })()
    sweepAfterCommit()
    return getExisting(id)
  }

  function update(id: number, input: EntryInput): Entry {
    db.transaction(() => writeContent(id, input, input.folderId))()
    sweepAfterCommit()
    return getExisting(id)
  }

  function updateContent(id: number, content: EntryContent): Entry {
    db.transaction(() => {
      const current = getExisting(id)
      writeContent(id, { title: content.title, body: content.body, brainstorm: current.brainstorm })
    })()
    sweepAfterCommit()
    return getExisting(id)
  }

  function moveToFolder(id: number, folderId: number | null): void {
    getExisting(id)
    db.prepare(`UPDATE entry SET folder_id = ? WHERE id = ?`).run(folderId, id)
  }

  function revertToRevision(entryId: number, revisionId: number): Entry {
    db.transaction(() => {
      const revision = getRevision(entryId, revisionId)
      if (!revision) throw new Error('Revision not found')
      // writeContent snapshots the pre-revert content only when it differs
      // from the target, so a revert can itself be undone.
      writeContent(entryId, revision)
    })()
    sweepAfterCommit()
    return getExisting(entryId)
  }

  function updateBrainstorm(id: number, text: string): void {
    db.prepare(`UPDATE entry SET brainstorm = ? WHERE id = ?`).run(text, id)
  }

  function trash(id: number): void {
    db.prepare(`UPDATE entry SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`).run(id)
  }

  function restore(id: number): void {
    db.prepare(`UPDATE entry SET deleted_at = NULL WHERE id = ?`).run(id)
  }

  function deleteEntry(id: number): void {
    // ON DELETE CASCADE removes the revision rows, so the sweep frees every
    // file only this entry and its revisions named.
    db.transaction(() => {
      db.prepare(`DELETE FROM entry WHERE id = ?`).run(id)
    })()
    sweepAfterCommit()
  }

  function listRevisions(entryId: number): Revision[] {
    return db
      .prepare(
        `SELECT id, created_at AS createdAt, kind, name, title
         FROM revision
         WHERE entry_id = ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(entryId) as Revision[]
  }

  function getRevision(entryId: number, revisionId: number): RevisionDetail | null {
    const row = db
      .prepare(
        `SELECT id, created_at, kind, name, title, body, brainstorm
         FROM revision WHERE id = ? AND entry_id = ?`
      )
      .get(revisionId, entryId) as RevisionRow | undefined
    if (!row) return null
    return {
      id: row.id,
      createdAt: row.created_at,
      kind: row.kind,
      name: row.name,
      title: row.title,
      body: row.body,
      brainstorm: row.brainstorm
    }
  }

  function listFolders(): Folder[] {
    return db
      .prepare(
        `SELECT folder.id AS id, folder.name AS name, COUNT(entry.id) AS count
         FROM folder
         LEFT JOIN entry ON entry.folder_id = folder.id AND entry.deleted_at IS NULL
         GROUP BY folder.id
         ORDER BY folder.sort_order ASC, folder.id ASC`
      )
      .all() as Folder[]
  }

  function reorderFolders(orderedIds: number[]): void {
    const update = db.prepare(`UPDATE folder SET sort_order = ? WHERE id = ?`)
    db.transaction(() => {
      orderedIds.forEach((id, index) => update.run(index, id))
    })()
  }

  function createFolder(name: string): Folder {
    const trimmed = name.trim()
    const nextOrder = db
      .prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM folder`)
      .get() as { next: number }
    db.prepare(`INSERT OR IGNORE INTO folder (name, sort_order) VALUES (?, ?)`).run(
      trimmed,
      nextOrder.next
    )
    const row = db.prepare(`SELECT id FROM folder WHERE name = ?`).get(trimmed) as { id: number }
    return listFolders().find((f) => f.id === row.id) as Folder
  }

  function renameFolder(id: number, name: string): void {
    db.prepare(`UPDATE folder SET name = ? WHERE id = ?`).run(name.trim(), id)
  }

  function deleteFolder(id: number): void {
    // ON DELETE SET NULL leaves the folder's entries with no folder.
    db.prepare(`DELETE FROM folder WHERE id = ?`).run(id)
  }

  function listThoughts(): Thought[] {
    return db
      .prepare(
        `SELECT id, text, created_at AS createdAt FROM thought ORDER BY created_at DESC, id DESC`
      )
      .all() as Thought[]
  }

  function createThought(text: string): Thought {
    const result = db.prepare(`INSERT INTO thought (text) VALUES (?)`).run(text)
    return db
      .prepare(`SELECT id, text, created_at AS createdAt FROM thought WHERE id = ?`)
      .get(Number(result.lastInsertRowid)) as Thought
  }

  function countThoughts(): number {
    return (db.prepare(`SELECT COUNT(*) AS n FROM thought`).get() as { n: number }).n
  }

  return {
    list,
    listTrashed,
    get,
    create,
    update,
    updateContent,
    updateBrainstorm,
    moveToFolder,
    trash,
    restore,
    // `delete` is a reserved word, so the function cannot share its name.
    delete: deleteEntry,
    listRevisions,
    getRevision,
    revertToRevision,
    listFolders,
    createFolder,
    renameFolder,
    deleteFolder,
    reorderFolders,
    listThoughts,
    createThought,
    countThoughts
  }
}
