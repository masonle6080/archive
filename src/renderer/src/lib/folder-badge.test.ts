import { describe, expect, it } from 'vitest'
import { withFolderBadges } from './folder-badge'

// A list that mixes folders (All Entries, and its search) shows each row's
// folder name in the badge slot.

const folders = new Map([
  [1, 'Work'],
  [2, 'Travel']
])
const folderName = (id: number): string | undefined => folders.get(id)

describe('withFolderBadges', () => {
  it("puts each row's folder name in its badge", () => {
    const rows = [
      { id: 10, folderId: 1 },
      { id: 11, folderId: 2 }
    ]

    expect(withFolderBadges(rows, folderName).map((r) => r.badge)).toEqual(['Work', 'Travel'])
  })

  it('gives a row with no folder no badge', () => {
    const [row] = withFolderBadges([{ id: 10, folderId: null }], folderName)

    expect(row.badge).toBeUndefined()
  })

  it('gives no badge for a folder it cannot name', () => {
    const [row] = withFolderBadges([{ id: 10, folderId: 99 }], folderName)

    expect(row.badge).toBeUndefined()
  })

  it('keeps the other fields', () => {
    const [row] = withFolderBadges([{ id: 10, folderId: 1, title: 'A' }], folderName)

    expect(row).toEqual({ id: 10, folderId: 1, title: 'A', badge: 'Work' })
  })
})
