import { beforeEach, describe, expect, it } from 'vitest'
import { entryInput, useArchiveFixture } from './archive-fixture'
import { sqlTime } from './history'

// Entry actions: batch move and trash, restore, the 30-day purge, duplicate,
// and the rule that trashed entries show in no list but Recently Deleted.
// Driven through the archive seam with an injected clock.

const fx = useArchiveFixture()

const DAY_MS = 24 * 60 * 60 * 1000
let now = new Date(2026, 11, 9, 8, 30)

beforeEach(() => {
  now = new Date(2026, 11, 9, 8, 30)
  fx.reopen({ clock: () => now, locale: 'en-US' })
})

function entries() {
  return fx.archive.entries
}

function ids(list: { id: number }[]): number[] {
  return list.map((e) => e.id).sort((a, b) => a - b)
}

describe('trash and restore', () => {
  it('dates the trash with the clock', () => {
    const entry = entries().create(entryInput())

    entries().trash(entry.id)

    expect(entries().get(entry.id)?.deletedAt).toBe(sqlTime(now))
  })

  it('trashes several entries in one call, and restore brings them back', () => {
    const a = entries().create(entryInput({ title: 'A' }))
    const b = entries().create(entryInput({ title: 'B' }))
    const c = entries().create(entryInput({ title: 'C' }))

    entries().trashEntries([a.id, b.id])

    expect(ids(entries().list(null))).toEqual([c.id])
    expect(ids(entries().listTrashed())).toEqual([a.id, b.id])

    entries().restoreEntries([a.id, b.id])

    expect(ids(entries().list(null))).toEqual([a.id, b.id, c.id])
    expect(entries().listTrashed()).toEqual([])
  })

  it('a batch trash with a missing entry throws and trashes nothing', () => {
    const a = entries().create(entryInput())

    expect(() => entries().trashEntries([a.id, 9999])).toThrow('Entry not found')
    expect(entries().get(a.id)?.deletedAt).toBeNull()
  })

  it('trashing an entry again keeps its first trash date', () => {
    const entry = entries().create(entryInput())
    entries().trash(entry.id)
    const first = entries().get(entry.id)?.deletedAt

    now = new Date(now.getTime() + DAY_MS)
    entries().trash(entry.id)

    expect(entries().get(entry.id)?.deletedAt).toBe(first)
  })

  it('deletes several trashed entries for good in one call', () => {
    const a = entries().create(entryInput())
    const b = entries().create(entryInput())
    entries().trashEntries([a.id, b.id])

    entries().deleteEntries([a.id, b.id])

    expect(entries().get(a.id)).toBeNull()
    expect(entries().get(b.id)).toBeNull()
  })
})

describe('batch move', () => {
  it('moves several entries to a folder, and out of every folder with null', () => {
    const notes = entries().createFolder('Notes')
    const a = entries().create(entryInput())
    const b = entries().create(entryInput())

    entries().moveEntries([a.id, b.id], notes.id)

    expect(ids(entries().list(notes.id))).toEqual([a.id, b.id])
    expect(entries().listFolders()[0].count).toBe(2)

    entries().moveEntries([a.id, b.id], null)

    expect(entries().list(notes.id)).toEqual([])
  })

  it('moves nothing when the folder or an entry is missing', () => {
    const notes = entries().createFolder('Notes')
    const a = entries().create(entryInput())
    const b = entries().create(entryInput())

    expect(() => entries().moveEntries([a.id, b.id], 9999)).toThrow()
    expect(() => entries().moveEntries([a.id, 9999], notes.id)).toThrow('Entry not found')
    expect(entries().list(notes.id)).toEqual([])
  })

  it('adds no revision and keeps the date modified', () => {
    const notes = entries().createFolder('Notes')
    const a = entries().create(entryInput())
    const before = entries().get(a.id)

    now = new Date(now.getTime() + DAY_MS)
    entries().moveEntries([a.id], notes.id)

    expect(entries().get(a.id)?.updatedAt).toBe(before?.updatedAt)
    expect(entries().listRevisions(a.id)).toEqual([])
  })
})

describe('purge', () => {
  it('deletes entries trashed more than 30 days ago, and keeps one trashed exactly 30 days ago', () => {
    const old = entries().create(entryInput({ title: 'Old' }))
    const edge = entries().create(entryInput({ title: 'Edge' }))
    const recent = entries().create(entryInput({ title: 'Recent' }))
    const live = entries().create(entryInput({ title: 'Live' }))
    const start = now.getTime()

    now = new Date(start - 30 * DAY_MS - 1000)
    entries().trash(old.id)
    now = new Date(start - 30 * DAY_MS)
    entries().trash(edge.id)
    now = new Date(start - 29 * DAY_MS)
    entries().trash(recent.id)
    now = new Date(start)

    expect(entries().purgeTrash()).toBe(1)

    expect(entries().get(old.id)).toBeNull()
    expect(ids(entries().listTrashed())).toEqual([edge.id, recent.id])
    expect(entries().get(live.id)).not.toBeNull()

    now = new Date(start + 1000)
    expect(entries().purgeTrash()).toBe(1)
    expect(entries().get(edge.id)).toBeNull()
  })

  it('removes the revisions of a purged entry', () => {
    const entry = entries().create(entryInput())
    entries().createCheckpoint(entry.id, 'Keep')
    entries().trash(entry.id)

    now = new Date(now.getTime() + 31 * DAY_MS)
    entries().purgeTrash()

    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('a restored entry is never purged', () => {
    const entry = entries().create(entryInput())
    entries().trash(entry.id)
    entries().restore(entry.id)

    now = new Date(now.getTime() + 31 * DAY_MS)

    expect(entries().purgeTrash()).toBe(0)
    expect(entries().get(entry.id)?.deletedAt).toBeNull()
  })
})

describe('duplicate', () => {
  it('copies the title, body, brainstorm, and folder', () => {
    const travel = entries().createFolder('Travel')
    const entry = entries().create(
      entryInput({ title: 'First light', body: 'Body.', brainstorm: 'ideas', folderId: travel.id })
    )

    const copy = entries().duplicate(entry.id)

    expect(copy.id).not.toBe(entry.id)
    expect(copy).toMatchObject({
      title: 'First light copy',
      body: 'Body.',
      brainstorm: 'ideas',
      folderId: travel.id,
      deletedAt: null,
      journalDate: null
    })
    expect(entries().listFolders()[0].count).toBe(2)
  })

  it('names the copy of an untitled entry "Untitled copy"', () => {
    const entry = entries().create(entryInput({ title: '' }))

    expect(entries().duplicate(entry.id).title).toBe('Untitled copy')
  })

  it('copies no revisions, and dates the copy now', () => {
    const entry = entries().create(entryInput())
    entries().createCheckpoint(entry.id, 'Keep')

    now = new Date(now.getTime() + DAY_MS)
    const copy = entries().duplicate(entry.id)

    expect(entries().listRevisions(copy.id)).toEqual([])
    expect(copy.createdAt).toBe(sqlTime(now))
    expect(copy.updatedAt).toBe(sqlTime(now))
  })

  it('does not copy the journal date, so the copy is not Today', () => {
    const today = entries().openToday()

    const copy = entries().duplicate(today.id)

    expect(copy.journalDate).toBeNull()
    expect(entries().findToday()?.id).toBe(today.id)
  })

  it('throws for a missing entry', () => {
    expect(() => entries().duplicate(9999)).toThrow('Entry not found')
  })
})

describe('folder delete', () => {
  it('keeps the entries, live and trashed, with no folder', () => {
    const travel = entries().createFolder('Travel')
    const live = entries().create(entryInput({ folderId: travel.id }))
    const trashed = entries().create(entryInput({ folderId: travel.id }))
    entries().trash(trashed.id)

    entries().deleteFolder(travel.id)

    expect(entries().get(live.id)?.folderId).toBeNull()
    expect(entries().get(trashed.id)).toMatchObject({ folderId: null })
    expect(entries().get(trashed.id)?.deletedAt).not.toBeNull()
    expect(ids(entries().list(null))).toEqual([live.id])

    entries().restore(trashed.id)
    expect(ids(entries().list(null))).toEqual([live.id, trashed.id])
  })
})

describe('trashed entries stay out of every list but Recently Deleted', () => {
  // One live and one trashed entry in the Journal folder, from Today.
  function setUp(): { live: number; trashed: number; folder: number } {
    const today = entries().openToday()
    const folder = today.folderId as number
    entries().trash(today.id)
    const live = entries().create(entryInput({ title: 'Live', folderId: folder }))
    const trashed = entries().create(entryInput({ title: 'Trashed', folderId: folder }))
    entries().trash(trashed.id)
    return { live: live.id, trashed: trashed.id, folder }
  }

  it('All Entries, in each sort', () => {
    const { live } = setUp()
    for (const sort of ['modified', 'created', 'title'] as const) {
      expect(ids(entries().list(null, sort))).toEqual([live])
    }
  })

  it('a folder list', () => {
    const { live, folder } = setUp()

    expect(ids(entries().list(folder))).toEqual([live])
  })

  it('the sidebar folder counts', () => {
    setUp()

    expect(entries().listFolders().map((f) => f.count)).toEqual([1])
  })

  it("Today's list and findToday", () => {
    const { live } = setUp()

    expect(ids(entries().listJournal())).toEqual([live])
    expect(entries().findToday()).toBeNull()
  })

  it('Recently Deleted lists only the trashed entries', () => {
    const { live } = setUp()

    expect(entries().listTrashed().map((e) => e.id)).not.toContain(live)
    expect(entries().listTrashed()).toHaveLength(2)
  })
})
