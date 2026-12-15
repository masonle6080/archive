import type { LastOpen, SidebarSelection } from '../../../shared/types'

export type { SidebarSelection }

export function sameSelection(a: SidebarSelection, b: SidebarSelection): boolean {
  if (a.kind !== b.kind) return false
  return a.kind !== 'folder' || (b.kind === 'folder' && a.id === b.id)
}

/** What the app opens at launch: a sidebar selection and the open entry. */
export type LaunchPlan = LastOpen

/** What opens when the saved entry cannot: Now, the app's home page. */
const HOME: LaunchPlan = { selection: { kind: 'now' }, entryId: null }

/**
 * Chooses what to open at launch from the saved state, the saved entry as it
 * is now (null when it is gone), and the folder ids that exist.
 *
 * - Nothing saved (first launch): All Entries.
 * - The saved entry is gone, or in Recently Deleted when the selection is
 *   not Recently Deleted (or the reverse): Now.
 * - Otherwise reopen the entry and the selection. A folder that is gone
 *   falls back to All Entries.
 */
export function launchPlan(
  saved: LastOpen | null,
  entry: { deletedAt: string | null } | null,
  folderIds: number[]
): LaunchPlan {
  if (!saved) return { selection: { kind: 'all' }, entryId: null }
  const { selection, entryId } = saved
  if (entryId !== null) {
    if (!entry) return HOME
    const inTrash = entry.deletedAt !== null
    if (inTrash !== (selection.kind === 'trash')) return HOME
  }
  if (selection.kind === 'folder' && !folderIds.includes(selection.id)) {
    return { selection: { kind: 'all' }, entryId }
  }
  return { selection, entryId }
}

/** The folder a new entry goes into for this selection; null means no folder. */
export function folderForNewEntry(selection: SidebarSelection): number | null {
  return selection.kind === 'folder' ? selection.id : null
}

/**
 * The sidebar selection that lists an entry opened from Quick Open. The
 * current selection stays when it lists the entry (All Entries, or its
 * folder). Otherwise: the entry's folder, or All Entries for an entry with
 * no folder.
 */
export function selectionForEntry(
  current: SidebarSelection,
  entry: { folderId: number | null }
): SidebarSelection {
  if (current.kind === 'all') return current
  if (current.kind === 'folder' && current.id === entry.folderId) return current
  return entry.folderId === null ? { kind: 'all' } : { kind: 'folder', id: entry.folderId }
}
