import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { entryInput, useArchiveFixture } from './archive-fixture'
import type { EntryInput } from '../shared/types'

// Entry store behaviour, driven only through the archive seam.

const fx = useArchiveFixture()

/** An entry input with every content field and a folder filled in. */
function fullEntry(overrides: Partial<EntryInput> = {}): EntryInput {
  const folderId =
    fx.archive.entries.listFolders().find((f) => f.name === 'Travel')?.id ??
    fx.archive.entries.createFolder('Travel').id
  return entryInput({ brainstorm: 'ideas', folderId, ...overrides })
}

describe('entry update atomicity', () => {
  it('a failed update leaves no revision and no row change', () => {
    const entry = fx.archive.entries.create(fullEntry())

    expect(() =>
      fx.archive.entries.update(entry.id, fullEntry({ title: 'Changed title', folderId: 9999 }))
    ).toThrow()

    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
    expect(fx.archive.entries.get(entry.id)).toEqual(entry)
  })
})

describe('entry content round-trip', () => {
  it('create then get returns every content field and the folder', () => {
    const created = fx.archive.entries.create(fullEntry())

    expect(fx.archive.entries.get(created.id)).toMatchObject({
      title: 'First light',
      body: 'The sun came up over the ridge.',
      brainstorm: 'ideas',
      folderId: created.folderId,
      deletedAt: null
    })
    expect(created.folderId).not.toBeNull()
  })

  it('lists the entry summary without body or brainstorm', () => {
    fx.archive.entries.create(fullEntry())

    const [summary] = fx.archive.entries.list(null)

    expect(summary).toMatchObject({ title: 'First light', deletedAt: null })
    expect(summary).not.toHaveProperty('body')
    expect(summary).not.toHaveProperty('brainstorm')
  })

  it('lists only the entries of a given folder', () => {
    const inFolder = fx.archive.entries.create(fullEntry())
    fx.archive.entries.create(entryInput({ title: 'Loose' }))

    expect(fx.archive.entries.list(inFolder.folderId).map((e) => e.title)).toEqual(['First light'])
    expect(fx.archive.entries.list(null)).toHaveLength(2)
  })

  it('returns null for a missing entry', () => {
    expect(fx.archive.entries.get(9999)).toBeNull()
  })
})

describe('update on a missing entry', () => {
  it('throws and writes nothing', () => {
    expect(() => fx.archive.entries.update(9999, fullEntry())).toThrow('Entry not found')

    expect(fx.archive.entries.list(null)).toEqual([])
  })
})

describe('revisions on update', () => {
  it('an update with changed content adds exactly one auto revision holding the old content', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.update(entry.id, fullEntry({ title: 'Last light', body: 'Dusk.' }))

    const revisions = fx.archive.entries.listRevisions(entry.id)
    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({ kind: 'auto', name: null, title: 'First light' })
    expect(fx.archive.entries.getRevision(entry.id, revisions[0].id)).toMatchObject({
      kind: 'auto',
      name: null,
      title: 'First light',
      body: 'The sun came up over the ridge.',
      brainstorm: 'ideas'
    })
  })

  it('a folder change alone moves the entry and adds no revision', () => {
    const entry = fx.archive.entries.create(fullEntry())
    const notes = fx.archive.entries.createFolder('Notes')

    const moved = fx.archive.entries.update(entry.id, fullEntry({ folderId: notes.id }))

    expect(moved.folderId).toBe(notes.id)
    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
  })

  it('an update with unchanged content adds no revision', () => {
    const entry = fx.archive.entries.create(fullEntry({ brainstorm: null }))

    fx.archive.entries.update(entry.id, fullEntry({ brainstorm: '' }))

    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
  })

  it('updating the brainstorm adds no revision', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.updateBrainstorm(entry.id, 'new ideas')

    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
    expect(fx.archive.entries.get(entry.id)?.brainstorm).toBe('new ideas')
  })
})

describe('content update (the editor body save)', () => {
  it('changes only the title and body, and keeps a brainstorm and folder set since', () => {
    const entry = fx.archive.entries.create(fullEntry())
    const notes = fx.archive.entries.createFolder('Notes')
    // The brainstorm and folder change elsewhere after the editor loaded the entry.
    fx.archive.entries.updateBrainstorm(entry.id, 'newer ideas')
    fx.archive.entries.moveToFolder(entry.id, notes.id)

    const saved = fx.archive.entries.updateContent(entry.id, { title: 'Last light', body: 'Dusk.' })

    expect(saved).toMatchObject({
      title: 'Last light',
      body: 'Dusk.',
      brainstorm: 'newer ideas',
      folderId: notes.id
    })
    expect(fx.archive.entries.get(entry.id)).toEqual(saved)
  })

  it('adds one auto revision with the old content when the content changed', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.updateContent(entry.id, { title: 'Last light', body: 'Dusk.' })

    const revisions = fx.archive.entries.listRevisions(entry.id)
    expect(revisions).toHaveLength(1)
    expect(fx.archive.entries.getRevision(entry.id, revisions[0].id)).toMatchObject({
      title: 'First light',
      body: 'The sun came up over the ridge.',
      brainstorm: 'ideas'
    })
  })

  it('adds no revision when the title and body are unchanged', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.updateContent(entry.id, { title: entry.title, body: entry.body })

    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
  })

  it('throws for a missing entry', () => {
    expect(() => fx.archive.entries.updateContent(9999, { title: 'x', body: 'y' })).toThrow(
      'Entry not found'
    )
  })
})

describe('brainstorm update', () => {
  it('keeps the title, body, folder, and date modified', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.updateBrainstorm(entry.id, 'new ideas')

    expect(fx.archive.entries.get(entry.id)).toEqual({ ...entry, brainstorm: 'new ideas' })
  })
})

describe('move to folder', () => {
  it('moves the entry between folder lists and counts, and adds no revision', () => {
    const entry = fx.archive.entries.create(fullEntry())
    const travel = entry.folderId as number
    const notes = fx.archive.entries.createFolder('Notes')

    fx.archive.entries.moveToFolder(entry.id, notes.id)

    expect(fx.archive.entries.list(notes.id).map((e) => e.id)).toEqual([entry.id])
    expect(fx.archive.entries.list(travel)).toEqual([])
    const counts = Object.fromEntries(fx.archive.entries.listFolders().map((f) => [f.name, f.count]))
    expect(counts).toEqual({ Travel: 0, Notes: 1 })
    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
  })

  it('keeps the content and brainstorm', () => {
    const entry = fx.archive.entries.create(fullEntry())
    const notes = fx.archive.entries.createFolder('Notes')

    fx.archive.entries.moveToFolder(entry.id, notes.id)

    expect(fx.archive.entries.get(entry.id)).toMatchObject({
      title: entry.title,
      body: entry.body,
      brainstorm: 'ideas',
      folderId: notes.id
    })
  })

  it('takes an entry out of every folder with null', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.moveToFolder(entry.id, null)

    expect(fx.archive.entries.get(entry.id)?.folderId).toBeNull()
    expect(fx.archive.entries.listFolders().every((f) => f.count === 0)).toBe(true)
  })

  it('throws for a missing entry or folder and changes nothing', () => {
    const entry = fx.archive.entries.create(fullEntry())

    expect(() => fx.archive.entries.moveToFolder(9999, entry.folderId)).toThrow('Entry not found')
    expect(() => fx.archive.entries.moveToFolder(entry.id, 9999)).toThrow()
    expect(fx.archive.entries.get(entry.id)).toEqual(entry)
  })
})

describe('revert to revision', () => {
  it('restores content, keeps the folder, and snapshots the pre-revert content', () => {
    const entry = fx.archive.entries.create(fullEntry())
    fx.archive.entries.update(entry.id, fullEntry({ title: 'Last light', body: 'Dusk.' }))
    const [original] = fx.archive.entries.listRevisions(entry.id)

    const reverted = fx.archive.entries.revertToRevision(entry.id, original.id)

    expect(reverted).toMatchObject({
      title: 'First light',
      body: 'The sun came up over the ridge.',
      folderId: entry.folderId
    })
    const revisions = fx.archive.entries.listRevisions(entry.id)
    expect(revisions).toHaveLength(2)
    expect(revisions.map((r) => r.title)).toContain('Last light')
  })

  it('does not snapshot when the current content equals the target', () => {
    const entry = fx.archive.entries.create(fullEntry())
    fx.archive.entries.update(entry.id, fullEntry({ title: 'Last light' }))
    const [original] = fx.archive.entries.listRevisions(entry.id)
    fx.archive.entries.revertToRevision(entry.id, original.id)
    expect(fx.archive.entries.listRevisions(entry.id)).toHaveLength(2)

    fx.archive.entries.revertToRevision(entry.id, original.id)

    expect(fx.archive.entries.listRevisions(entry.id)).toHaveLength(2)
  })

  it('a missing revision changes nothing', () => {
    const entry = fx.archive.entries.create(fullEntry())

    expect(() => fx.archive.entries.revertToRevision(entry.id, 999)).toThrow()

    expect(fx.archive.entries.get(entry.id)).toEqual(entry)
    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
  })
})

describe('trash', () => {
  it('a trashed entry leaves the lists and folder counts, and restore brings it back', () => {
    const entry = fx.archive.entries.create(fullEntry())

    fx.archive.entries.trash(entry.id)

    expect(fx.archive.entries.list(null)).toEqual([])
    expect(fx.archive.entries.list(entry.folderId)).toEqual([])
    expect(fx.archive.entries.listFolders().map((f) => f.count)).toEqual([0])
    expect(fx.archive.entries.get(entry.id)?.deletedAt).not.toBeNull()

    fx.archive.entries.restore(entry.id)

    expect(fx.archive.entries.get(entry.id)?.deletedAt).toBeNull()
    expect(fx.archive.entries.list(null).map((e) => e.id)).toEqual([entry.id])
  })
})

describe('entry delete', () => {
  it('removes the entry and its revisions, and lowers the folder count', () => {
    const entry = fx.archive.entries.create(fullEntry())
    fx.archive.entries.update(entry.id, fullEntry({ title: 'Last light' }))

    fx.archive.entries.delete(entry.id)

    expect(fx.archive.entries.get(entry.id)).toBeNull()
    expect(fx.archive.entries.listRevisions(entry.id)).toEqual([])
    expect(fx.archive.entries.listFolders().map((f) => f.count)).toEqual([0])
  })
})

describe('folders', () => {
  it('create, rename, reorder, and delete give the expected list with counts', () => {
    const entry = fx.archive.entries.create(fullEntry())
    const travel = fx.archive.entries.listFolders()[0]
    const notes = fx.archive.entries.createFolder('  Notes ')
    const ideas = fx.archive.entries.createFolder('Ideas')

    fx.archive.entries.renameFolder(ideas.id, 'Sketches')
    fx.archive.entries.reorderFolders([ideas.id, notes.id, travel.id])

    expect(fx.archive.entries.listFolders()).toEqual([
      { id: ideas.id, name: 'Sketches', count: 0 },
      { id: notes.id, name: 'Notes', count: 0 },
      { id: travel.id, name: 'Travel', count: 1 }
    ])

    fx.archive.entries.deleteFolder(travel.id)

    expect(fx.archive.entries.listFolders().map((f) => f.name)).toEqual(['Sketches', 'Notes'])
    expect(fx.archive.entries.get(entry.id)).toMatchObject({ title: 'First light', folderId: null })
  })

  it('createFolder with an existing name returns that folder', () => {
    const first = fx.archive.entries.createFolder('Travel')

    expect(fx.archive.entries.createFolder('Travel').id).toBe(first.id)
    expect(fx.archive.entries.listFolders()).toHaveLength(1)
  })
})

describe('thoughts', () => {
  it('creates thoughts and lists them newest first', () => {
    fx.archive.entries.createThought('first idea')
    const second = fx.archive.entries.createThought('second idea')

    expect(second).toMatchObject({ text: 'second idea' })
    expect(fx.archive.entries.listThoughts().map((t) => t.text)).toEqual([
      'second idea',
      'first idea'
    ])
  })
})

describe('entry list for the shell', () => {
  // A raw handle lets a test set timestamps; the archive still opens it.
  function withHandle(): Database.Database {
    const db = new Database(':memory:')
    fx.reopen({ db })
    return db
  }

  function setTimes(db: Database.Database, id: number, created: string, updated: string): void {
    db.prepare(`UPDATE entry SET created_at = ?, updated_at = ? WHERE id = ?`).run(created, updated, id)
  }

  it('sorts by date modified by default, newest first', () => {
    const db = withHandle()
    const a = fx.archive.entries.create(entryInput({ title: 'Alpha' }))
    const b = fx.archive.entries.create(entryInput({ title: 'beta' }))
    const c = fx.archive.entries.create(entryInput({ title: 'Gamma' }))
    setTimes(db, a.id, '2026-01-01 10:00:00', '2026-03-01 10:00:00')
    setTimes(db, b.id, '2026-02-01 10:00:00', '2026-01-15 10:00:00')
    setTimes(db, c.id, '2026-03-01 10:00:00', '2026-02-01 10:00:00')

    expect(fx.archive.entries.list(null).map((e) => e.title)).toEqual(['Alpha', 'Gamma', 'beta'])
    expect(fx.archive.entries.list(null, 'modified').map((e) => e.title)).toEqual([
      'Alpha',
      'Gamma',
      'beta'
    ])
  })

  it('sorts by date created, newest first', () => {
    const db = withHandle()
    const a = fx.archive.entries.create(entryInput({ title: 'Alpha' }))
    const b = fx.archive.entries.create(entryInput({ title: 'beta' }))
    setTimes(db, a.id, '2026-01-01 10:00:00', '2026-03-01 10:00:00')
    setTimes(db, b.id, '2026-02-01 10:00:00', '2026-01-15 10:00:00')

    expect(fx.archive.entries.list(null, 'created').map((e) => e.title)).toEqual(['beta', 'Alpha'])
  })

  it('sorts by title A to Z, ignoring case', () => {
    fx.archive.entries.create(entryInput({ title: 'gamma' }))
    fx.archive.entries.create(entryInput({ title: 'Alpha' }))
    fx.archive.entries.create(entryInput({ title: 'beta' }))

    expect(fx.archive.entries.list(null, 'title').map((e) => e.title)).toEqual([
      'Alpha',
      'beta',
      'gamma'
    ])
  })

  it('sorts a folder list the same way', () => {
    const folder = fx.archive.entries.createFolder('Notes')
    fx.archive.entries.create(entryInput({ title: 'b', folderId: folder.id }))
    fx.archive.entries.create(entryInput({ title: 'a', folderId: folder.id }))
    fx.archive.entries.create(entryInput({ title: 'c' }))

    expect(fx.archive.entries.list(folder.id, 'title').map((e) => e.title)).toEqual(['a', 'b'])
  })

  it('gives each summary a one-line preview of the body without Markdown or media', () => {
    fx.archive.entries.create(
      entryInput({
        body: '![cover](archive-media://a.jpg)\n\n<video src="archive-media://b.mp4"></video>\n\n## The **long** walk\n\nSecond line.'
      })
    )

    expect(fx.archive.entries.list(null)[0].preview).toBe('The long walk')
  })

  it('All Entries excludes trashed entries, and Recently Deleted lists only them', () => {
    const db = withHandle()
    const kept = fx.archive.entries.create(entryInput({ title: 'Kept' }))
    const first = fx.archive.entries.create(entryInput({ title: 'Gone first' }))
    const second = fx.archive.entries.create(entryInput({ title: 'Gone second' }))
    fx.archive.entries.trash(first.id)
    fx.archive.entries.trash(second.id)
    db.prepare(`UPDATE entry SET deleted_at = '2026-01-01 10:00:00' WHERE id = ?`).run(first.id)
    db.prepare(`UPDATE entry SET deleted_at = '2026-01-02 10:00:00' WHERE id = ?`).run(second.id)

    expect(fx.archive.entries.list(null).map((e) => e.id)).toEqual([kept.id])
    expect(fx.archive.entries.listTrashed().map((e) => e.title)).toEqual([
      'Gone second',
      'Gone first'
    ])
    expect(fx.archive.entries.listTrashed()[0].preview).toBe('The sun came up over the ridge.')
  })
})

describe('thought count', () => {
  it('counts the thoughts', () => {
    expect(fx.archive.entries.countThoughts()).toBe(0)

    fx.archive.entries.createThought('one')
    fx.archive.entries.createThought('two')

    expect(fx.archive.entries.countThoughts()).toBe(2)
  })
})

describe('folder reorder', () => {
  it('keeps the new order after more folders are added', () => {
    const a = fx.archive.entries.createFolder('A')
    const b = fx.archive.entries.createFolder('B')
    fx.archive.entries.reorderFolders([b.id, a.id])

    fx.archive.entries.createFolder('C')

    expect(fx.archive.entries.listFolders().map((f) => f.name)).toEqual(['B', 'A', 'C'])
  })
})
