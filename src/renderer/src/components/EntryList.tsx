import { useEffect, useRef, useState } from 'react'
import type { EntrySort, EntrySummary } from '../../../shared/types'
import { formatListDate, groupByDate, parseDbDate, type DateGroup } from '@renderer/lib/date'
import { ComposeIcon, SortIcon } from '@renderer/components/icons'
import { useWindowFocused } from '@renderer/lib/use-window-focused'
import { SearchField } from '@renderer/components/SearchField'
import { ENTRY_DRAG_TYPE } from '@renderer/lib/drag'
import { rowLabel } from '@renderer/lib/row-label'
import {
  extendBy,
  moveBy,
  selectOne,
  selectRange,
  toggle,
  type ListSelection
} from '@renderer/lib/multi-select'

const SORT_LABELS: Record<EntrySort, string> = {
  modified: 'Date Modified',
  created: 'Date Created',
  title: 'Title'
}

/** One row of the list pane: an entry, or (for Thoughts) a thought. */
export interface ListItem {
  id: number
  title: string
  /** The date that groups and labels the row, a database timestamp. */
  date: string
  preview: string
  /** The entry's folder; absent for a thought. */
  folderId?: number | null
  /** A short note at the end of the title line, e.g. the days before a purge. */
  badge?: string
}

/** The id of the list's listbox, for moving the focus to it. */
export const ENTRY_LIST_ID = 'entry-list'

/** The list's search field (Cmd+F): it filters the rows by title and body text. */
export interface ListSearch {
  query: string
  onChange: (query: string) => void
  /** Move the focus into the field (Cmd+F, the editor's Search button). */
  focusRequested: boolean
  /** The field took the focus that was requested. */
  onFocused: () => void
}

/** Entry summaries as list rows, dated by the field the list sorts or groups by. */
export function entryItems(entries: EntrySummary[], dateField: 'updatedAt' | 'createdAt' | 'deletedAt'): ListItem[] {
  return entries.map((e) => ({
    id: e.id,
    title: e.title,
    date: e[dateField] ?? e.updatedAt,
    preview: e.preview,
    folderId: e.folderId
  }))
}

function Row({
  item,
  folderName,
  selected,
  active,
  separator,
  draggable,
  onMouseDown,
  onClick,
  onDragStart,
  onContextMenu
}: {
  item: ListItem
  /** The entry's folder, for VoiceOver. */
  folderName?: string | null
  selected: boolean
  /** The list has focus and the window is key: a selected row takes the accent. */
  active: boolean
  /** The hairline above the row; hidden next to a selected row. */
  separator: 'none' | 'shown' | 'hidden'
  draggable: boolean
  onMouseDown: (e: React.MouseEvent) => void
  onClick: (e: React.MouseEvent) => void
  onDragStart: (e: React.DragEvent) => void
  onContextMenu?: (e: React.MouseEvent) => void
}): JSX.Element {
  const accent = selected && active
  const date = formatListDate(parseDbDate(item.date))
  return (
    <div className="relative">
      {separator !== 'none' && (
        <div
          className={['mx-[18px] border-t-hairline', separator === 'hidden' ? 'border-transparent' : ''].join(' ')}
          aria-hidden
        />
      )}
      <div
        id={`entry-row-${item.id}`}
        role="option"
        aria-selected={selected}
        aria-label={rowLabel({ title: item.title, date, folderName, badge: item.badge })}
        draggable={draggable}
        onMouseDown={onMouseDown}
        onClick={onClick}
        onDragStart={onDragStart}
        onContextMenu={onContextMenu}
        className={[
          'mx-2 rounded-sm px-2.5 py-[7px]',
          accent ? 'bg-accent text-white' : selected ? 'bg-selection-inactive' : ''
        ].join(' ')}
      >
        <div className="flex items-baseline gap-2">
          <div
            className={[
              'min-w-0 flex-1 truncate font-semibold',
              item.title ? '' : accent ? 'text-white/70' : 'text-label-2'
            ].join(' ')}
          >
            {item.title || 'Untitled'}
          </div>
          {item.badge && (
            <span className={['shrink-0 text-[12px] tabular-nums', accent ? 'text-white/75' : 'text-label-2'].join(' ')}>
              {item.badge}
            </span>
          )}
        </div>
        <div className="mt-px flex gap-1.5 text-[12px]">
          <span className={['shrink-0', accent ? 'text-white' : 'text-label'].join(' ')}>
            {date}
          </span>
          <span className={['truncate', accent ? 'text-white/75' : 'text-label-2'].join(' ')}>
            {item.preview || 'No additional text'}
          </span>
        </div>
      </div>
    </div>
  )
}

export function EntryList({
  title,
  items,
  grouped,
  sort,
  onSortChange,
  onNewEntry,
  newLabel = 'New Entry',
  newShortcut = '⌘N',
  noun = ['entry', 'entries'],
  selection,
  onSelectionChange,
  onDeleteKey,
  draggableRows,
  banner,
  onItemContextMenu,
  emptyText,
  insetForTrafficLights,
  leadingTools,
  search,
  folderName
}: {
  title: string
  items: ListItem[] | null
  /** Group rows by date; false for a title sort. */
  grouped: boolean
  /** The sort, or undefined when this list cannot be sorted. */
  sort?: EntrySort
  onSortChange?: (sort: EntrySort) => void
  /** Shows the New button when given. */
  onNewEntry?: () => void
  /** The New button's name and shortcut; New Entry (⌘N) by default. */
  newLabel?: string
  newShortcut?: string
  /** What the rows are, for the count under the title: one and several. */
  noun?: [string, string]
  /** The selected rows; the primary one is open in the editor. */
  selection: ListSelection
  onSelectionChange: (selection: ListSelection) => void
  /** Delete or Cmd+Delete with the list focused. */
  onDeleteKey?: () => void
  /** Rows can be dragged onto a sidebar folder. */
  draggableRows: boolean
  /** A bar above the rows, e.g. Recently Deleted's actions. */
  banner?: React.ReactNode
  onItemContextMenu?: (item: ListItem, e: React.MouseEvent) => void
  emptyText: string
  /** The sidebar is hidden, so the toolbar starts after the traffic lights. */
  insetForTrafficLights: boolean
  leadingTools?: React.ReactNode
  /** The search field; absent for a list that cannot be searched. */
  search?: ListSearch
  /** A folder's name by id, for the rows' VoiceOver labels. */
  folderName?: (id: number) => string | undefined
}): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const filtering = !!search && search.query.trim() !== ''
  const [listFocused, setListFocused] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const windowFocused = useWindowFocused()
  const active = listFocused && windowFocused
  const selectedId = selection.primary
  const selectedSet = new Set(selection.ids)
  const order = items ? items.map((i) => i.id) : []
  // A plain mouse-down on a row of a multiple selection keeps the selection,
  // so the rows can be dragged together; the click (no drag) then selects
  // the one row.
  const collapseOnClick = useRef<number | null>(null)

  const groups: DateGroup<ListItem>[] = !items
    ? []
    : grouped
      ? groupByDate(items, (i) => parseDbDate(i.date))
      : [{ label: '', items }]

  // Keep the selected row in view, e.g. after arrow keys or a new entry.
  useEffect(() => {
    if (selectedId === null) return
    document.getElementById(`entry-row-${selectedId}`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  // Cmd+F (Edit → Find) and the editor's Search button: into the field,
  // with its text selected so typing replaces it.
  const focusRequested = !!search?.focusRequested
  const onSearchFocused = search?.onFocused
  useEffect(() => {
    if (!focusRequested || !searchRef.current) return
    searchRef.current.focus()
    searchRef.current.select()
    onSearchFocused?.()
  }, [focusRequested, onSearchFocused])

  // Esc in the field: clear the filter and go back to the list.
  function endSearch(): void {
    search?.onChange('')
    listRef.current?.focus()
  }

  // Down arrow in the field: into the results, on the open row or the first.
  function enterResults(): void {
    listRef.current?.focus()
    if (items && items.length > 0 && (selectedId === null || !order.includes(selectedId))) {
      onSelectionChange(selectOne(items[0].id))
    }
  }

  function handleKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'Escape' && filtering) {
      e.preventDefault()
      search?.onChange('')
      return
    }
    if (!items || items.length === 0) return
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.altKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault()
      if (selection.ids.length > 0) onDeleteKey?.()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const delta = e.key === 'ArrowDown' ? 1 : -1
    onSelectionChange(e.shiftKey ? extendBy(selection, delta, order) : moveBy(selection, delta, order))
  }

  function handleRowMouseDown(item: ListItem, e: React.MouseEvent): void {
    collapseOnClick.current = null
    // The right button and Ctrl-click open the context menu, which chooses
    // the rows it acts on.
    if (e.button !== 0 || e.ctrlKey) return
    listRef.current?.focus()
    if (e.metaKey) onSelectionChange(toggle(selection, item.id))
    else if (e.shiftKey) {
      // Stop the browser from selecting text across the rows.
      e.preventDefault()
      onSelectionChange(selectRange(selection, item.id, order))
    } else if (selectedSet.has(item.id) && selection.ids.length > 1) collapseOnClick.current = item.id
    else onSelectionChange(selectOne(item.id))
  }

  function handleRowClick(item: ListItem): void {
    if (collapseOnClick.current === item.id) onSelectionChange(selectOne(item.id))
    collapseOnClick.current = null
  }

  function handleRowDragStart(item: ListItem, e: React.DragEvent): void {
    collapseOnClick.current = null
    const ids = selectedSet.has(item.id) ? order.filter((id) => selectedSet.has(id)) : [item.id]
    if (!selectedSet.has(item.id)) onSelectionChange(selectOne(item.id))
    e.dataTransfer.setData(ENTRY_DRAG_TYPE, JSON.stringify(ids))
    e.dataTransfer.effectAllowed = 'move'
  }

  async function showSortMenu(): Promise<void> {
    if (!sort || !onSortChange) return
    const choice = await window.api.popupMenu(
      (Object.keys(SORT_LABELS) as EntrySort[]).map((key) => ({
        id: key,
        label: SORT_LABELS[key],
        checked: key === sort
      }))
    )
    if (choice) onSortChange(choice as EntrySort)
  }

  return (
    <section
      className="flex h-full w-[300px] shrink-0 flex-col border-r-hairline bg-content"
      aria-label="Entries"
    >
      <div
        className={[
          'toolbar gap-1 pr-2.5',
          insetForTrafficLights ? 'pl-[84px]' : 'pl-[18px]',
          scrolled && !search ? 'border-b-hairline' : ''
        ].join(' ')}
      >
        {leadingTools}
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="truncate text-[13px] font-bold leading-4">{title}</h1>
          {items && (
            <p className="truncate text-[11px] leading-[14px] text-label-2">
              {items.length} {filtering ? (items.length === 1 ? 'result' : 'results') : items.length === 1 ? noun[0] : noun[1]}
            </p>
          )}
        </div>
        {sort && (
          <button
            type="button"
            onClick={() => void showSortMenu()}
            className="tool-button"
            aria-haspopup="menu"
            aria-label={`Sort by ${SORT_LABELS[sort]}`}
            title={`Sorted by ${SORT_LABELS[sort]}`}
          >
            <SortIcon size={17} />
          </button>
        )}
        {onNewEntry && (
          <button
            type="button"
            onClick={onNewEntry}
            className="tool-button"
            aria-label={newLabel}
            title={`${newLabel} (${newShortcut})`}
          >
            <ComposeIcon size={18} />
          </button>
        )}
      </div>
      {search && (
        <div className={['flex-none px-2.5 pb-2', scrolled ? 'border-b-hairline' : ''].join(' ')}>
          <SearchField
            ref={searchRef}
            value={search.query}
            onChange={search.onChange}
            onEscape={endSearch}
            onArrowDown={enterResults}
            label={`Search ${title}`}
          />
        </div>
      )}

      <div
        ref={listRef}
        id={ENTRY_LIST_ID}
        role="listbox"
        tabIndex={0}
        aria-label={title}
        aria-multiselectable
        aria-activedescendant={selectedId !== null ? `entry-row-${selectedId}` : undefined}
        onFocus={() => setListFocused(true)}
        onBlur={() => setListFocused(false)}
        onKeyDown={handleKeyDown}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
        className="min-h-0 flex-1 overflow-y-auto pb-2"
      >
        {banner}
        {items && items.length === 0 && (
          <p className="mt-24 text-center text-[13px] text-label-3" role="status">
            {filtering ? 'No Results' : emptyText}
          </p>
        )}
        {groups.map((group) => (
          <div key={group.label || 'all'} role="group" aria-label={group.label || undefined}>
            {group.label && (
              <h2 aria-hidden className="sticky top-0 z-10 bg-content px-[18px] pb-1 pt-2.5 text-[13px] font-bold">
                {group.label}
              </h2>
            )}
            {group.items.map((item, i) => {
              const selected = selectedSet.has(item.id)
              const previousSelected = i > 0 && selectedSet.has(group.items[i - 1].id)
              return (
                <Row
                  key={item.id}
                  item={item}
                  folderName={item.folderId != null ? folderName?.(item.folderId) : null}
                  selected={selected}
                  active={active}
                  separator={i === 0 ? 'none' : selected || previousSelected ? 'hidden' : 'shown'}
                  draggable={draggableRows}
                  onMouseDown={(e) => handleRowMouseDown(item, e)}
                  onClick={() => handleRowClick(item)}
                  onDragStart={(e) => handleRowDragStart(item, e)}
                  onContextMenu={onItemContextMenu && ((e) => onItemContextMenu(item, e))}
                />
              )
            })}
          </div>
        ))}
      </div>
    </section>
  )
}
