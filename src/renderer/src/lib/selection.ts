import type { LastOpen, SidebarSelection } from '../../../shared/types'

export type { SidebarSelection }

export function sameSelection(a: SidebarSelection, b: SidebarSelection): boolean {
  if (a.kind !== b.kind) return false
  return a.kind !== 'folder' || (b.kind === 'folder' && a.id === b.id)
}

/** What the app opens at launch. */
export type LaunchPlan =
  | { kind: 'restore'; selection: SidebarSelection; entryId: number | null }
  /** Run Today: open (or create) today's journal entry. */
  | { kind: 'today' }

/**
 * Chooses what to open at launch from the saved state, the saved entry as it
 * is now (null when it is gone), and the folder ids that exist.
 *
 * - Nothing saved (first launch): All Entries. Launch alone never creates a
 *   journal entry.
 * - The saved entry is gone, or in Recently Deleted when the selection is
 *   not Recently Deleted (or the reverse): Today.
 * - Otherwise reopen the entry and the selection. A folder that is gone
 *   falls back to All Entries.
 */
export function launchPlan(
  saved: LastOpen | null,
  entry: { deletedAt: string | null } | null,
  folderIds: number[]
): LaunchPlan {
  if (!saved) return { kind: 'restore', selection: { kind: 'all' }, entryId: null }
  const { selection, entryId } = saved
  if (entryId !== null) {
    if (!entry) return { kind: 'today' }
    const inTrash = entry.deletedAt !== null
    if (inTrash !== (selection.kind === 'trash')) return { kind: 'today' }
  }
  if (selection.kind === 'folder' && !folderIds.includes(selection.id)) {
    return { kind: 'restore', selection: { kind: 'all' }, entryId }
  }
  return { kind: 'restore', selection, entryId }
}

/** The folder a new entry goes into for this selection; null means no folder. */
export function folderForNewEntry(selection: SidebarSelection): number | null {
  return selection.kind === 'folder' ? selection.id : null
}

/**
 * The sidebar selection that lists an entry opened from Quick Open. The
 * current selection stays when it lists the entry (All Entries, its folder,
 * or Today for a journal entry). Otherwise: the entry's folder, or All
 * Entries for an entry with no folder. `journalFolderId` is the Journal
 * folder's id, or null when there is none.
 */
export function selectionForEntry(
  current: SidebarSelection,
  entry: { folderId: number | null; journalDate: string | null },
  journalFolderId: number | null
): SidebarSelection {
  if (current.kind === 'all') return current
  if (current.kind === 'folder' && current.id === entry.folderId) return current
  if (
    current.kind === 'today' &&
    (entry.journalDate !== null || (journalFolderId !== null && entry.folderId === journalFolderId))
  ) {
    return current
  }
  return entry.folderId === null ? { kind: 'all' } : { kind: 'folder', id: entry.folderId }
}
