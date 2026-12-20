import { describe, expect, it } from 'vitest'
import { launchPlan, selectionForEntry } from './selection'

// What the app opens at launch, from the saved last-open state.

const live = { deletedAt: null }
const trashed = { deletedAt: '2026-12-09 10:00:00' }

describe('launchPlan', () => {
  it('opens All Entries when nothing was saved', () => {
    expect(launchPlan(null, null, [])).toEqual({ selection: { kind: 'all' }, entryId: null })
  })

  it('reopens the last entry and its sidebar selection', () => {
    const saved = { selection: { kind: 'folder' as const, id: 3 }, entryId: 7 }

    expect(launchPlan(saved, live, [3])).toEqual(saved)
  })

  it('reopens Now', () => {
    const saved = { selection: { kind: 'now' as const }, entryId: null }

    expect(launchPlan(saved, null, [])).toEqual(saved)
  })

  it('opens Now when the last entry is gone', () => {
    const saved = { selection: { kind: 'all' as const }, entryId: 7 }

    expect(launchPlan(saved, null, [])).toEqual({ selection: { kind: 'now' }, entryId: null })
  })

  it('opens Now when the last entry is in Recently Deleted', () => {
    const saved = { selection: { kind: 'all' as const }, entryId: 7 }

    expect(launchPlan(saved, trashed, [])).toEqual({ selection: { kind: 'now' }, entryId: null })
  })

  it('reopens a trashed entry when Recently Deleted was selected', () => {
    const saved = { selection: { kind: 'trash' as const }, entryId: 7 }

    expect(launchPlan(saved, trashed, [])).toEqual(saved)
  })

  it('opens Now when an entry restored from Recently Deleted is gone from it', () => {
    const saved = { selection: { kind: 'trash' as const }, entryId: 7 }

    expect(launchPlan(saved, live, [])).toEqual({ selection: { kind: 'now' }, entryId: null })
  })

  it('falls back to All Entries when the saved folder is gone', () => {
    const saved = { selection: { kind: 'folder' as const, id: 3 }, entryId: 7 }

    expect(launchPlan(saved, live, [4])).toEqual({ selection: { kind: 'all' }, entryId: 7 })
  })

  it('restores a selection with no open entry, such as Thoughts', () => {
    const saved = { selection: { kind: 'thoughts' as const }, entryId: null }

    expect(launchPlan(saved, null, [])).toEqual(saved)
  })
})

// Quick Open: the sidebar selection that shows an opened entry.
describe('selectionForEntry', () => {
  const loose = { folderId: null }
  const inFolder = { folderId: 3 }

  it('keeps All Entries, which lists every entry', () => {
    expect(selectionForEntry({ kind: 'all' }, inFolder)).toEqual({ kind: 'all' })
  })

  it('keeps the selected folder when the entry is in it', () => {
    expect(selectionForEntry({ kind: 'folder', id: 3 }, inFolder)).toEqual({ kind: 'folder', id: 3 })
  })

  it("moves to the entry's folder from another folder, Now, Thoughts, or Recently Deleted", () => {
    expect(selectionForEntry({ kind: 'folder', id: 4 }, inFolder)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'now' }, inFolder)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'thoughts' }, inFolder)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'trash' }, inFolder)).toEqual({ kind: 'folder', id: 3 })
  })

  it('moves to All Entries for an entry with no folder', () => {
    expect(selectionForEntry({ kind: 'folder', id: 4 }, loose)).toEqual({ kind: 'all' })
    expect(selectionForEntry({ kind: 'now' }, loose)).toEqual({ kind: 'all' })
  })
})
