// The entry list's selection: one or more rows. The primary row is the
// last one clicked (or reached with the arrows); the editor shows it. The
// anchor is where a Shift-click or Shift-arrow range starts.

export interface ListSelection {
  /** Selected row ids, in the order they were added. */
  ids: number[]
  primary: number | null
  anchor: number | null
}

export const EMPTY_SELECTION: ListSelection = { ids: [], primary: null, anchor: null }

/** A plain click: this row only. */
export function selectOne(id: number): ListSelection {
  return { ids: [id], primary: id, anchor: id }
}

/** Cmd-click: add the row, or remove it. The only selected row stays. */
export function toggle(sel: ListSelection, id: number): ListSelection {
  if (!sel.ids.includes(id)) return { ids: [...sel.ids, id], primary: id, anchor: id }
  if (sel.ids.length === 1) return sel
  const ids = sel.ids.filter((i) => i !== id)
  const last = ids[ids.length - 1]
  return { ids, primary: last, anchor: last }
}

function range(order: number[], from: number, to: number): number[] {
  const a = order.indexOf(from)
  const b = order.indexOf(to)
  return order.slice(Math.min(a, b), Math.max(a, b) + 1)
}

/** Shift-click: the rows from the anchor to this one, in list order. */
export function selectRange(sel: ListSelection, id: number, order: number[]): ListSelection {
  if (sel.anchor === null || !order.includes(sel.anchor) || !order.includes(id)) return selectOne(id)
  return { ids: range(order, sel.anchor, id), primary: id, anchor: sel.anchor }
}

function step(sel: ListSelection, delta: 1 | -1, order: number[]): number | null {
  if (order.length === 0) return null
  const index = sel.primary === null ? -1 : order.indexOf(sel.primary)
  if (index === -1) return order[0]
  return order[Math.min(order.length - 1, Math.max(0, index + delta))]
}

/** A plain arrow key: one row, next to the primary. */
export function moveBy(sel: ListSelection, delta: 1 | -1, order: number[]): ListSelection {
  const next = step(sel, delta, order)
  return next === null ? sel : selectOne(next)
}

/** Shift-arrow: the range from the anchor to the row next to the primary. */
export function extendBy(sel: ListSelection, delta: 1 | -1, order: number[]): ListSelection {
  const next = step(sel, delta, order)
  if (next === null) return sel
  return selectRange(sel.primary === null ? selectOne(next) : sel, next, order)
}

/**
 * The selection after the list changes from `before` to `after`. Rows still
 * in the list stay selected. When the primary row left, the row after it (in
 * the old order) still in the list is selected, or else the row before it,
 * or else the first row.
 */
export function reconcile(sel: ListSelection, before: number[], after: number[]): ListSelection {
  const present = new Set(after)
  if (sel.primary !== null && present.has(sel.primary)) {
    const ids = sel.ids.filter((id) => present.has(id))
    if (ids.length === sel.ids.length) return sel
    const anchor = sel.anchor !== null && present.has(sel.anchor) ? sel.anchor : sel.primary
    return { ids, primary: sel.primary, anchor }
  }
  const kept = sel.ids.filter((id) => present.has(id))
  if (kept.length > 0) return selectOne(kept[kept.length - 1])
  const index = sel.primary === null ? -1 : before.indexOf(sel.primary)
  if (index !== -1) {
    const later = before.slice(index + 1).find((id) => present.has(id))
    if (later !== undefined) return selectOne(later)
    const earlier = before.slice(0, index).reverse().find((id) => present.has(id))
    if (earlier !== undefined) return selectOne(earlier)
  }
  return after.length > 0 ? selectOne(after[0]) : EMPTY_SELECTION
}
