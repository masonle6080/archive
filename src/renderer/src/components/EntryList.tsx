import { useEffect, useRef, useState } from 'react'
import type { EntrySort, EntrySummary } from '../../../shared/types'
import { formatListDate, groupByDate, parseDbDate, type DateGroup } from '@renderer/lib/date'
import { ComposeIcon, SortIcon } from '@renderer/components/icons'
import { useWindowFocused } from '@renderer/lib/use-window-focused'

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
}

/** Entry summaries as list rows, dated by the field the list sorts or groups by. */
export function entryItems(entries: EntrySummary[], dateField: 'updatedAt' | 'createdAt' | 'deletedAt'): ListItem[] {
  return entries.map((e) => ({
    id: e.id,
    title: e.title,
    date: e[dateField] ?? e.updatedAt,
    preview: e.preview
  }))
}

function Row({
  item,
  selected,
  active,
  separator,
  onSelect,
  onContextMenu
}: {
  item: ListItem
  selected: boolean
  /** The list has focus and the window is key: a selected row takes the accent. */
  active: boolean
  /** The hairline above the row; hidden next to a selected row. */
  separator: 'none' | 'shown' | 'hidden'
  onSelect: () => void
  onContextMenu?: (e: React.MouseEvent) => void
}): JSX.Element {
  const accent = selected && active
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
        onMouseDown={onSelect}
        onContextMenu={onContextMenu}
        className={[
          'mx-2 rounded-sm px-2.5 py-[7px]',
          accent ? 'bg-accent text-white' : selected ? 'bg-selection-inactive' : ''
        ].join(' ')}
      >
        <div className={['truncate font-semibold', item.title ? '' : accent ? 'text-white/70' : 'text-label-2'].join(' ')}>
          {item.title || 'Untitled'}
        </div>
        <div className="mt-px flex gap-1.5 text-[12px]">
          <span className={['shrink-0', accent ? 'text-white' : 'text-label'].join(' ')}>
            {formatListDate(parseDbDate(item.date))}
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
  selectedId,
  onSelect,
  onItemContextMenu,
  emptyText,
  insetForTrafficLights,
  leadingTools
}: {
  title: string
  items: ListItem[] | null
  /** Group rows by date; false for a title sort. */
  grouped: boolean
  /** The sort, or undefined when this list cannot be sorted. */
  sort?: EntrySort
  onSortChange?: (sort: EntrySort) => void
  /** Shows the New Entry button when given. */
  onNewEntry?: () => void
  selectedId: number | null
  onSelect: (id: number) => void
  onItemContextMenu?: (item: ListItem, e: React.MouseEvent) => void
  emptyText: string
  /** The sidebar is hidden, so the toolbar starts after the traffic lights. */
  insetForTrafficLights: boolean
  leadingTools?: React.ReactNode
}): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)
  const [listFocused, setListFocused] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const windowFocused = useWindowFocused()
  const active = listFocused && windowFocused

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

  function handleKeyDown(e: React.KeyboardEvent): void {
    if (!items || items.length === 0) return
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const index = items.findIndex((i) => i.id === selectedId)
    const next =
      e.key === 'ArrowDown'
        ? Math.min(items.length - 1, index + 1)
        : Math.max(0, index === -1 ? 0 : index - 1)
    onSelect(items[next].id)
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
          scrolled ? 'border-b-hairline' : ''
        ].join(' ')}
      >
        {leadingTools}
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="truncate text-[13px] font-bold leading-4">{title}</h1>
          {items && (
            <p className="truncate text-[11px] leading-[14px] text-label-2">
              {items.length} {items.length === 1 ? 'entry' : 'entries'}
            </p>
          )}
        </div>
        {sort && (
          <button
            type="button"
            onClick={() => void showSortMenu()}
            className="tool-button"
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
            aria-label="New Entry"
            title="New Entry (⌘N)"
          >
            <ComposeIcon size={18} />
          </button>
        )}
      </div>

      <div
        ref={listRef}
        role="listbox"
        tabIndex={0}
        aria-label={title}
        aria-activedescendant={selectedId !== null ? `entry-row-${selectedId}` : undefined}
        onFocus={() => setListFocused(true)}
        onBlur={() => setListFocused(false)}
        onKeyDown={handleKeyDown}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
        className="min-h-0 flex-1 overflow-y-auto pb-2"
      >
        {items && items.length === 0 && (
          <p className="mt-24 text-center text-[13px] text-label-3">{emptyText}</p>
        )}
        {groups.map((group) => (
          <div key={group.label || 'all'}>
            {group.label && (
              <h2 className="sticky top-0 z-10 bg-content px-[18px] pb-1 pt-2.5 text-[13px] font-bold">
                {group.label}
              </h2>
            )}
            {group.items.map((item, i) => {
              const selected = item.id === selectedId
              const previousSelected = i > 0 && group.items[i - 1].id === selectedId
              return (
                <Row
                  key={item.id}
                  item={item}
                  selected={selected}
                  active={active}
                  separator={i === 0 ? 'none' : selected || previousSelected ? 'hidden' : 'shown'}
                  onSelect={() => {
                    listRef.current?.focus()
                    onSelect(item.id)
                  }}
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
