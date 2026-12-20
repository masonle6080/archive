// The folder name on each row of a list that mixes folders (All Entries and
// its search), shown in the row's badge slot. A row with no folder, or one
// whose folder has no name yet, gets no badge. A single folder's list and
// Recently Deleted (whose badge is the purge countdown) do not use this.
export function withFolderBadges<T extends { folderId?: number | null }>(
  rows: T[],
  folderName: (id: number) => string | undefined
): (T & { badge?: string })[] {
  return rows.map((row) => {
    const name = row.folderId != null ? folderName(row.folderId) : undefined
    return name ? { ...row, badge: name } : row
  })
}
