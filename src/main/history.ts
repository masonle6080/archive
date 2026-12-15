import type Database from 'better-sqlite3'
import type { Entry, Revision } from '../shared/types'

// An entry's history: editing sessions, auto snapshots, checkpoints, and
// pruning. No Electron here; the clock is injected so tests control time.
//
// Saves write the entry only. Snapshots follow the session rule:
//
// - The first save of an entry starts an editing session. The session keeps
//   the title and body as they were before that save.
// - The session ends when the user leaves the entry (endSession), after
//   10 minutes with no save (the next save, or endIdleSessions, ends it), or
//   when the app quits (endAllSessions; the app also runs it at launch to end
//   a session that a crash left open).
// - At the end, when the title or body differs from the start, one `auto`
//   snapshot stores the content from the session START, dated when the
//   session started. So each snapshot is "the entry as it was at this time",
//   and restoring the newest one undoes the last session. The end state needs
//   no snapshot: it is the entry itself, or the next session's start.
// - An empty entry (no title, no body) is never snapshotted: there is
//   nothing to go back to. Nor is an empty Now page: its title is fixed.
//
// The session lives in the edit_session table, not in memory, so a crash
// loses no history: the next launch ends it.

export const SESSION_IDLE_MS = 10 * 60 * 1000
export const PRUNE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

/** The current time; injected so tests control it. */
export type Clock = () => Date

/** A Date as a SQLite `datetime('now')` string: UTC, `YYYY-MM-DD HH:MM:SS`. */
export function sqlTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

function parseSqlTime(value: string): Date {
  return new Date(value.replace(' ', 'T') + 'Z')
}

/** The local calendar day of a date, for "one per day". */
function localDay(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

interface SessionRow {
  entry_id: number
  title: string
  body: string
  started_at: string
  last_edit_at: string
}

type TitleBody = { title: string; body: string }

function sameText(a: TitleBody, b: TitleBody): boolean {
  return a.title === b.title && a.body === b.body
}

export interface History {
  /**
   * Records a save of `current` content (before the write): starts a
   * session, or continues one, ending it first when it has been idle for
   * 10 minutes. Call inside the save's transaction.
   */
  noteSave(current: Entry): void
  endSession(entryId: number): void
  endIdleSessions(): void
  endAllSessions(): void
  /** Inserts a revision of the entry's current content. */
  snapshot(entry: Entry, kind: Revision['kind'], name: string | null): number
  pruneSnapshots(): number
}

export function createHistory(
  db: Database.Database,
  clock: Clock,
  getEntry: (id: number) => Entry | null
): History {
  function insertRevision(
    entryId: number,
    kind: Revision['kind'],
    name: string | null,
    content: TitleBody & { brainstorm: string | null },
    createdAt: string
  ): number {
    const result = db
      .prepare(
        `INSERT INTO revision (entry_id, kind, name, title, body, brainstorm, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(entryId, kind, name, content.title, content.body, content.brainstorm, createdAt)
    return Number(result.lastInsertRowid)
  }

  function sessionOf(entryId: number): SessionRow | undefined {
    return db.prepare(`SELECT * FROM edit_session WHERE entry_id = ?`).get(entryId) as
      | SessionRow
      | undefined
  }

  // Ends a session: deletes it, and snapshots its start content when the
  // entry's title or body changed since.
  function finish(session: SessionRow): void {
    db.prepare(`DELETE FROM edit_session WHERE entry_id = ?`).run(session.entry_id)
    const current = getEntry(session.entry_id)
    if (!current || sameText(current, session)) return
    if (!session.body && (!session.title || current.kind === 'now')) return
    insertRevision(
      session.entry_id,
      'auto',
      null,
      { title: session.title, body: session.body, brainstorm: current.brainstorm },
      session.started_at
    )
  }

  function isIdle(session: SessionRow, now: Date): boolean {
    return now.getTime() - parseSqlTime(session.last_edit_at).getTime() >= SESSION_IDLE_MS
  }

  function noteSave(current: Entry): void {
    const now = clock()
    let session = sessionOf(current.id)
    if (session && isIdle(session, now)) {
      finish(session)
      session = undefined
    }
    if (session) {
      db.prepare(`UPDATE edit_session SET last_edit_at = ? WHERE entry_id = ?`).run(
        sqlTime(now),
        current.id
      )
    } else {
      db.prepare(
        `INSERT INTO edit_session (entry_id, title, body, started_at, last_edit_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(current.id, current.title, current.body, sqlTime(now), sqlTime(now))
    }
  }

  function endSession(entryId: number): void {
    db.transaction(() => {
      const session = sessionOf(entryId)
      if (session) finish(session)
    })()
  }

  function endSessionsWhere(keep: (session: SessionRow) => boolean): void {
    db.transaction(() => {
      const sessions = db.prepare(`SELECT * FROM edit_session`).all() as SessionRow[]
      for (const session of sessions) if (!keep(session)) finish(session)
    })()
  }

  function endIdleSessions(): void {
    const now = clock()
    endSessionsWhere((session) => !isIdle(session, now))
  }

  function endAllSessions(): void {
    endSessionsWhere(() => false)
  }

  function snapshot(entry: Entry, kind: Revision['kind'], name: string | null): number {
    return insertRevision(entry.id, kind, name, entry, sqlTime(clock()))
  }

  // `auto` snapshots older than 30 days keep only the last one of each local
  // calendar day, per entry. "Older" is strict: a snapshot exactly 30 days
  // old stays as it is. Checkpoints are never pruned.
  function pruneSnapshots(): number {
    const cutoff = sqlTime(new Date(clock().getTime() - PRUNE_AFTER_MS))
    const old = db
      .prepare(
        `SELECT id, entry_id, created_at FROM revision
         WHERE kind = 'auto' AND created_at < ?
         ORDER BY entry_id, created_at DESC, id DESC`
      )
      .all(cutoff) as { id: number; entry_id: number; created_at: string }[]
    const seen = new Set<string>()
    const doomed: number[] = []
    for (const row of old) {
      const key = `${row.entry_id}:${localDay(parseSqlTime(row.created_at))}`
      if (seen.has(key)) doomed.push(row.id)
      else seen.add(key)
    }
    const remove = db.prepare(`DELETE FROM revision WHERE id = ?`)
    db.transaction(() => doomed.forEach((id) => remove.run(id)))()
    return doomed.length
  }

  return { noteSave, endSession, endIdleSessions, endAllSessions, snapshot, pruneSnapshots }
}
