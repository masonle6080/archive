import { describe, expect, it } from 'vitest'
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
