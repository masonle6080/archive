import type Database from 'better-sqlite3'

// The archive schema and its versions. `PRAGMA user_version` holds the
// version of the schema in the file:
//
// - 0: a new, empty database, or the legacy blog schema (post, tag, post_tag,
//   media, post_revision), whose columns earlier versions added ad hoc.
// - 1: entries in folders, media inline in the body, trash, revision kinds,
//   and thoughts.
// - 2: open editing sessions (edit_session), so a session survives a crash.
// - 3: entry.journal_date, the local day (YYYY-MM-DD) of a Today entry.
// - 4: entry.kind ('entry', or 'now' for the one Now page); Today and its
//   journal_date are gone.
//
// `upgradeSchema` brings any database to the current version.

export const SCHEMA_VERSION = 4

const SCHEMA_V1 = `
CREATE TABLE folder (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  -- Legacy category data, kept so the migration loses nothing. Unused.
  description TEXT,
  favorite    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE entry (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id  INTEGER REFERENCES folder(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  brainstorm TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE revision (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id   INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'checkpoint')),
  name       TEXT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  brainstorm TEXT,
  -- Legacy: the category names (JSON) of a pre-folder revision. Unused.
  categories TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE thought (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_entry_folder_id ON entry(folder_id);
CREATE INDEX idx_revision_entry_id ON revision(entry_id, created_at DESC);
`

// An editing session that has not ended: the entry's title and body as they
// were when the session started, and when the user last saved. At most one
// per entry. See history.ts.
const SCHEMA_V2 = `
CREATE TABLE edit_session (
  entry_id     INTEGER PRIMARY KEY REFERENCES entry(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  started_at   TEXT NOT NULL,
  last_edit_at TEXT NOT NULL
);
`

// The local day (YYYY-MM-DD) that Today made the entry for; null for every
// other entry. Only Today sets it: existing entries are not matched by title.
// Not unique: a trashed journal entry keeps its date, and a restore may put
// two entries on one day. Today then takes the newest.
const SCHEMA_V3 = `
ALTER TABLE entry ADD COLUMN journal_date TEXT;
CREATE INDEX idx_entry_journal_date ON entry(journal_date);
`

// Today is gone, so journal_date goes; its entries stay where they are, as
// ordinary entries. `kind` marks the one Now page (see entry-store.ts): the
// partial unique index allows at most one.
const SCHEMA_V4 = `
DROP INDEX idx_entry_journal_date;
ALTER TABLE entry DROP COLUMN journal_date;
ALTER TABLE entry ADD COLUMN kind TEXT NOT NULL DEFAULT 'entry' CHECK (kind IN ('entry', 'now'));
CREATE UNIQUE INDEX idx_entry_now ON entry(kind) WHERE kind = 'now';
`

// The steps from each version to the next. Step i takes version i to i + 1.
const STEPS: Record<number, string> = { 1: SCHEMA_V2, 2: SCHEMA_V3, 3: SCHEMA_V4 }

function upgradeFrom(db: Database.Database, version: number): void {
  for (let v = version; v < SCHEMA_VERSION; v++) db.exec(STEPS[v])
}

export interface UpgradeOptions {
  /** Called before a migration of existing data runs, outside any transaction. */
  backup(): void
}

function tableExists(db: Database.Database, name: string): boolean {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name)
}

function columnNames(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
}

// Brings the database to SCHEMA_VERSION. A new database gets the current
// schema directly. An existing database (legacy or an older version) is
// backed up, then migrated in one transaction: a failure at any step rolls
// back every change.
export function upgradeSchema(db: Database.Database, { backup }: UpgradeOptions): void {
  const version = db.pragma('user_version', { simple: true }) as number
  if (version >= SCHEMA_VERSION) return

  if (version >= 1) {
    // Some steps drop columns (version 4 drops journal_date).
    backup()
    db.transaction(() => {
      upgradeFrom(db, version)
      db.pragma(`user_version = ${SCHEMA_VERSION}`)
    })()
    return
  }

  if (!tableExists(db, 'post')) {
    db.transaction(() => {
      db.exec(SCHEMA_V1)
      upgradeFrom(db, 1)
      db.pragma(`user_version = ${SCHEMA_VERSION}`)
    })()
    return
  }

  backup()

  // The table rebuild needs foreign keys off, and SQLite ignores this pragma
  // inside a transaction. foreign_key_check below re-checks every key.
  db.pragma('foreign_keys = OFF')
  try {
    db.transaction(() => {
      addLegacyColumns(db)
      migrateLegacyToV1(db)
      upgradeFrom(db, 1)
      const violations = db.pragma('foreign_key_check') as unknown[]
      if (violations.length > 0) {
        throw new Error(
          `Migration stopped: ${violations.length} foreign key violation(s): ${JSON.stringify(violations)}`
        )
      }
      db.pragma(`user_version = ${SCHEMA_VERSION}`)
    })()
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

// Earlier versions added these columns ad hoc. A legacy file from before
// them still migrates, because the migration reads them all.
function addLegacyColumns(db: Database.Database): void {
  const post = columnNames(db, 'post')
  if (!post.includes('brainstorm')) db.exec(`ALTER TABLE post ADD COLUMN brainstorm TEXT`)
  if (!post.includes('cover_image_caption')) {
    db.exec(`ALTER TABLE post ADD COLUMN cover_image_caption TEXT`)
  }

  const revision = columnNames(db, 'post_revision')
  if (!revision.includes('cover_image_caption')) {
    db.exec(`ALTER TABLE post_revision ADD COLUMN cover_image_caption TEXT`)
  }

  const tag = columnNames(db, 'tag')
  if (!tag.includes('sort_order')) {
    db.exec(`ALTER TABLE tag ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`)
    db.exec(`UPDATE tag SET sort_order = id WHERE sort_order = 0`)
  }
  if (!tag.includes('description')) db.exec(`ALTER TABLE tag ADD COLUMN description TEXT`)
  if (!tag.includes('favorite')) {
    db.exec(`ALTER TABLE tag ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0`)
  }
}

interface LegacyMedia {
  type: 'image' | 'video'
  file_path: string
  alt_text: string | null
}

/** Escapes text for Markdown image alt text: one line, brackets escaped. */
function markdownAlt(text: string | null): string {
  return (text ?? '').replace(/\s*\n\s*/g, ' ').replace(/([\\[\]])/g, '\\$1')
}

function htmlAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/** The Markdown for one media file, as the editor stores it. */
function mediaMarkdown(type: 'image' | 'video', fileName: string, alt: string | null): string {
  if (type === 'video') {
    const title = alt?.trim() ? ` title="${htmlAttribute(alt.trim())}"` : ''
    return `<video src="archive-media://${fileName}"${title}></video>`
  }
  return `![${markdownAlt(alt)}](archive-media://${fileName})`
}

/** Puts the cover image, then the gallery, at the top of a body. */
function bodyWithMedia(
  body: string,
  cover: { path: string | null; caption: string | null },
  gallery: LegacyMedia[]
): string {
  const blocks: string[] = []
  if (cover.path) blocks.push(mediaMarkdown('image', cover.path, cover.caption))
  for (const m of gallery) blocks.push(mediaMarkdown(m.type, m.file_path, m.alt_text))
  if (body) blocks.push(body)
  return blocks.join('\n\n')
}

/**
 * The excerpt leaves the model. Real excerpts are all empty, so the
 * migration refuses, rather than drops, any excerpt that has text.
 */
function refuseExcerpts(db: Database.Database, table: 'post' | 'post_revision'): void {
  const rows = db
    .prepare(`SELECT id FROM ${table} WHERE TRIM(COALESCE(excerpt, '')) != '' ORDER BY id`)
    .all() as { id: number }[]
  if (rows.length > 0) {
    throw new Error(
      `Migration stopped: ${table} rows ${rows.map((r) => r.id).join(', ')} have an excerpt, ` +
        `which the new model has no place for. Move the excerpt into the body first.`
    )
  }
}

function migrateLegacyToV1(db: Database.Database): void {
  db.exec(SCHEMA_V1)

  // Categories become folders, with the same ids and order.
  db.exec(
    `INSERT INTO folder (id, name, sort_order, description, favorite)
     SELECT id, name, sort_order, description, favorite FROM tag`
  )

  const galleryFor = db.prepare(
    `SELECT type, file_path, alt_text FROM media WHERE post_id = ? ORDER BY "order" ASC, id ASC`
  )
  const gallery = (entryId: number): LegacyMedia[] => galleryFor.all(entryId) as LegacyMedia[]

  // Entries: the first category in sidebar order becomes the folder, and the
  // cover and gallery move into the body.
  refuseExcerpts(db, 'post')
  const posts = db
    .prepare(
      `SELECT post.id, title, body, cover_image_path, cover_image_caption, brainstorm,
              created_at, updated_at,
              (SELECT tag.id FROM post_tag JOIN tag ON tag.id = post_tag.tag_id
               WHERE post_tag.post_id = post.id
               ORDER BY tag.sort_order ASC, tag.id ASC LIMIT 1) AS folder_id
       FROM post ORDER BY post.id`
    )
    .all() as {
    id: number
    title: string
    body: string
    cover_image_path: string | null
    cover_image_caption: string | null
    brainstorm: string | null
    created_at: string
    updated_at: string
    folder_id: number | null
  }[]
  const insertEntry = db.prepare(
    `INSERT INTO entry (id, folder_id, title, body, brainstorm, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  for (const p of posts) {
    const body = bodyWithMedia(
      p.body,
      { path: p.cover_image_path, caption: p.cover_image_caption },
      gallery(p.id)
    )
    insertEntry.run(p.id, p.folder_id, p.title, body, p.brainstorm, p.created_at, p.updated_at)
  }

  // Revisions: each keeps its own cover. Gallery media were never part of a
  // revision, and a revert kept the entry's gallery, so each revision body
  // gets the entry's gallery too. A restore then gives what a revert gave.
  refuseExcerpts(db, 'post_revision')
  const revisions = db
    .prepare(
      `SELECT id, post_id, title, body, cover_image_path, cover_image_caption, brainstorm,
              categories, created_at
       FROM post_revision ORDER BY id`
    )
    .all() as {
    id: number
    post_id: number
    title: string
    body: string
    cover_image_path: string | null
    cover_image_caption: string | null
    brainstorm: string | null
    categories: string
    created_at: string
  }[]
  const insertRevision = db.prepare(
    `INSERT INTO revision (id, entry_id, kind, name, title, body, brainstorm, categories, created_at)
     VALUES (?, ?, 'auto', NULL, ?, ?, ?, ?, ?)`
  )
  for (const r of revisions) {
    const body = bodyWithMedia(
      r.body,
      { path: r.cover_image_path, caption: r.cover_image_caption },
      gallery(r.post_id)
    )
    insertRevision.run(r.id, r.post_id, r.title, body, r.brainstorm, r.categories, r.created_at)
  }

  db.exec(`
    DROP TABLE media;
    DROP TABLE post_tag;
    DROP TABLE post_revision;
    DROP TABLE post;
    DROP TABLE tag;
  `)
}
