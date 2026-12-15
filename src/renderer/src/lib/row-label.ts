/** What a screen reader reads for an entry list row. */
export interface RowLabelParts {
  title: string
  /** The date as the row shows it. */
  date: string
  /** The entry's folder; null or absent when it has none (or for a thought). */
  folderName?: string | null
  /** The row's note, e.g. the days before a purge. */
  badge?: string
}

/** "Trip notes, Yesterday, in Essays": the title, the date, and the folder. */
export function rowLabel({ title, date, folderName, badge }: RowLabelParts): string {
  const parts = [title.trim() || 'Untitled', date]
  if (folderName) parts.push(`in ${folderName}`)
  // In All Entries the badge is the folder name: read it once.
  if (badge && badge !== folderName) parts.push(badge)
  return parts.join(', ')
}
