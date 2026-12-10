import { describe, expect, it } from 'vitest'
import {
  EMPTY_SELECTION,
  extendBy,
  moveBy,
  reconcile,
  selectOne,
  selectRange,
  toggle
} from './multi-select'

// The entry list's multi-select: Cmd-click, Shift-click, arrow keys, and how
// the selection follows the list when rows leave it.

const order = [10, 20, 30, 40, 50]

describe('click', () => {
  it('a plain click selects one row and makes it the primary and anchor', () => {
    expect(selectOne(30)).toEqual({ ids: [30], primary: 30, anchor: 30 })
  })

  it('Cmd-click adds a row and makes it the primary', () => {
    expect(toggle(selectOne(10), 30)).toEqual({ ids: [10, 30], primary: 30, anchor: 30 })
  })

  it('Cmd-click on a selected row removes it; the last remaining one becomes the primary', () => {
    const three = toggle(toggle(selectOne(10), 30), 50)

    expect(toggle(three, 50)).toEqual({ ids: [10, 30], primary: 30, anchor: 30 })
  })

  it('Cmd-click on the only selected row keeps it', () => {
    expect(toggle(selectOne(10), 10)).toEqual(selectOne(10))
  })

  it('Shift-click selects the range from the anchor, in list order', () => {
    expect(selectRange(selectOne(20), 40, order)).toEqual({ ids: [20, 30, 40], primary: 40, anchor: 20 })
    expect(selectRange(selectOne(40), 10, order)).toEqual({ ids: [10, 20, 30, 40], primary: 10, anchor: 40 })
  })

  it('Shift-click with no anchor selects one row', () => {
    expect(selectRange(EMPTY_SELECTION, 30, order)).toEqual(selectOne(30))
  })
})

describe('arrow keys', () => {
  it('a plain arrow moves a single selection from the primary', () => {
    const many = selectRange(selectOne(20), 40, order)

    expect(moveBy(many, 1, order)).toEqual(selectOne(50))
    expect(moveBy(many, -1, order)).toEqual(selectOne(30))
  })

  it('stops at the ends, and starts at the first row with nothing selected', () => {
    expect(moveBy(selectOne(50), 1, order)).toEqual(selectOne(50))
    expect(moveBy(selectOne(10), -1, order)).toEqual(selectOne(10))
    expect(moveBy(EMPTY_SELECTION, 1, order)).toEqual(selectOne(10))
  })

  it('Shift-arrow extends from the anchor, and shrinks when it turns back', () => {
    const two = extendBy(selectOne(20), 1, order)
    expect(two).toEqual({ ids: [20, 30], primary: 30, anchor: 20 })

    const three = extendBy(two, 1, order)
    expect(three).toEqual({ ids: [20, 30, 40], primary: 40, anchor: 20 })

    expect(extendBy(three, -1, order)).toEqual(two)
  })
})

describe('reconcile with a new list', () => {
  it('keeps the selected rows that are still in the list', () => {
    const sel = toggle(selectOne(20), 40)

    expect(reconcile(sel, order, [10, 20, 40])).toEqual(sel)
    expect(reconcile(sel, order, [10, 40])).toEqual({ ids: [40], primary: 40, anchor: 40 })
  })

  it('selects the row after the removed primary, or else the one before', () => {
    const sel = selectRange(selectOne(20), 30, order)

    expect(reconcile(sel, order, [10, 40, 50])).toEqual(selectOne(40))
    expect(reconcile(selectOne(50), order, [10, 20])).toEqual(selectOne(20))
  })

  it('selects the first row when nothing from before is left, and nothing in an empty list', () => {
    expect(reconcile(selectOne(99), [], order)).toEqual(selectOne(10))
    expect(reconcile(selectOne(10), order, [])).toEqual(EMPTY_SELECTION)
  })
})
