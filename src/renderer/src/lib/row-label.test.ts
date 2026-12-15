import { describe, expect, it } from 'vitest'
import { rowLabel } from './row-label'

// What VoiceOver reads for an entry list row: the title, the date, and the
// folder, in one short phrase.

describe('rowLabel', () => {
  it('reads the title, the date, and the folder', () => {
    expect(rowLabel({ title: 'Trip notes', date: 'Yesterday', folderName: 'Essays' })).toBe(
      'Trip notes, Yesterday, in Essays'
    )
  })

  it('calls an entry with no title Untitled', () => {
    expect(rowLabel({ title: '  ', date: '10:42 AM' })).toBe('Untitled, 10:42 AM')
  })

  it('leaves out a missing folder, and adds a badge', () => {
    expect(rowLabel({ title: 'Old', date: '12/1/26', folderName: null, badge: '29 days' })).toBe(
      'Old, 12/1/26, 29 days'
    )
  })

  it('reads the folder once when the badge is the folder name', () => {
    expect(rowLabel({ title: 'Trip', date: 'Today', folderName: 'Work', badge: 'Work' })).toBe('Trip, Today, in Work')
  })
})
