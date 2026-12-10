import { describe, expect, it } from 'vitest'
import { launchPlan, selectionForEntry } from './selection'

// What the app opens at launch, from the saved last-open state.

const live = { deletedAt: null }
const trashed = { deletedAt: '2026-12-09 10:00:00' }

describe('launchPlan', () => {
  it('opens All Entries when nothing was saved, and creates no journal entry', () => {
    expect(launchPlan(null, null, [])).toEqual({ kind: 'restore', selection: { kind: 'all' }, entryId: null })
  })

  it('reopens the last entry and its sidebar selection', () => {
    const saved = { selection: { kind: 'folder' as const, id: 3 }, entryId: 7 }

    expect(launchPlan(saved, live, [3])).toEqual({ kind: 'restore', ...saved })
  })

  it('reopens Today with the last entry, without making a new one', () => {
    const saved = { selection: { kind: 'today' as const }, entryId: 7 }

    expect(launchPlan(saved, live, [])).toEqual({ kind: 'restore', ...saved })
  })

  it('opens Today when the last entry is gone', () => {
    const saved = { selection: { kind: 'all' as const }, entryId: 7 }

    expect(launchPlan(saved, null, [])).toEqual({ kind: 'today' })
  })

  it('opens Today when the last entry is in Recently Deleted', () => {
    const saved = { selection: { kind: 'all' as const }, entryId: 7 }

    expect(launchPlan(saved, trashed, [])).toEqual({ kind: 'today' })
  })

  it('reopens a trashed entry when Recently Deleted was selected', () => {
    const saved = { selection: { kind: 'trash' as const }, entryId: 7 }

    expect(launchPlan(saved, trashed, [])).toEqual({ kind: 'restore', ...saved })
  })

  it('opens Today when an entry restored from Recently Deleted is gone from it', () => {
    const saved = { selection: { kind: 'trash' as const }, entryId: 7 }

    expect(launchPlan(saved, live, [])).toEqual({ kind: 'today' })
  })

  it('falls back to All Entries when the saved folder is gone', () => {
    const saved = { selection: { kind: 'folder' as const, id: 3 }, entryId: 7 }

    expect(launchPlan(saved, live, [4])).toEqual({
      kind: 'restore',
      selection: { kind: 'all' },
      entryId: 7
    })
  })

  it('restores a selection with no open entry, such as Thoughts', () => {
    const saved = { selection: { kind: 'thoughts' as const }, entryId: null }

    expect(launchPlan(saved, null, [])).toEqual({ kind: 'restore', ...saved })
  })
})

// Quick Open: the sidebar selection that shows an opened entry.
describe('selectionForEntry', () => {
  const loose = { folderId: null, journalDate: null }
  const inFolder = { folderId: 3, journalDate: null }
  const journal = { folderId: 9, journalDate: '2026-12-09' }

  it('keeps All Entries, which lists every entry', () => {
    expect(selectionForEntry({ kind: 'all' }, inFolder, 9)).toEqual({ kind: 'all' })
  })

  it('keeps the selected folder when the entry is in it', () => {
    expect(selectionForEntry({ kind: 'folder', id: 3 }, inFolder, 9)).toEqual({ kind: 'folder', id: 3 })
  })

  it('moves to the entry\'s folder from another folder, Thoughts, or Recently Deleted', () => {
    expect(selectionForEntry({ kind: 'folder', id: 4 }, inFolder, 9)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'thoughts' }, inFolder, 9)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'trash' }, inFolder, 9)).toEqual({ kind: 'folder', id: 3 })
  })

  it('moves to All Entries for an entry with no folder', () => {
    expect(selectionForEntry({ kind: 'folder', id: 4 }, loose, 9)).toEqual({ kind: 'all' })
  })

  it('keeps Today for a journal entry', () => {
    expect(selectionForEntry({ kind: 'today' }, journal, 9)).toEqual({ kind: 'today' })
    expect(selectionForEntry({ kind: 'today' }, { folderId: 9, journalDate: null }, 9)).toEqual({ kind: 'today' })
    expect(selectionForEntry({ kind: 'today' }, { folderId: null, journalDate: '2026-12-01' }, null)).toEqual({
      kind: 'today'
    })
  })

  it('leaves Today for an entry outside the journal', () => {
    expect(selectionForEntry({ kind: 'today' }, inFolder, 9)).toEqual({ kind: 'folder', id: 3 })
    expect(selectionForEntry({ kind: 'today' }, loose, 9)).toEqual({ kind: 'all' })
  })
})
