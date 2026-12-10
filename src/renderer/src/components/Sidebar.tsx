import { useEffect, useRef, useState } from 'react'
import type { Folder } from '../../../shared/types'
import { sameSelection, type SidebarSelection } from '@renderer/lib/selection'
import {
  CalendarIcon,
  DocsIcon,
  FolderIcon,
  LightbulbIcon,
  PlusIcon,
  SidebarLeftIcon,
  TrashIcon
} from '@renderer/components/icons'
import { ENTRY_DRAG_TYPE, draggedEntryIds } from '@renderer/lib/drag'

// Folder drags carry this type, so other drags (entries, files) are ignored.
const FOLDER_DRAG_TYPE = 'application/x-archive-folder'

/** Where entries can be dropped: a folder (move) or Recently Deleted (trash). */
export type EntryDropTarget = { kind: 'folder'; id: number } | { kind: 'trash' }

function isEntryDrag(e: React.DragEvent): boolean {
  return e.dataTransfer.types.includes(ENTRY_DRAG_TYPE)
}

interface DropTarget {
  id: number
  after: boolean
}

/** The new order after moving `draggedId` before or after the drop target. */
function reorder(order: Folder[], draggedId: number, target: DropTarget): Folder[] | null {
  if (draggedId === target.id) return null
  const dragged = order.find((f) => f.id === draggedId)
  if (!dragged) return null
  const rest = order.filter((f) => f.id !== draggedId)
  const targetIndex = rest.findIndex((f) => f.id === target.id)
  if (targetIndex === -1) return null
  rest.splice(targetIndex + (target.after ? 1 : 0), 0, dragged)
  return rest.every((f, i) => f.id === order[i].id) ? null : rest
}

/** The DOM id of a sidebar item, to move the focus to it. */
function rowId(selection: SidebarSelection): string {
  return selection.kind === 'folder' ? `sidebar-folder-${selection.id}` : `sidebar-${selection.kind}`
}

// One sidebar item: an option of the sidebar's listbox. Only the selected
// item is a tab stop (a roving tabindex); the arrow keys move between items.
function SidebarRow({
  id,
  icon,
  label,
  count,
  countNoun,
  selected,
  dropHighlight = false,
  onSelect,
  onContextMenu,
  children
}: {
  id: string
  icon: React.ReactNode
  label: string
  count?: number
  /** What the count counts, for VoiceOver: one and several. */
  countNoun?: [string, string]
  selected: boolean
  /** Entries are dragged over this row, and a drop here would take them. */
  dropHighlight?: boolean
  onSelect: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  children?: React.ReactNode
}): JSX.Element {
  const [one, several] = countNoun ?? ['entry', 'entries']
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-label={count !== undefined ? `${label}, ${count} ${count === 1 ? one : several}` : label}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      onContextMenu={onContextMenu}
      className={[
        'flex h-7 w-full items-center gap-[7px] rounded-sm px-2 text-left',
        dropHighlight ? 'bg-accent text-white' : selected ? 'bg-fill-1' : ''
      ].join(' ')}
    >
      <span className={['flex w-4 shrink-0 justify-center', dropHighlight ? 'text-white' : 'text-accent'].join(' ')}>
        {icon}
      </span>
      {children ?? <span className="min-w-0 flex-1 truncate">{label}</span>}
      {count !== undefined && count > 0 && (
        <span className={['shrink-0 pl-1 text-[12px] tabular-nums', dropHighlight ? 'text-white/80' : 'text-label-2'].join(' ')}>
          {count}
        </span>
      )}
    </div>
  )
}

/** An inline text field in a sidebar row, for a new or renamed folder. */
function FolderNameField({
  initial,
  onCommit,
  onCancel
}: {
  initial: string
  onCommit: (name: string) => void
  onCancel: () => void
}): JSX.Element {
  const [value, setValue] = useState(initial)
  const done = useRef(false)

  function finish(commit: boolean): void {
    if (done.current) return
    done.current = true
    const name = value.trim()
    if (commit && name) onCommit(name)
    else onCancel()
  }

  return (
    <div className="flex h-7 items-center gap-[7px] rounded-sm px-2">
      <span className="flex w-4 shrink-0 justify-center text-accent">
        <FolderIcon />
      </span>
      <input
        autoFocus
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(true)
          if (e.key === 'Escape') finish(false)
        }}
        onBlur={() => finish(true)}
        aria-label="Folder name"
        className="-ml-1 h-[22px] min-w-0 flex-1 rounded-[4px] bg-content px-1 text-label shadow-[0_0_0_3px_rgb(var(--accent)/0.5)]"
      />
    </div>
  )
}

export function Sidebar({
  folders,
  thoughtCount,
  selection,
  onSelect,
  onFoldersChanged,
  onToggleSidebar,
  onDropEntries
}: {
  folders: Folder[]
  thoughtCount: number
  selection: SidebarSelection
  onSelect: (selection: SidebarSelection) => void
  onFoldersChanged: () => void
  onToggleSidebar: () => void
  /** Entries dragged from the list were dropped on a folder or Recently Deleted. */
  onDropEntries: (ids: number[], target: EntryDropTarget) => void
}): JSX.Element {
  const [order, setOrder] = useState<Folder[]>(folders)
  const [draggedId, setDraggedId] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [entryDrop, setEntryDrop] = useState<EntryDropTarget | null>(null)

  useEffect(() => setOrder(folders), [folders])

  const is = (s: SidebarSelection): boolean => sameSelection(selection, s)

  // The items in sidebar order, for the arrow keys.
  const itemOrder: SidebarSelection[] = [
    { kind: 'today' },
    { kind: 'all' },
    { kind: 'thoughts' },
    ...order.map((f) => ({ kind: 'folder' as const, id: f.id })),
    { kind: 'trash' }
  ]

  // Up and Down select the item before or after, Home and End the first and
  // last; the focus moves with the selection.
  function handleKeyDown(e: React.KeyboardEvent): void {
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    const index = itemOrder.findIndex((s) => sameSelection(s, selection))
    let next: number
    if (e.key === 'ArrowDown') next = Math.min(index + 1, itemOrder.length - 1)
    else if (e.key === 'ArrowUp') next = Math.max(index - 1, 0)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = itemOrder.length - 1
    else return
    e.preventDefault()
    const target = itemOrder[next]
    if (next !== index) onSelect(target)
    document.getElementById(rowId(target))?.focus()
  }

  // Entry drags: a folder row or Recently Deleted highlights while entries
  // are over it, and takes them on drop. All Entries, Today, and Thoughts
  // take no entries.
  function entryDragOver(e: React.DragEvent, target: EntryDropTarget): boolean {
    if (!isEntryDrag(e)) return false
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setEntryDrop(target)
    return true
  }

  function entryDragLeave(e: React.DragEvent): void {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setEntryDrop(null)
  }

  function dropEntries(e: React.DragEvent, target: EntryDropTarget): boolean {
    if (!isEntryDrag(e)) return false
    e.preventDefault()
    setEntryDrop(null)
    const ids = draggedEntryIds(e.dataTransfer.getData(ENTRY_DRAG_TYPE))
    if (ids.length > 0) onDropEntries(ids, target)
    return true
  }

  const isEntryDrop = (target: EntryDropTarget): boolean =>
    entryDrop !== null &&
    entryDrop.kind === target.kind &&
    (target.kind !== 'folder' || (entryDrop.kind === 'folder' && entryDrop.id === target.id))

  function handleDragOver(e: React.DragEvent, folder: Folder): void {
    if (entryDragOver(e, { kind: 'folder', id: folder.id })) return
    if (!e.dataTransfer.types.includes(FOLDER_DRAG_TYPE) || draggedId === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const after = e.clientY > rect.top + rect.height / 2
    const target = { id: folder.id, after }
    setDropTarget(reorder(order, draggedId, target) ? target : null)
  }

  function handleDrop(e: React.DragEvent, folder: Folder): void {
    if (dropEntries(e, { kind: 'folder', id: folder.id })) return
    e.preventDefault()
    const next = draggedId !== null && dropTarget ? reorder(order, draggedId, dropTarget) : null
    setDraggedId(null)
    setDropTarget(null)
    if (!next) return
    setOrder(next)
    window.api.folders.reorder(next.map((f) => f.id)).then(onFoldersChanged)
  }

  async function rename(folder: Folder, name: string): Promise<void> {
    setRenamingId(null)
    if (name !== folder.name) await window.api.folders.rename(folder.id, name)
    onFoldersChanged()
  }

  async function remove(folder: Folder): Promise<void> {
    const confirmed = await window.api.confirm({
      message: `Delete the folder “${folder.name}”?`,
      detail:
        folder.count > 0
          ? `Its ${folder.count} ${folder.count === 1 ? 'entry stays' : 'entries stay'} in All Entries, with no folder.`
          : undefined,
      confirmLabel: 'Delete'
    })
    if (!confirmed) return
    await window.api.folders.delete(folder.id)
    if (is({ kind: 'folder', id: folder.id })) onSelect({ kind: 'all' })
    onFoldersChanged()
  }

  async function showFolderMenu(e: React.MouseEvent, folder: Folder): Promise<void> {
    e.preventDefault()
    const choice = await window.api.popupMenu([
      { id: 'rename', label: 'Rename' },
      { type: 'separator' },
      { id: 'delete', label: 'Delete' }
    ])
    if (choice === 'rename') setRenamingId(folder.id)
    else if (choice === 'delete') void remove(folder)
  }

  async function add(name: string): Promise<void> {
    setAdding(false)
    const folder = await window.api.folders.create(name)
    onFoldersChanged()
    onSelect({ kind: 'folder', id: folder.id })
  }

  return (
    <aside className="flex h-full w-[220px] shrink-0 flex-col border-r-hairline" aria-label="Sidebar">
      {/* Clear of the traffic lights. */}
      <div className="toolbar justify-end pr-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="tool-button"
          aria-label="Hide Sidebar"
          title="Hide Sidebar"
        >
          <SidebarLeftIcon size={18} />
        </button>
      </div>

      <nav
        role="listbox"
        aria-label="Library"
        onKeyDown={handleKeyDown}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-2.5"
      >
        <SidebarRow
          id={rowId({ kind: 'today' })}
          icon={<CalendarIcon />}
          label="Today"
          selected={is({ kind: 'today' })}
          onSelect={() => onSelect({ kind: 'today' })}
        />
        <SidebarRow
          id={rowId({ kind: 'all' })}
          icon={<DocsIcon />}
          label="All Entries"
          selected={is({ kind: 'all' })}
          onSelect={() => onSelect({ kind: 'all' })}
        />
        <SidebarRow
          id={rowId({ kind: 'thoughts' })}
          icon={<LightbulbIcon />}
          label="Thoughts"
          count={thoughtCount}
          countNoun={['thought', 'thoughts']}
          selected={is({ kind: 'thoughts' })}
          onSelect={() => onSelect({ kind: 'thoughts' })}
        />

        <div className="group mt-3.5 flex h-6 items-center pl-2 pr-1" role="presentation">
          <span id="sidebar-folders-heading" className="flex-1 text-[11px] font-semibold text-label-3">
            Folders
          </span>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex h-5 w-5 items-center justify-center rounded-[4px] text-label-2 hover:bg-fill-2 hover:text-label"
            aria-label="New Folder"
            title="New Folder"
          >
            <PlusIcon size={13} />
          </button>
        </div>

        <div
          role="group"
          aria-labelledby="sidebar-folders-heading"
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropTarget(null)}
        >
          {order.map((folder) => (
            <div
              key={folder.id}
              // Only a drag handle: VoiceOver reads the option inside.
              role="none"
              draggable={renamingId !== folder.id}
              onDragStart={(e) => {
                e.dataTransfer.setData(FOLDER_DRAG_TYPE, String(folder.id))
                e.dataTransfer.effectAllowed = 'move'
                setDraggedId(folder.id)
              }}
              onDragEnd={() => {
                setDraggedId(null)
                setDropTarget(null)
              }}
              onDragOver={(e) => handleDragOver(e, folder)}
              onDragLeave={entryDragLeave}
              onDrop={(e) => handleDrop(e, folder)}
              className="relative"
            >
              {dropTarget?.id === folder.id && (
                <span
                  aria-hidden
                  className={[
                    'pointer-events-none absolute left-2 right-0 h-[2px] rounded-full bg-accent',
                    dropTarget.after ? '-bottom-px' : '-top-px'
                  ].join(' ')}
                />
              )}
              {renamingId === folder.id ? (
                <FolderNameField
                  initial={folder.name}
                  onCommit={(name) => void rename(folder, name)}
                  onCancel={() => setRenamingId(null)}
                />
              ) : (
                <SidebarRow
                  id={rowId({ kind: 'folder', id: folder.id })}
                  icon={<FolderIcon />}
                  label={folder.name}
                  count={folder.count}
                  selected={is({ kind: 'folder', id: folder.id })}
                  dropHighlight={isEntryDrop({ kind: 'folder', id: folder.id })}
                  onSelect={() => onSelect({ kind: 'folder', id: folder.id })}
                  onContextMenu={(e) => void showFolderMenu(e, folder)}
                />
              )}
            </div>
          ))}
          {adding && (
            <FolderNameField
              initial="New Folder"
              onCommit={(name) => void add(name)}
              onCancel={() => setAdding(false)}
            />
          )}
        </div>

        <div
          className="mt-auto pt-3.5"
          onDragOver={(e) => selection.kind !== 'trash' && entryDragOver(e, { kind: 'trash' })}
          onDragLeave={entryDragLeave}
          onDrop={(e) => selection.kind !== 'trash' && dropEntries(e, { kind: 'trash' })}
        >
          <SidebarRow
            id={rowId({ kind: 'trash' })}
            icon={<TrashIcon />}
            label="Recently Deleted"
            selected={is({ kind: 'trash' })}
            dropHighlight={isEntryDrop({ kind: 'trash' })}
            onSelect={() => onSelect({ kind: 'trash' })}
          />
        </div>
      </nav>
    </aside>
  )
}
