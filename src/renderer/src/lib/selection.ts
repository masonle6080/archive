// What the sidebar has selected. The order of the sidebar is fixed:
// Today, All Entries, Thoughts, the folders, Recently Deleted.
export type SidebarSelection =
  | { kind: 'today' }
  | { kind: 'all' }
  | { kind: 'thoughts' }
  | { kind: 'folder'; id: number }
  | { kind: 'trash' }

export function sameSelection(a: SidebarSelection, b: SidebarSelection): boolean {
  if (a.kind !== b.kind) return false
  return a.kind !== 'folder' || (b.kind === 'folder' && a.id === b.id)
}

/** The folder a new entry goes into for this selection; null means no folder. */
export function folderForNewEntry(selection: SidebarSelection): number | null {
  return selection.kind === 'folder' ? selection.id : null
}
