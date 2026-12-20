import { beforeEach, describe, expect, it } from 'vitest'
import { entryInput, useArchiveFixture } from './archive-fixture'

// Now: the one scratch page for current goals and parked items. It is an
// entry row marked kind = 'now', hidden from every list, and a reset keeps
// it as a checkpoint before it empties the page. Driven through the archive
// seam with an injected clock.

const fx = useArchiveFixture()

let now = new Date(2026, 11, 14, 9, 0)

beforeEach(() => {
  now = new Date(2026, 11, 14, 9, 0)
  fx.reopen({ clock: () => now })
})

function entries() {
  return fx.archive.entries
}

describe('openNow', () => {
  it('creates the page on first open: titled Now, empty, in no folder', () => {
    const page = entries().openNow()

    expect(page).toMatchObject({ title: 'Now', body: '', folderId: null, deletedAt: null })
  })

  it('returns the same page every time', () => {
    const first = entries().openNow()

    expect(entries().openNow().id).toBe(first.id)
  })
})

describe('the page is hidden from the rest of the archive', () => {
  it('is not listed, searched, or counted', () => {
    const page = entries().openNow()
    entries().updateContent(page.id, { title: 'Now', body: 'lighthouse goals' })
    const other = entries().create(entryInput({ title: 'Other' }))

    expect(entries().list(null).map((e) => e.id)).toEqual([other.id])
    expect(entries().search('lighthouse', { kind: 'all' })).toEqual([])
    expect(entries().search('', { kind: 'all' }).map((e) => e.id)).toEqual([other.id])
  })

  it('cannot be trashed, moved, deleted, or duplicated', () => {
    const page = entries().openNow()
    const folder = entries().createFolder('Work')

    expect(() => entries().trashEntries([page.id])).toThrow()
    expect(() => entries().moveEntries([page.id], folder.id)).toThrow()
    expect(() => entries().deleteEntries([page.id])).toThrow()
    expect(() => entries().duplicate(page.id)).toThrow()
    expect(() => entries().updateBrainstorm(page.id, 'ideas')).toThrow()
    expect(entries().listTrashed()).toEqual([])
    expect(entries().get(page.id)).toMatchObject({ folderId: null, deletedAt: null })
  })

  it('refuses a batch that includes the page, and changes none of it', () => {
    const page = entries().openNow()
    const other = entries().create(entryInput({ title: 'Other' }))

    expect(() => entries().trashEntries([other.id, page.id])).toThrow()

    expect(entries().get(other.id)?.deletedAt).toBeNull()
  })

  it('keeps its title: a save with another title still stores Now', () => {
    const page = entries().openNow()

    entries().updateContent(page.id, { title: 'Renamed', body: 'text' })

    expect(entries().get(page.id)).toMatchObject({ title: 'Now', body: 'text' })
  })
})

describe('resetNow', () => {
  it('keeps the page as a named checkpoint, then empties it', () => {
    const page = entries().openNow()
    entries().updateContent(page.id, { title: 'Now', body: 'Ship the makeover.' })

    const reset = entries().resetNow('Now: 14 Dec 2026')

    expect(reset).toMatchObject({ id: page.id, title: 'Now', body: '' })
    const checkpoints = entries().listRevisions(page.id).filter((r) => r.kind === 'checkpoint')
    expect(checkpoints.map((r) => r.name)).toEqual(['Now: 14 Dec 2026'])
    expect(entries().getRevision(page.id, checkpoints[0].id)?.body).toBe('Ship the makeover.')
  })

  it('refuses an empty page and a blank name, and changes nothing', () => {
    const page = entries().openNow()

    expect(() => entries().resetNow('Name')).toThrow()
    entries().updateContent(page.id, { title: 'Now', body: 'text' })
    expect(() => entries().resetNow('   ')).toThrow()

    expect(entries().get(page.id)?.body).toBe('text')
    expect(entries().listRevisions(page.id)).toEqual([])
  })

  it('ends the open session first, so its start is kept as well', () => {
    const page = entries().openNow()
    entries().updateContent(page.id, { title: 'Now', body: 'first' })
    entries().endSession(page.id)
    now = new Date(2026, 11, 14, 9, 5)
    entries().updateContent(page.id, { title: 'Now', body: 'second' })

    entries().resetNow('Reset')

    const revisions = entries().listRevisions(page.id)
    expect(revisions.map((r) => r.kind)).toEqual(['checkpoint', 'auto'])
    expect(entries().getRevision(page.id, revisions[1].id)?.body).toBe('first')
  })

  it('can be undone from History: a revert brings the text back', () => {
    const page = entries().openNow()
    entries().updateContent(page.id, { title: 'Now', body: 'Parked idea.' })
    entries().resetNow('Reset')
    const checkpoint = entries().listRevisions(page.id)[0]

    expect(entries().revertToRevision(page.id, checkpoint.id).body).toBe('Parked idea.')
  })
})
