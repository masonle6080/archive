import { describe, expect, it } from 'vitest'
import { draggedEntryIds } from './drag'

describe('draggedEntryIds', () => {
  it('reads a JSON list of ids', () => {
    expect(draggedEntryIds('[3,1,2]')).toEqual([3, 1, 2])
  })

  it('is empty for anything else', () => {
    expect(draggedEntryIds('')).toEqual([])
    expect(draggedEntryIds('{"id":1}')).toEqual([])
    expect(draggedEntryIds('["1"]')).toEqual([])
  })
})
