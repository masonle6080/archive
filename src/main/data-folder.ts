import { existsSync, readdirSync, renameSync, rmdirSync } from 'fs'

/** What `moveDataFolder` found and did. */
export type DataFolderMove =
  /** Only the old folder had data: it now sits at the new path. */
  | 'moved'
  /** Only the new folder exists: nothing changed. */
  | 'new-only'
  /** Both folders hold data: nothing changed, so nothing is overwritten or merged. */
  | 'both'
  /** Neither folder exists: nothing changed. */
  | 'neither'

function hasContent(dir: string): boolean {
  return existsSync(dir) && readdirSync(dir).length > 0
}

/**
 * Moves the data folder from `oldDir` to `newDir`, one time.
 *
 * It moves only when `oldDir` exists and `newDir` does not. It never
 * overwrites or merges into an existing `newDir`. An empty `newDir` counts as
 * absent: Electron creates the default userData folder, empty, before the
 * main script runs, and the default folder is the new one.
 *
 * Call it before anything opens either folder.
 */
export function moveDataFolder(oldDir: string, newDir: string): DataFolderMove {
  const oldExists = existsSync(oldDir)
  const newHasContent = hasContent(newDir)

  if (oldExists && newHasContent) return 'both'
  if (!oldExists) return existsSync(newDir) ? 'new-only' : 'neither'

  // rmdirSync fails on a folder that is not empty, so this cannot drop data.
  if (existsSync(newDir)) rmdirSync(newDir)
  renameSync(oldDir, newDir)
  return 'moved'
}
