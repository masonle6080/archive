import type Database from 'better-sqlite3'
import type {
  Entry,
  EntryContent,
  EntryInput,
  EntryKind,
  EntrySort,
  EntrySummary,
  Folder,
  SearchScope,
  Revision,
  RevisionDetail,
  Thought
} from '../shared/types'
import { previewLine } from '../shared/preview'
import { foldCase, likeContains, searchableText } from '../shared/search-text'
import { TRASH_KEEP_MS } from '../shared/trash'
import { splitThought } from '../shared/thought'
import { createHistory, sqlTime, type Clock } from './history'

/** An entry's content: everything a revision captures. */
type Content = Pick<EntryInput, 'title' | 'body' | 'brainstorm'>

interface EntryRow {
  id: number
  folder_id: number | null
  title: string
  body: string
  brainstorm: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  kind: EntryKind
}

/** The Now page's title. It is fixed: a save cannot change it. */
export const NOW_TITLE = 'Now'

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
  /**
   * The entries in a scope (as `list` gives them, in the same sort) whose
   * title or visible body text contains the query, in any case. The body is matched as a reader sees it: media file names, link
   * URLs, and HTML tags do not match; alt text and link text do. `%` and `_`
   * are plain characters. A blank query returns the whole scope.
   */
  search(query: string, scope: SearchScope, sort?: EntrySort): EntrySummary[]
  /** Entries in Recently Deleted, most recently deleted first. */
  listTrashed(): EntrySummary[]
  /** An entry by id, trashed or not; null when there is none. */
  get(id: number): Entry | null
  create(input: EntryInput): Entry
  update(id: number, input: EntryInput): Entry
  /**
   * Saves the title and body only: the editor's save. The stored brainstorm
   * and folder stay, so a save cannot overwrite them with stale values. A
   * save creates no revision: it starts or continues an editing session
   * (see history.ts). A save with no change writes nothing.
   */
  updateContent(id: number, content: EntryContent): Entry
  /** Ends the entry's editing session: one `auto` snapshot if the text changed. */
  endSession(entryId: number): void
  /** Ends every session with no save in the last 10 minutes. */
  endIdleSessions(): void
  /** Ends every open session: at quit, and at launch after a crash. */
  endAllSessions(): void
  /** Stores the current title and body as a named checkpoint. */
  createCheckpoint(entryId: number, name: string): Revision
  /**
   * Thins `auto` snapshots older than 30 days to the last one per day.
   * Checkpoints stay. Returns the number removed.
   */
  pruneSnapshots(): number
  /** Saves the brainstorm. It creates no revision and keeps the date modified. */
  updateBrainstorm(id: number, text: string): void
  /** Moves an entry to a folder, or out of every folder with null. No revision. */
  moveToFolder(id: number, folderId: number | null): void
  /**
   * Moves entries to a folder (null: no folder) in one transaction: a
   * missing entry or folder moves none. No revision; the date modified stays.
   */
  moveEntries(ids: number[], folderId: number | null): void
  /** Moves an entry to Recently Deleted. Its media stay referenced. */
  trash(id: number): void
  /**
   * Moves entries to Recently Deleted in one transaction, dated by the
   * clock. A missing entry trashes none. An entry already there keeps its
   * date. Their media stay referenced until the purge.
   */
  trashEntries(ids: number[]): void
  /** Brings an entry back from Recently Deleted. */
  restore(id: number): void
  /** Brings entries back from Recently Deleted, in one transaction. */
  restoreEntries(ids: number[]): void
  /** Deletes an entry and its revisions for good, then frees its media. */
  delete(id: number): void
  /** Deletes entries and their revisions for good in one transaction, then frees their media. */
  deleteEntries(ids: number[]): void
  /**
   * Deletes for good every entry trashed more than 30 days ago (an entry
   * trashed exactly 30 days ago stays), then frees media nothing names any
   * more. Returns the number deleted.
   */
  purgeTrash(): number
  /**
   * A new entry with the title ("<title> copy"), body, brainstorm, and folder
   * of another, dated now. It has no revisions. Media
   * files are shared by name: the sweep keeps a file while any body names it.
   */
  duplicate(id: number): Entry
  listRevisions(entryId: number): Revision[]
  getRevision(entryId: number, revisionId: number): RevisionDetail | null
  /**
   * Restores a revision's title and body. It ends the open session, then
   * snapshots the current content, so the restore can be undone.
   */
  revertToRevision(entryId: number, revisionId: number): Entry
  listFolders(): Folder[]
  createFolder(name: string): Folder
  renameFolder(id: number, name: string): void
  /** Deletes a folder. Its entries stay, with no folder. */
  deleteFolder(id: number): void
  reorderFolders(orderedIds: number[]): void
  /** Thoughts, newest first. */
  listThoughts(): Thought[]
  /** Stores a thought, trimmed. Blank text is refused. */
  createThought(text: string): Thought
  /** Replaces a thought's text, trimmed; its date stays. Blank text is refused. */
  updateThought(id: number, text: string): Thought
  /** Deletes thoughts for good, in one transaction, then frees media only they named. */
  deleteThoughts(ids: number[]): void
  countThoughts(): number
  /**
   * Turns a thought into a new entry in a folder (null: no folder), in one
   * transaction: the entry is created and the thought deleted, or nothing
   * changes. The first line becomes the title, the rest the body (see
   * splitThought). The text moves into the body, so its media stay named.
   */
  promoteThought(id: number, folderId: number | null): Entry
  /**
   * The Now page, created on first open: titled Now, empty, in no folder.
   * There is only ever one.
   */
  openNow(): Entry
  /**
   * Starts the Now page over: ends its session, keeps the page as a
   * checkpoint with the given name, then empties the body, in one
   * transaction. A blank page or a blank name is refused. Returns the page.
   */
  resetNow(name: string): Entry
}

// The entry store reads and writes entries, folders, revisions, and thoughts
// in the given database. Every create, update, revert, and delete runs in one
// transaction. The store never deletes files: after each of those commits it
// calls `sweep`, which lets the media library free unreferenced files. A sweep
// failure is logged and never fails the committed write.
//
// The Now page is an entry row with kind = 'now'. Every list, search, and
// folder count leaves it out, and the entry actions (trash, move, delete,
// duplicate, brainstorm) refuse it, so it can only be opened, edited, and
// reset.
export function createEntryStore(
  db: Database.Database,
  sweep: () => void,
  clock: Clock = () => new Date()
): EntryStore {
  const ENTRY_COLUMNS = `id, folder_id, title, body, brainstorm, created_at, updated_at, deleted_at, kind`
  // Every entry a list may show: never the Now page.
  const ORDINARY = `kind = 'entry'`

  function toSummary(row: EntryRow): EntrySummary {
    return {
      id: row.id,
      title: row.title,
      folderId: row.folder_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      kind: row.kind,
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

  // The SQL condition and parameters for the entries in a scope: not
  // trashed, and never the Now page.
  function scopeWhere(scope: SearchScope): { where: string; params: unknown[] } {
    const listed = `deleted_at IS NULL AND ${ORDINARY}`
    switch (scope.kind) {
      case 'all':
        return { where: listed, params: [] }
      case 'folder':
        return { where: `${listed} AND folder_id = ?`, params: [scope.id] }
    }
  }

  // Search folds case and drops media and URLs in JavaScript (SQLite's LIKE
  // folds ASCII only), so SQL calls this for each row in the scope.
  db.function('archive_search_text', { deterministic: true }, (title: unknown, body: unknown) =>
    foldCase(`${String(title ?? '')}\n${searchableText(String(body ?? ''))}`)
  )

  function query(scope: SearchScope, sort: EntrySort, text: string): EntrySummary[] {
    const orderBy = ORDER_BY[sort] ?? ORDER_BY.modified
    const { where, params } = scopeWhere(scope)
    const needle = foldCase(text.trim())
    const match = needle ? ` AND archive_search_text(title, body) LIKE ? ESCAPE '\\'` : ''
    const rows = db
      .prepare(`SELECT ${ENTRY_COLUMNS} FROM entry WHERE ${where}${match} ORDER BY ${orderBy}`)
      .all(...params, ...(needle ? [likeContains(needle)] : []))
    return (rows as EntryRow[]).map(toSummary)
  }

  function list(folderId: number | null, sort: EntrySort = 'modified'): EntrySummary[] {
    return query(folderId === null ? { kind: 'all' } : { kind: 'folder', id: folderId }, sort, '')
  }

  function search(text: string, scope: SearchScope, sort: EntrySort = 'modified'): EntrySummary[] {
    return query(scope, sort, text)
  }

  function listTrashed(): EntrySummary[] {
    const rows = db
      .prepare(
        `SELECT ${ENTRY_COLUMNS} FROM entry
         WHERE deleted_at IS NOT NULL AND ${ORDINARY} ORDER BY deleted_at DESC, id DESC`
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

  // An entry that the entry actions (trash, move, delete, duplicate,
  // brainstorm) may touch: it exists and is not the Now page.
  function getOrdinary(id: number): Entry {
    const entry = getExisting(id)
    refuseNow(entry)
    return entry
  }

  function refuseNow(entry: Entry | null): void {
    if (entry?.kind === 'now') throw new Error('The Now page cannot be moved, deleted, or copied')
  }

  const history = createHistory(db, clock, get)

  // The one content-write path for update, save, and restore. Call it inside
  // a transaction. It writes the entry only; revisions are history's job.
  function writeContent(entryId: number, content: Content, folderId?: number | null): void {
    const current = getExisting(entryId)
    db.prepare(
      `UPDATE entry SET title = ?, body = ?, brainstorm = ?, folder_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      content.title,
      content.body,
      content.brainstorm,
      folderId === undefined ? current.folderId : folderId,
      sqlTime(clock()),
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
    const changed = db.transaction(() => {
      const current = getExisting(id)
      const title = current.kind === 'now' ? NOW_TITLE : content.title
      if (current.title === title && current.body === content.body) return false
      history.noteSave(current)
      writeContent(id, { title, body: content.body, brainstorm: current.brainstorm })
      return true
    })()
    if (changed) sweepAfterCommit()
    return getExisting(id)
  }

  function createCheckpoint(entryId: number, name: string): Revision {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('A checkpoint needs a name')
    const id = history.snapshot(getExisting(entryId), 'checkpoint', trimmed)
    return listRevisions(entryId).find((r) => r.id === id) as Revision
  }

  function pruneSnapshots(): number {
    const removed = history.pruneSnapshots()
    // A pruned snapshot may have been the last body to name a media file.
    if (removed > 0) sweepAfterCommit()
    return removed
  }

  function moveToFolder(id: number, folderId: number | null): void {
    moveEntries([id], folderId)
  }

  function moveEntries(ids: number[], folderId: number | null): void {
    const move = db.prepare(`UPDATE entry SET folder_id = ? WHERE id = ?`)
    db.transaction(() => {
      for (const id of ids) {
        getOrdinary(id)
        move.run(folderId, id)
      }
    })()
  }

  function revertToRevision(entryId: number, revisionId: number): Entry {
    db.transaction(() => {
      const revision = getRevision(entryId, revisionId)
      if (!revision) throw new Error('Revision not found')
      // End the session first, so its snapshot is kept. Then snapshot the
      // current content, so the restore can be undone.
      history.endSession(entryId)
      const current = getExisting(entryId)
      if (current.title === revision.title && current.body === revision.body) return
      history.snapshot(current, 'auto', null)
      writeContent(entryId, { title: revision.title, body: revision.body, brainstorm: current.brainstorm })
    })()
    sweepAfterCommit()
    return getExisting(entryId)
  }

  function updateBrainstorm(id: number, text: string): void {
    // The Now page has no brainstorm.
    refuseNow(get(id))
    db.prepare(`UPDATE entry SET brainstorm = ? WHERE id = ?`).run(text, id)
  }

  function trashEntries(ids: number[]): void {
    const stamp = sqlTime(clock())
    const mark = db.prepare(`UPDATE entry SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`)
    db.transaction(() => {
      for (const id of ids) {
        getOrdinary(id)
        mark.run(stamp, id)
      }
    })()
  }

  function restoreEntries(ids: number[]): void {
    const unmark = db.prepare(`UPDATE entry SET deleted_at = NULL WHERE id = ?`)
    db.transaction(() => ids.forEach((id) => unmark.run(id)))()
  }

  function deleteEntries(ids: number[]): void {
    // ON DELETE CASCADE removes the revision rows, so the sweep frees every
    // file only these entries and their revisions named.
    const remove = db.prepare(`DELETE FROM entry WHERE id = ?`)
    db.transaction(() => {
      for (const id of ids) {
        // A missing id deletes nothing, as before; the Now page is refused.
        refuseNow(get(id))
        remove.run(id)
      }
    })()
    sweepAfterCommit()
  }

  function purgeTrash(): number {
    const cutoff = sqlTime(new Date(clock().getTime() - TRASH_KEEP_MS))
    const removed = db
      .prepare(`DELETE FROM entry WHERE deleted_at IS NOT NULL AND deleted_at < ?`)
      .run(cutoff).changes
    if (removed > 0) sweepAfterCommit()
    return removed
  }

  function duplicate(id: number): Entry {
    const source = getOrdinary(id)
    const stamp = sqlTime(clock())
    const result = db
      .prepare(
        `INSERT INTO entry (folder_id, title, body, brainstorm, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(source.folderId, `${source.title || 'Untitled'} copy`, source.body, source.brainstorm, stamp, stamp)
    return getExisting(Number(result.lastInsertRowid))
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
           AND entry.${ORDINARY}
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

  function getThought(id: number): Thought | null {
    const row = db
      .prepare(`SELECT id, text, created_at AS createdAt FROM thought WHERE id = ?`)
      .get(id) as Thought | undefined
    return row ?? null
  }

  function getExistingThought(id: number): Thought {
    const thought = getThought(id)
    if (!thought) throw new Error('Thought not found')
    return thought
  }

  function thoughtText(text: string): string {
    const trimmed = text.trim()
    if (!trimmed) throw new Error('A thought needs text')
    return trimmed
  }

  function createThought(text: string): Thought {
    const result = db.prepare(`INSERT INTO thought (text) VALUES (?)`).run(thoughtText(text))
    return getExistingThought(Number(result.lastInsertRowid))
  }

  function updateThought(id: number, text: string): Thought {
    const trimmed = thoughtText(text)
    getExistingThought(id)
    db.prepare(`UPDATE thought SET text = ? WHERE id = ?`).run(trimmed, id)
    // The edit may have removed the last reference to a media file.
    sweepAfterCommit()
    return getExistingThought(id)
  }

  function deleteThoughts(ids: number[]): void {
    const remove = db.prepare(`DELETE FROM thought WHERE id = ?`)
    db.transaction(() => ids.forEach((id) => remove.run(id)))()
    sweepAfterCommit()
  }

  function promoteThought(id: number, folderId: number | null): Entry {
    const entryId = db.transaction(() => {
      const { title, body } = splitThought(getExistingThought(id).text)
      const stamp = sqlTime(clock())
      const result = db
        .prepare(
          `INSERT INTO entry (folder_id, title, body, brainstorm, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?)`
        )
        .run(folderId, title, body, stamp, stamp)
      db.prepare(`DELETE FROM thought WHERE id = ?`).run(id)
      return Number(result.lastInsertRowid)
    })()
    return getExisting(entryId)
  }

  function countThoughts(): number {
    return (db.prepare(`SELECT COUNT(*) AS n FROM thought`).get() as { n: number }).n
  }

  function findNow(): Entry | null {
    const row = db.prepare(`SELECT ${ENTRY_COLUMNS} FROM entry WHERE kind = 'now'`).get() as
      | EntryRow
      | undefined
    return row ? toEntry(row) : null
  }

  function openNow(): Entry {
    const id = db.transaction(() => {
      const existing = findNow()
      if (existing) return existing.id
      const stamp = sqlTime(clock())
      const result = db
        .prepare(
          `INSERT INTO entry (folder_id, title, body, brainstorm, created_at, updated_at, kind)
           VALUES (NULL, ?, '', NULL, ?, ?, 'now')`
        )
        .run(NOW_TITLE, stamp, stamp)
      return Number(result.lastInsertRowid)
    })()
    return getExisting(id)
  }

  function resetNow(name: string): Entry {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('A reset needs a name')
    const id = db.transaction(() => {
      const page = openNow()
      if (!page.body.trim()) throw new Error('The Now page is already empty')
      // End the session first, so the text from its start is kept too.
      history.endSession(page.id)
      history.snapshot(getExisting(page.id), 'checkpoint', trimmed)
      writeContent(page.id, { title: NOW_TITLE, body: '', brainstorm: page.brainstorm })
      return page.id
    })()
    sweepAfterCommit()
    return getExisting(id)
  }

  return {
    list,
    search,
    listTrashed,
    get,
    create,
    update,
    updateContent,
    endSession: history.endSession,
    endIdleSessions: history.endIdleSessions,
    endAllSessions: history.endAllSessions,
    createCheckpoint,
    pruneSnapshots,
    updateBrainstorm,
    moveToFolder,
    moveEntries,
    trash: (id) => trashEntries([id]),
    trashEntries,
    restore: (id) => restoreEntries([id]),
    restoreEntries,
    // `delete` is a reserved word, so the function cannot share its name.
    delete: (id) => deleteEntries([id]),
    deleteEntries,
    purgeTrash,
    duplicate,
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
    updateThought,
    deleteThoughts,
    countThoughts,
    promoteThought,
    openNow,
    resetNow
  }
}
