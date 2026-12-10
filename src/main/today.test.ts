import { beforeEach, describe, expect, it } from 'vitest'
import { entryInput, useArchiveFixture } from './archive-fixture'
import { sqlTime } from './history'

// Today: one journal entry per local day, in the Journal folder, found by its
// journal_date. Driven through the archive seam with an injected clock and a
// fixed locale.

const fx = useArchiveFixture()

let now = new Date(2026, 11, 9, 8, 30)

beforeEach(() => {
  now = new Date(2026, 11, 9, 8, 30)
  fx.reopen({ clock: () => now, locale: 'en-US' })
})

function entries() {
  return fx.archive.entries
}

describe('openToday', () => {
  it("creates today's entry in a new Journal folder, with a date title", () => {
    const entry = entries().openToday()

    const journal = entries().listFolders().find((f) => f.name === 'Journal')
    expect(journal).toBeDefined()
    expect(entry).toMatchObject({
      title: 'Wednesday, December 9',
      body: '',
      folderId: journal!.id,
      journalDate: '2026-12-09',
      deletedAt: null
    })
  })

  it('returns the same entry on a second call the same day', () => {
    const first = entries().openToday()
    now = new Date(2026, 11, 9, 23, 59)

    const second = entries().openToday()

    expect(second.id).toBe(first.id)
    expect(entries().list(null)).toHaveLength(1)
    expect(entries().listFolders().filter((f) => f.name === 'Journal')).toHaveLength(1)
  })

  it('makes a new entry the next local day', () => {
    const first = entries().openToday()
    now = new Date(2026, 11, 10, 0, 1)

    const second = entries().openToday()

    expect(second.id).not.toBe(first.id)
    expect(second).toMatchObject({ title: 'Thursday, December 10', journalDate: '2026-12-10' })
    expect(second.folderId).toBe(first.folderId)
  })

  it('uses the local date, not the UTC date', () => {
    // 23:30 local can be the next day in UTC; the journal date stays local.
    now = new Date(2026, 11, 9, 23, 30)

    expect(entries().openToday().journalDate).toBe('2026-12-09')
  })

  it('still finds a renamed entry by its journal date', () => {
    const first = entries().openToday()
    entries().updateContent(first.id, { title: 'A long walk', body: 'Rain all day.' })

    const again = entries().openToday()

    expect(again.id).toBe(first.id)
    expect(again.title).toBe('A long walk')
  })

  it('still finds the entry after it moves to another folder', () => {
    const first = entries().openToday()
    entries().moveToFolder(first.id, null)

    expect(entries().openToday().id).toBe(first.id)
  })

  it('creates a new entry when today’s entry is in Recently Deleted', () => {
    const first = entries().openToday()
    entries().trash(first.id)

    const second = entries().openToday()

    expect(second.id).not.toBe(first.id)
    expect(second.journalDate).toBe('2026-12-09')
    expect(entries().listTrashed().map((e) => e.id)).toEqual([first.id])
  })

  it('reuses an existing Journal folder, whatever its case', () => {
    const folder = entries().createFolder('journal')

    const entry = entries().openToday()

    expect(entry.folderId).toBe(folder.id)
    expect(entries().listFolders()).toHaveLength(1)
  })

  it('does not treat an entry titled with the date as the journal entry', () => {
    // Only Today sets journal_date; entries are never matched by title.
    const folder = entries().createFolder('Journal')
    const old = entries().create(entryInput({ title: 'Wednesday, December 9', folderId: folder.id }))

    const entry = entries().openToday()

    expect(entry.id).not.toBe(old.id)
    expect(entries().get(old.id)?.journalDate).toBeNull()
  })

  it('dates the new entry with the clock', () => {
    const entry = entries().openToday()

    expect(entry.createdAt).toBe(sqlTime(now))
    expect(entry.updatedAt).toBe(sqlTime(now))
  })
})

describe('findToday', () => {
  it('returns null and creates nothing when there is no entry for today', () => {
    expect(entries().findToday()).toBeNull()
    expect(entries().list(null)).toEqual([])
    expect(entries().listFolders()).toEqual([])
  })

  it("returns today's entry once Today made it", () => {
    const entry = entries().openToday()

    expect(entries().findToday()?.id).toBe(entry.id)
  })
})

describe('listJournal', () => {
  it('lists the Journal folder and every journal entry, but not other entries', () => {
    const today = entries().openToday()
    const journal = today.folderId!
    const filed = entries().create(entryInput({ title: 'Filed by hand', folderId: journal }))
    entries().create(entryInput({ title: 'Elsewhere' }))
    now = new Date(2026, 11, 10, 9, 0)
    const moved = entries().openToday()
    entries().moveToFolder(moved.id, null)

    const ids = entries().listJournal().map((e) => e.id)

    expect(ids.sort()).toEqual([today.id, filed.id, moved.id].sort())
  })

  it('leaves out trashed entries', () => {
    const today = entries().openToday()
    entries().trash(today.id)

    expect(entries().listJournal()).toEqual([])
  })

  it('is empty, and creates nothing, before any journal entry exists', () => {
    expect(entries().listJournal()).toEqual([])
    expect(entries().listFolders()).toEqual([])
  })
})
