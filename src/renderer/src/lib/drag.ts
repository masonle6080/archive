// Entry drags carry this type, with a JSON array of entry ids. Folder
// reorder drags use their own type (see Sidebar), so a folder row can tell
// the two apart while the drag is over it.
export const ENTRY_DRAG_TYPE = 'application/x-archive-entries'

/** The entry ids a drop carries; empty when the data is not an id list. */
export function draggedEntryIds(data: string): number[] {
  try {
    const value: unknown = JSON.parse(data)
    return Array.isArray(value) && value.every((v) => Number.isInteger(v)) ? (value as number[]) : []
  } catch {
    return []
  }
}
