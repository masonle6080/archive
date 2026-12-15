import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'better-sqlite3'
import { openArchive, type Archive } from './archive'

// The one-time migration from the legacy blog schema (post, tag, post_tag,
// media, post_revision) to entries, folders, inline media, revisions with a
// kind, and thoughts. Each test builds a legacy database file that copies the
// shape of the real data, then opens it through the archive seam.

// The legacy schema exactly as the real blog.db has it, including the
// columns that earlier versions added with ALTER TABLE.
const LEGACY_SCHEMA = `
CREATE TABLE post (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  excerpt       TEXT,
  body          TEXT NOT NULL DEFAULT '',
  cover_image_path TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at  TEXT,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
, brainstorm TEXT, cover_image_caption TEXT);
CREATE TABLE media (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id    INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('image', 'video')),
  file_path  TEXT NOT NULL,
  alt_text   TEXT,
  "order"    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE tag (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
, sort_order INTEGER NOT NULL DEFAULT 0, description TEXT, favorite INTEGER NOT NULL DEFAULT 0);
CREATE TABLE post_tag (
  post_id INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);
CREATE INDEX idx_media_post_id ON media(post_id);
CREATE INDEX idx_post_status_published_at ON post(status, published_at);
CREATE TABLE post_revision (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id          INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  excerpt          TEXT,
  body             TEXT NOT NULL,
  cover_image_path TEXT,
  brainstorm       TEXT,
  categories       TEXT NOT NULL DEFAULT '[]',
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
, cover_image_caption TEXT);
CREATE INDEX idx_post_revision_post_id ON post_revision(post_id, created_at DESC);
`

// The real data shape: folder sort order differs from id order, one entry
// has three categories, one has none, one has a cover with a caption and a
// gallery with an image and a video (stored out of order), one has only a
// cover and an empty body, and revisions include a cover the entry no
// longer has.
const LEGACY_DATA = `
INSERT INTO tag (id, name, slug, sort_order, description, favorite) VALUES
  (6, 'Life', 'life', 2, 'About living', 1),
  (8, 'Love', 'love', 0, NULL, 0),
  (9, 'Books', 'books', 1, 'Reading list', 0);

INSERT INTO post (id, slug, title, excerpt, body, cover_image_path, cover_image_caption,
                  status, published_at, created_at, updated_at, brainstorm) VALUES
  (11, 'loose', 'Loose', NULL, 'No folder for me.', NULL, NULL,
   'published', '2025-01-02T09:00:00.000Z', '2025-01-02 09:00:00', '2025-01-03 09:00:00', 'a plan'),
  (16, 'camden', 'Camden', '', 'We walked.', 'cover.jpeg', 'Camden! When I had covid...',
   'published', '2025-02-01T10:00:00.000Z', '2025-02-01 10:00:00', '2025-02-05 10:00:00', 'ideas'),
  (20, 'cover-only', 'Cover only', NULL, '', 'lonely.jpeg', NULL,
   'published', '2025-03-01T10:00:00.000Z', '2025-03-01 10:00:00', '2025-03-01 10:00:00', NULL),
  (39, 'three-ways', 'Three ways', NULL, 'Many folders.', NULL, NULL,
   'published', '2025-04-01T10:00:00.000Z', '2025-04-01 10:00:00', '2025-04-01 11:00:00', NULL);

INSERT INTO post_tag (post_id, tag_id) VALUES (16, 6), (20, 9), (39, 6), (39, 8), (39, 9);

INSERT INTO media (id, post_id, type, file_path, alt_text, "order") VALUES
  (1, 16, 'video', 'clip.mp4', NULL, 1),
  (2, 16, 'image', 'photo.jpeg', 'A [bright] day', 0);

INSERT INTO post_revision (id, post_id, title, excerpt, body, cover_image_path,
                           cover_image_caption, brainstorm, categories, created_at) VALUES
  (100, 16, 'Camden draft', NULL, 'Draft text.', 'old-cover.jpeg', NULL, 'old ideas',
   '["Life"]', '2025-02-02 10:00:00'),
  (101, 16, 'Camden', '', 'Second draft.', 'cover.jpeg', 'Camden! When I had covid...', 'ideas',
   '["Life"]', '2025-02-03 10:00:00'),
  (102, 39, 'Three ways', NULL, 'v1', NULL, NULL, NULL, '["Life","Love","Books"]',
   '2025-04-01 10:30:00');
`

/** Every file the legacy data names, plus one file nothing names. */
const NAMED_FILES = ['cover.jpeg', 'lonely.jpeg', 'old-cover.jpeg', 'photo.jpeg', 'clip.mp4']
const STRAY_FILE = 'stray.jpeg'

let workDir = ''
let dbPath = ''
let mediaDir = ''
let archive: Archive | null = null

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'archive-migration-'))
  dbPath = join(workDir, 'blog.db')
  mediaDir = join(workDir, 'media')
  mkdirSync(mediaDir)
  for (const name of [...NAMED_FILES, STRAY_FILE]) writeFileSync(join(mediaDir, name), name)
})

afterEach(() => {
  archive?.close()
  archive = null
  rmSync(workDir, { recursive: true, force: true })
})

/** Writes a legacy database file, with optional extra SQL after the data. */
function writeLegacyDb(extraSql = ''): void {
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.exec(LEGACY_SCHEMA)
  db.exec(LEGACY_DATA)
  db.exec(extraSql)
  db.close()
}

function open(): Archive {
  archive?.close()
  archive = openArchive({ db: dbPath, mediaDir })
  return archive
}

function close(): void {
  archive?.close()
  archive = null
}

/** The full contents of the database file: schema, every row, and version. */
function dump(path = dbPath): string {
  const db = new Database(path, { readonly: true })
  try {
    const objects = db
      .prepare(`SELECT type, name, sql FROM sqlite_master ORDER BY type, name`)
      .all() as { type: string; name: string; sql: string | null }[]
    const rows = objects
      .filter((o) => o.type === 'table')
      .map((o) => [o.name, db.prepare(`SELECT * FROM "${o.name}" ORDER BY rowid`).all()])
    return JSON.stringify({
      version: db.pragma('user_version', { simple: true }),
      objects,
      rows
    })
  } finally {
    db.close()
  }
}

/** Reads raw rows from the database file, outside the archive API. */
function query<T>(sql: string): T[] {
  const db = new Database(dbPath, { readonly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

function backups(): string[] {
  return readdirSync(workDir).filter((name) => /^blog\.db\.pre-migration-.+\.bak$/.test(name))
}

const CAMDEN_MEDIA = [
  '![Camden! When I had covid...](archive-media://cover.jpeg)',
  '![A \\[bright\\] day](archive-media://photo.jpeg)',
  '<video src="archive-media://clip.mp4"></video>'
].join('\n\n')

const CAMDEN_GALLERY = [
  '![A \\[bright\\] day](archive-media://photo.jpeg)',
  '<video src="archive-media://clip.mp4"></video>'
].join('\n\n')

describe('legacy migration', () => {
  it('keeps every entry with its text, dates, and brainstorm', () => {
    writeLegacyDb()

    const { entries } = open()

    expect(entries.list(null).map((e) => e.id).sort()).toEqual([11, 16, 20, 39])
    expect(entries.get(11)).toEqual({
      id: 11,
      title: 'Loose',
      body: 'No folder for me.',
      brainstorm: 'a plan',
      folderId: null,
      createdAt: '2025-01-02 09:00:00',
      updatedAt: '2025-01-03 09:00:00',
      deletedAt: null,
      kind: 'entry'
    })
    expect(entries.get(39)).toMatchObject({ body: 'Many folders.', brainstorm: null })
  })

  it('turns categories into folders, and files each entry in at most one folder', () => {
    writeLegacyDb()

    const { entries } = open()

    expect(entries.listFolders()).toEqual([
      { id: 8, name: 'Love', count: 1 },
      { id: 9, name: 'Books', count: 1 },
      { id: 6, name: 'Life', count: 1 }
    ])
    // Three categories: the first in sidebar order (sort_order) wins.
    expect(entries.get(39)?.folderId).toBe(8)
    expect(entries.get(16)?.folderId).toBe(6)
    expect(entries.get(20)?.folderId).toBe(9)
    expect(entries.get(11)?.folderId).toBeNull()
  })

  it('writes the cover and the gallery, in order, into the top of the body', () => {
    writeLegacyDb()

    const { entries } = open()

    expect(entries.get(16)?.body).toBe(`${CAMDEN_MEDIA}\n\nWe walked.`)
    expect(entries.get(20)?.body).toBe('![](archive-media://lonely.jpeg)')
  })

  it('keeps every revision as auto, with its own cover and the entry gallery in the body', () => {
    writeLegacyDb()

    const { entries } = open()

    expect(entries.listRevisions(16)).toEqual([
      { id: 101, createdAt: '2025-02-03 10:00:00', kind: 'auto', name: null, title: 'Camden' },
      { id: 100, createdAt: '2025-02-02 10:00:00', kind: 'auto', name: null, title: 'Camden draft' }
    ])
    expect(entries.getRevision(16, 100)).toMatchObject({
      body: `![](archive-media://old-cover.jpeg)\n\n${CAMDEN_GALLERY}\n\nDraft text.`,
      brainstorm: 'old ideas'
    })
    expect(entries.getRevision(16, 101)?.body).toBe(`${CAMDEN_MEDIA}\n\nSecond draft.`)
    expect(entries.getRevision(39, 102)).toMatchObject({ kind: 'auto', body: 'v1' })
  })

  it('keeps every file the old schema named, and frees only the unnamed one', () => {
    writeLegacyDb()

    open()

    for (const name of NAMED_FILES) expect(existsSync(join(mediaDir, name))).toBe(true)
    expect(existsSync(join(mediaDir, STRAY_FILE))).toBe(false)
  })

  it('keeps the unused legacy data columns: folder description and favorite, revision categories', () => {
    writeLegacyDb()
    open()
    close()

    expect(query(`SELECT id, description, favorite FROM folder ORDER BY id`)).toEqual([
      { id: 6, description: 'About living', favorite: 1 },
      { id: 8, description: null, favorite: 0 },
      { id: 9, description: 'Reading list', favorite: 0 }
    ])
    expect(query(`SELECT id, categories FROM revision ORDER BY id`)).toEqual([
      { id: 100, categories: '["Life"]' },
      { id: 101, categories: '["Life"]' },
      { id: 102, categories: '["Life","Love","Books"]' }
    ])
  })

  it('drops the legacy tables and starts with no thoughts', () => {
    writeLegacyDb()
    open()
    close()

    const tables = query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'sqlite_sequence' ORDER BY name`
    ).map((t) => t.name)
    expect(tables).toEqual(['edit_session', 'entry', 'folder', 'revision', 'thought'])
    expect(query(`SELECT * FROM thought`)).toEqual([])
  })

  it('new rows get ids after the migrated ones', () => {
    writeLegacyDb()

    const { entries } = open()
    const created = entries.create({ title: 'New', body: '', brainstorm: null, folderId: null })
    entries.createCheckpoint(16, 'After the migration')

    expect(created.id).toBe(40)
    expect(entries.listRevisions(16)[0].id).toBe(103)
  })
})

describe('legacy migration backup', () => {
  it('copies the legacy database beside it before the migration runs', () => {
    writeLegacyDb()
    const before = dump()

    open()

    expect(backups()).toHaveLength(1)
    expect(dump(join(workDir, backups()[0]))).toBe(before)
  })

  it('makes no backup for a new database', () => {
    open()
    close()
    open()

    expect(backups()).toEqual([])
  })

  it('migrates a legacy in-memory database without a backup', () => {
    const db = new Database(':memory:')
    db.exec(LEGACY_SCHEMA)
    db.exec(LEGACY_DATA)

    archive = openArchive({ db, mediaDir })

    expect(archive.entries.list(null)).toHaveLength(4)
    expect(readdirSync(workDir).sort()).toEqual(['media'])
  })
})

describe('legacy migration runs once', () => {
  it('a second open changes nothing and makes no second backup', () => {
    writeLegacyDb()
    open()
    close()
    const afterFirst = dump()

    open()
    close()

    expect(dump()).toBe(afterFirst)
    expect(backups()).toHaveLength(1)
  })
})

describe('legacy migration failure', () => {
  it('refuses to drop a non-empty entry excerpt, and leaves the database unchanged', () => {
    writeLegacyDb(`UPDATE post SET excerpt = 'A summary' WHERE id = 39`)
    const before = dump()

    expect(() => open()).toThrow(/excerpt/)

    expect(dump()).toBe(before)
  })

  it('a failure partway, after folders and entries are written, leaves the database unchanged', () => {
    // Revisions are migrated after folders and entries, so a revision with an
    // excerpt fails the migration partway through.
    writeLegacyDb(`UPDATE post_revision SET excerpt = 'A summary' WHERE id = 102`)
    const before = dump()

    expect(() => open()).toThrow(/excerpt/)

    expect(dump()).toBe(before)
    for (const name of [...NAMED_FILES, STRAY_FILE]) expect(existsSync(join(mediaDir, name))).toBe(true)
  })

  it('a failure at the last step, after the legacy tables are dropped, leaves the database unchanged', () => {
    // A revision whose entry is gone fails the final foreign key check.
    writeLegacyDb(
      `PRAGMA foreign_keys = OFF;
       INSERT INTO post_revision (id, post_id, title, body) VALUES (200, 999, 'Orphan', 'lost');`
    )
    const before = dump()

    expect(() => open()).toThrow(/foreign key/i)

    expect(dump()).toBe(before)
  })
})

// Turns the file back into a version 3 database: no kind, a journal_date.
function downgradeToV3(db: Database.Database): void {
  db.exec(`DROP INDEX idx_entry_now`)
  db.exec(`ALTER TABLE entry DROP COLUMN kind`)
  db.exec(`ALTER TABLE entry ADD COLUMN journal_date TEXT`)
  db.exec(`CREATE INDEX idx_entry_journal_date ON entry(journal_date)`)
  db.pragma('user_version = 3')
}

describe('schema version 1 to current', () => {
  it('adds the edit_session table and keeps every row', () => {
    const first = open()
    const entry = first.entries.create({ title: 'Kept', body: 'Body.', brainstorm: null, folderId: null })
    first.entries.createCheckpoint(entry.id, 'Kept too')
    close()
    // Turn the file back into a version 1 database, by way of version 3.
    const db = new Database(dbPath)
    downgradeToV3(db)
    db.exec(`DROP TABLE edit_session`)
    db.exec(`DROP INDEX idx_entry_journal_date`)
    db.exec(`ALTER TABLE entry DROP COLUMN journal_date`)
    db.pragma('user_version = 1')
    db.close()

    const { entries } = open()

    expect(query<{ v: number }>(`SELECT user_version AS v FROM pragma_user_version`)[0].v).toBe(4)
    expect(entries.get(entry.id)).toMatchObject({ title: 'Kept', body: 'Body.', kind: 'entry' })
    expect(entries.listRevisions(entry.id).map((r) => r.name)).toEqual(['Kept too'])
    entries.updateContent(entry.id, { title: 'Kept', body: 'Changed.' })
    entries.endSession(entry.id)
    expect(entries.listRevisions(entry.id)).toHaveLength(2)
  })
})

describe('schema version 3 to 4', () => {
  // Two journal entries Today made, in the Journal folder, and one other.
  function writeV3(): { journal: number; folder: number; other: number } {
    const first = open()
    const folder = first.entries.createFolder('Journal')
    const journal = first.entries.create({
      title: 'Wednesday, December 9',
      body: 'Dear diary.',
      brainstorm: null,
      folderId: folder.id
    })
    first.entries.createCheckpoint(journal.id, 'Kept')
    const other = first.entries.create({ title: 'Other', body: '', brainstorm: null, folderId: null })
    close()
    const db = new Database(dbPath)
    downgradeToV3(db)
    db.prepare(`UPDATE entry SET journal_date = '2026-12-09' WHERE id = ?`).run(journal.id)
    db.close()
    return { journal: journal.id, folder: folder.id, other: other.id }
  }

  it('drops journal_date, adds kind, and keeps journal entries in the Journal folder', () => {
    const { journal, folder, other } = writeV3()

    const { entries } = open()

    expect(query<{ v: number }>(`SELECT user_version AS v FROM pragma_user_version`)[0].v).toBe(4)
    const columns = query<{ name: string }>(`SELECT name FROM pragma_table_info('entry')`).map((c) => c.name)
    expect(columns).toContain('kind')
    expect(columns).not.toContain('journal_date')
    expect(entries.get(journal)).toMatchObject({
      title: 'Wednesday, December 9',
      body: 'Dear diary.',
      folderId: folder,
      kind: 'entry'
    })
    expect(entries.listRevisions(journal).map((r) => r.name)).toEqual(['Kept'])
    expect(entries.list(folder).map((e) => e.id)).toEqual([journal])
    expect(entries.list(null).map((e) => e.id).sort()).toEqual([journal, other].sort())
  })

  it('backs up the file first', () => {
    writeV3()

    open()

    expect(backups()).toHaveLength(1)
  })

  it('allows only one Now page', () => {
    writeV3()
    open()
    close()

    const db = new Database(dbPath)
    try {
      db.exec(`INSERT INTO entry (title, kind) VALUES ('Now', 'now')`)
      expect(() => db.exec(`INSERT INTO entry (title, kind) VALUES ('Now', 'now')`)).toThrow()
    } finally {
      db.close()
    }
  })
})
