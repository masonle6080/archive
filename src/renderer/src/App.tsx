import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntrySort, EntrySummary, Folder, PopupMenuItem, SearchScope, Thought } from '../../shared/types'
import { daysUntilPurge, purgeLabel, TRASH_DAYS } from '../../shared/trash'
import { Sidebar, type EntryDropTarget } from '@renderer/components/Sidebar'
import { EntryList, ENTRY_LIST_ID, entryItems, type ListItem } from '@renderer/components/EntryList'
import { EditorPane } from '@renderer/components/EditorPane'
import { Inspector } from '@renderer/components/Inspector'
import { CheckpointSheet } from '@renderer/components/CheckpointSheet'
import { QuickOpen } from '@renderer/components/QuickOpen'
import { ThoughtSheet } from '@renderer/components/ThoughtSheet'
import { ThoughtPane } from '@renderer/components/ThoughtPane'
import { HelpSheet } from '@renderer/components/HelpSheet'
import { flushAll } from '@renderer/lib/flush'
import { SidebarLeftIcon } from '@renderer/components/icons'
import { followAppearance } from '@renderer/lib/appearance'
import {
  folderForNewEntry,
  launchPlan,
  sameSelection,
  selectionForEntry,
  type SidebarSelection
} from '@renderer/lib/selection'
import { parseDbDate } from '@renderer/lib/date'
import { withFolderBadges } from '@renderer/lib/folder-badge'
import { EMPTY_SELECTION, reconcile, selectOne, type ListSelection } from '@renderer/lib/multi-select'

const SORT_KEY = 'archive.listSort'
const SIDEBAR_KEY = 'archive.sidebarHidden'

function storedSort(): EntrySort {
  const value = localStorage.getItem(SORT_KEY)
  return value === 'created' || value === 'title' ? value : 'modified'
}

function listTitle(selection: SidebarSelection, folders: Folder[]): string {
  switch (selection.kind) {
    case 'now':
      return 'Now'
    case 'all':
      return 'All Entries'
    case 'thoughts':
      return 'Thoughts'
    case 'trash':
      return 'Recently Deleted'
    case 'folder':
      return folders.find((f) => f.id === selection.id)?.name ?? ''
  }
}

// The search scope of a sidebar selection; null for a view that cannot be
// searched (Now, Thoughts, Recently Deleted).
function searchScope(selection: SidebarSelection): SearchScope | null {
  switch (selection.kind) {
    case 'all':
      return { kind: 'all' }
    case 'folder':
      return { kind: 'folder', id: selection.id }
    default:
      return null
  }
}

function thoughtItems(thoughts: Thought[]): ListItem[] {
  return thoughts.map((t) => {
    const [first, ...rest] = t.text.trim().split('\n')
    return { id: t.id, title: first, date: t.createdAt, preview: rest.join(' ').trim() }
  })
}

// Recently Deleted's note and actions, above its rows. The buttons act on
// the selected rows, as the context menu does.
function TrashBanner({
  count,
  onRestore,
  onDeleteNow
}: {
  count: number
  onRestore: () => void
  onDeleteNow: () => void
}): JSX.Element {
  return (
    <div className="mx-2 mb-1.5 rounded-md bg-fill-4 px-2.5 py-2" role="region" aria-label="Recently Deleted actions">
      <p className="text-[12px] leading-4 text-label-2">
        Entries are deleted for good {TRASH_DAYS} days after you delete them.
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="push-button" disabled={count === 0} onClick={onRestore}>
          Restore
        </button>
        <button type="button" className="push-button" disabled={count === 0} onClick={onDeleteNow}>
          Delete Now
        </button>
      </div>
    </div>
  )
}

function App(): JSX.Element {
  const [folders, setFolders] = useState<Folder[]>([])
  const [thoughtCount, setThoughtCount] = useState(0)
  // The thoughts the Thoughts view lists, with their full text.
  const [thoughts, setThoughts] = useState<Thought[]>([])
  // The New Thought sheet (Shift+Cmd+N), and the element that had the focus
  // before it opened.
  const [captureOpen, setCaptureOpen] = useState(false)
  const focusBeforeCapture = useRef<Element | null>(null)
  const [selection, setSelection] = useState<SidebarSelection>({ kind: 'all' })
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  // False until the launch state is restored: nothing loads or saves before.
  const [launched, setLaunched] = useState(false)
  const [sort, setSort] = useState<EntrySort>(storedSort)
  const [items, setItems] = useState<ListItem[] | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  // The selected rows. With several, the editor shows the primary one (the
  // last clicked); Move To and Delete act on all of them.
  const [listSel, setListSel] = useState<ListSelection>(EMPTY_SELECTION)
  const selectedId = listSel.primary
  const listSelRef = useRef(listSel)
  listSelRef.current = listSel
  const [refreshToken, setRefreshToken] = useState(0)
  const [sidebarHidden, setSidebarHidden] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1')
  const [focusMode, setFocusMode] = useState(false)
  // Null until the saved state is read, so the first load never writes it back.
  const [inspectorOpen, setInspectorOpen] = useState<boolean | null>(null)

  const [checkpointOpen, setCheckpointOpen] = useState(false)
  // Search (Cmd+F): the list filter's text, and a request to focus its field.
  const [query, setQuery] = useState('')
  const [searchFocusRequested, setSearchFocusRequested] = useState(false)
  const searchFocused = useCallback(() => setSearchFocusRequested(false), [])
  // What the last list load was for, so a reload after a save can tell it
  // apart from a new search.
  const lastLoadKey = useRef('')
  // Quick Open (Cmd+K), and the element that had the focus before it opened.
  const [quickOpenShown, setQuickOpenShown] = useState(false)
  const focusBeforeQuickOpen = useRef<Element | null>(null)
  // A snapshot of the open entry shown read-only in the editor area.
  const [previewRevisionId, setPreviewRevisionId] = useState<number | null>(null)

  const refresh = useCallback(() => setRefreshToken((t) => t + 1), [])

  // Autosave flushes: Cmd+S (File → Save) saves now and does nothing else;
  // so does the window losing focus. Before the window closes or the app
  // quits, the main process asks, and waits for the answer.
  useEffect(() => window.api.onMenu('menu:save', () => void flushAll()), [])
  useEffect(() => window.api.onFlushRequest(flushAll), [])
  useEffect(() => {
    const onBlur = (): void => void flushAll()
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  useEffect(() => followAppearance(), [])

  // Now (the sidebar item, File → Now, Cmd+T): the one Now page, with no
  // list beside it. The store creates the page on first open.
  const [nowId, setNowId] = useState<number | null>(null)
  useEffect(() => {
    if (selection.kind !== 'now' || nowId !== null) return
    let current = true
    window.api.entries
      .openNow()
      .then((page) => current && setNowId(page.id))
      .catch((error) => console.error('Opening Now failed:', error))
    return () => {
      current = false
    }
  }, [selection.kind, nowId])
  const openNow = useCallback(() => {
    if (selectionRef.current.kind === 'now') return
    setItems(null)
    setSelection({ kind: 'now' })
  }, [])
  useEffect(() => window.api.onMenu('menu:now', openNow), [openNow])

  // At launch: read the settings once. The inspector opens as it was left.
  // (The body font comes with the appearance, which the Settings window
  // changes live; see followAppearance.) The last sidebar selection and entry reopen; when that entry is
  // gone or deleted, Now opens instead (see launchPlan).
  useEffect(() => {
    const launch = async (): Promise<void> => {
      const settings = await window.api.settings.get()
      setInspectorOpen(settings.inspectorOpen)
      const saved = settings.lastOpen
      const [entry, folders] = await Promise.all([
        saved?.entryId ? window.api.entries.get(saved.entryId) : Promise.resolve(null),
        window.api.folders.list()
      ])
      const plan = launchPlan(saved, entry, folders.map((f) => f.id))
      setSelection(plan.selection)
      setListSel(plan.entryId === null ? EMPTY_SELECTION : selectOne(plan.entryId))
    }
    launch()
      .catch((error) => console.error('Launch restore failed:', error))
      .finally(() => setLaunched(true))
  }, [])

  // View → Show / Hide Inspector (Opt+Cmd+I) and the toolbar button. The
  // main process saves the state and keeps the menu label in step.
  const toggleInspector = useCallback(() => setInspectorOpen((open) => !open), [])
  useEffect(() => window.api.onMenu('menu:toggle-inspector', toggleInspector), [toggleInspector])
  useEffect(() => {
    if (inspectorOpen !== null) void window.api.view.setInspectorOpen(inspectorOpen)
  }, [inspectorOpen])

  // A file dropped outside the editor does nothing (the editor handles its own).
  useEffect(() => {
    const block = (e: DragEvent): void => e.preventDefault()
    document.addEventListener('dragover', block)
    document.addEventListener('drop', block)
    return () => {
      document.removeEventListener('dragover', block)
      document.removeEventListener('drop', block)
    }
  }, [])

  // View → Enter Focus / Exit Focus (Ctrl+Cmd+F). The main process keeps the
  // menu label in step.
  useEffect(() => window.api.onMenu('menu:toggle-focus', () => setFocusMode((on) => !on)), [])
  // Full screen ended another way (green button, Fn+F): Focus ends with it.
  useEffect(() => window.api.onMenu('menu:exit-focus', () => setFocusMode(false)), [])
  // Esc leaves Focus mode, unless something inside handled it or a sheet or
  // popover is open.
  useEffect(() => {
    if (!focusMode) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return
      setFocusMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusMode])
  useEffect(() => {
    void window.api.view.setFocusMode(focusMode)
  }, [focusMode])

  useEffect(() => {
    window.api.folders.list().then(setFolders)
    window.api.thoughts.count().then(setThoughtCount)
  }, [refreshToken])

  // Load the list for the sidebar selection.
  useEffect(() => {
    if (!launched) return
    let current = true
    let loadedThoughts: Thought[] | null = null
    const load = async (): Promise<ListItem[]> => {
      switch (selection.kind) {
        case 'now':
          // The page shows alone: there is no list.
          return []
        case 'thoughts':
          loadedThoughts = await window.api.thoughts.list()
          return thoughtItems(loadedThoughts)
        case 'trash': {
          // Each row shows the days left before the purge deletes it.
          const now = new Date()
          return entryItems(await window.api.entries.listTrashed(), 'deletedAt').map((item) => ({
            ...item,
            badge: purgeLabel(daysUntilPurge(parseDbDate(item.date), now))
          }))
        }
        case 'all':
        case 'folder': {
          const scope = searchScope(selection) as SearchScope
          const entries = query.trim()
            ? await window.api.entries.search(query, scope, sort)
            : await window.api.entries.list(selection.kind === 'folder' ? selection.id : null, sort)
          return entryItems(entries, sort === 'created' ? 'createdAt' : 'updatedAt')
        }
      }
    }
    const loadKey = JSON.stringify([selection, sort, query])
    load().then((next) => {
      if (!current) return
      const beforeItems = itemsRef.current ?? []
      const before = beforeItems.map((i) => i.id)
      // While a filter is on, an edit can make the open entry stop matching.
      // Keep it listed until the search changes, so it does not close under
      // the writer's hands.
      const primary = listSelRef.current.primary
      if (query.trim() && loadKey === lastLoadKey.current && primary !== null && !next.some((i) => i.id === primary)) {
        const index = before.indexOf(primary)
        if (index !== -1) next.splice(Math.min(index, next.length), 0, beforeItems[index])
      }
      lastLoadKey.current = loadKey
      if (loadedThoughts) setThoughts(loadedThoughts)
      setItems(next)
      // Keep the selected rows that are still listed. When the open entry
      // left (deleted, moved, restored), open its neighbor; see reconcile.
      setListSel((sel) => reconcile(sel, before, next.map((i) => i.id)))
    })
    return () => {
      current = false
    }
  }, [launched, selection, sort, refreshToken, query])

  // A new sidebar selection starts with no filter.
  useEffect(() => setQuery(''), [selection])

  function selectSidebar(next: SidebarSelection): void {
    setItems(null)
    setSelection(next)
  }

  function changeSort(next: EntrySort): void {
    localStorage.setItem(SORT_KEY, next)
    setSort(next)
  }

  // View → Show / Hide Sidebar (Ctrl+Cmd+S) and the toolbar buttons. The
  // main process keeps the menu label in step.
  const toggleSidebar = useCallback(() => setSidebarHidden((hidden) => !hidden), [])
  useEffect(() => window.api.onMenu('menu:toggle-sidebar', toggleSidebar), [toggleSidebar])
  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, sidebarHidden ? '1' : '0')
    void window.api.view.setSidebarHidden(sidebarHidden)
  }, [sidebarHidden])

  // Help → Archive Help (Cmd+?): the shortcuts sheet. The focus goes back
  // to where it was when it closes.
  const [helpOpen, setHelpOpen] = useState(false)
  const focusBeforeHelp = useRef<Element | null>(null)
  useEffect(
    () =>
      window.api.onMenu('menu:help', () => {
        setHelpOpen((open) => {
          if (!open) focusBeforeHelp.current = document.activeElement
          return true
        })
      }),
    []
  )
  function closeHelp(): void {
    setHelpOpen(false)
    const previous = focusBeforeHelp.current
    focusBeforeHelp.current = null
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
  }

  const newEntry = useCallback(async () => {
    const folderId = folderForNewEntry(selection)
    const entry = await window.api.entries.create({ title: '', body: '', brainstorm: null, folderId })
    // A new, empty entry matches no search: show the whole list.
    setQuery('')
    // Now, Thoughts, and Recently Deleted do not list entries, so show the
    // new one in All Entries.
    if (selection.kind === 'now' || selection.kind === 'thoughts' || selection.kind === 'trash') {
      setSelection({ kind: 'all' })
    }
    setListSel(selectOne(entry.id))
    refresh()
  }, [selection, refresh])

  useEffect(() => window.api.onMenu('menu:new-entry', () => void newEntry()), [newEntry])

  // The selected ids in list order.
  function selectedInOrder(sel: ListSelection = listSel): number[] {
    const ids = new Set(sel.ids)
    return (items ?? []).filter((i) => ids.has(i.id)).map((i) => i.id)
  }

  // Entry actions. Each acts on the given ids; the list then reloads, and
  // the selection moves to a neighbor when the open entry leaves the list.

  // Delete: to Recently Deleted, with no confirmation. Pending edits are
  // saved first.
  async function trashEntries(ids: number[]): Promise<void> {
    if (ids.length === 0) return
    await flushAll()
    await window.api.entries.trashEntries(ids)
    refresh()
  }

  async function restoreEntries(ids: number[]): Promise<void> {
    if (ids.length === 0) return
    await window.api.entries.restoreEntries(ids)
    refresh()
  }

  // Delete Now: for good, after one native confirmation sheet for them all.
  async function deleteNow(ids: number[]): Promise<void> {
    if (ids.length === 0) return
    const confirmed = await window.api.confirm({
      message: ids.length === 1 ? 'Delete this entry now?' : `Delete ${ids.length} entries now?`,
      detail: 'You can’t undo this action.',
      confirmLabel: 'Delete'
    })
    if (!confirmed) return
    await window.api.entries.deleteEntries(ids)
    refresh()
  }

  async function moveEntries(ids: number[], folderId: number | null): Promise<void> {
    if (ids.length === 0) return
    await window.api.entries.moveEntries(ids, folderId)
    refresh()
  }

  async function duplicateEntry(id: number): Promise<void> {
    await flushAll()
    const copy = await window.api.entries.duplicate(id)
    setListSel(selectOne(copy.id))
    refresh()
  }

  function dropEntries(ids: number[], target: EntryDropTarget): void {
    if (target.kind === 'trash') void trashEntries(ids)
    else void moveEntries(ids, target.id)
  }

  // Thoughts. They have no Recently Deleted, so a delete asks first, in a
  // native sheet. Pending edits are saved first.
  async function deleteThoughts(ids: number[]): Promise<void> {
    if (ids.length === 0) return
    const confirmed = await window.api.confirm({
      message: ids.length === 1 ? 'Delete this thought?' : `Delete ${ids.length} thoughts?`,
      detail: 'You can’t undo this action.',
      confirmLabel: 'Delete'
    })
    if (!confirmed) return
    await flushAll()
    await window.api.thoughts.delete(ids)
    refresh()
  }

  // The folders a thought can be promoted to: No Folder (the default, so it
  // comes first), then the folders in sidebar order.
  function promoteItems(): PopupMenuItem[] {
    return [
      { id: 'promote:none', label: 'No Folder' },
      ...(folders.length > 0 ? [{ type: 'separator' as const }] : []),
      ...folders.map((f) => ({ id: `promote:${f.id}`, label: f.name }))
    ]
  }

  // Promote: a new entry from the thought, in the chosen folder; the thought
  // goes. The new entry opens in its folder, or in All Entries.
  async function promoteThought(id: number, choice: string | null): Promise<void> {
    if (!choice?.startsWith('promote:')) return
    const folderId = choice === 'promote:none' ? null : Number(choice.slice('promote:'.length))
    await flushAll()
    const entry = await window.api.thoughts.promote(id, folderId)
    setQuery('')
    setItems(null)
    setSelection(folderId === null ? { kind: 'all' } : { kind: 'folder', id: folderId })
    setListSel(selectOne(entry.id))
    refresh()
  }

  // The Promote button: a native menu of folders at the mouse.
  async function promoteWithMenu(id: number): Promise<void> {
    const choice = await window.api.popupMenu([
      { id: 'promote:title', label: 'Promote to Entry In', enabled: false },
      ...promoteItems()
    ])
    await promoteThought(id, choice)
  }

  // File → New Thought (Shift+Cmd+N), also with the editor focused, in
  // Focus mode, and over Quick Open or another sheet. The sheet changes
  // nothing under it.
  const openCapture = useCallback(() => {
    setCaptureOpen((open) => {
      if (!open) focusBeforeCapture.current = document.activeElement
      return true
    })
  }, [])
  useEffect(() => window.api.onMenu('menu:new-thought', openCapture), [openCapture])

  // The focus goes back to where it was, e.g. the editor, with its selection.
  function closeCapture(): void {
    setCaptureOpen(false)
    const previous = focusBeforeCapture.current
    focusBeforeCapture.current = null
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
  }

  // Only the count (and the Thoughts list, when it shows) reloads: the open
  // entry and its unsaved edits are left alone.
  async function saveCapture(text: string): Promise<void> {
    await window.api.thoughts.create(text)
    setThoughtCount(await window.api.thoughts.count())
    if (selectionRef.current.kind === 'thoughts') refresh()
    closeCapture()
  }

  // Delete or Cmd+Delete in the focused list: Delete in the entry lists,
  // Delete Now (with the sheet) in Recently Deleted, Delete (with the
  // sheet) in Thoughts.
  function deleteKey(): void {
    const ids = selectedInOrder()
    if (selection.kind === 'trash') void deleteNow(ids)
    else if (selection.kind === 'thoughts') void deleteThoughts(ids)
    else void trashEntries(ids)
  }

  // The native context menu acts on the selection when the row is part of
  // it, and otherwise on the row alone (which becomes the selection).
  async function showEntryMenu(item: ListItem, e: React.MouseEvent): Promise<void> {
    e.preventDefault()
    const inSelection = listSel.ids.includes(item.id)
    const ids = inSelection ? selectedInOrder() : [item.id]
    if (!inSelection) setListSel(selectOne(item.id))

    if (selection.kind === 'thoughts') {
      const choice = await window.api.popupMenu([
        { type: 'submenu', label: 'Promote to Entry In', items: promoteItems(), enabled: ids.length === 1 },
        { type: 'separator' },
        { id: 'delete', label: 'Delete…' }
      ])
      if (choice === 'delete') await deleteThoughts(ids)
      else await promoteThought(item.id, choice)
      return
    }

    if (selection.kind === 'trash') {
      const choice = await window.api.popupMenu([
        { id: 'restore', label: 'Restore' },
        { type: 'separator' },
        { id: 'delete-now', label: 'Delete Now' }
      ])
      if (choice === 'restore') await restoreEntries(ids)
      else if (choice === 'delete-now') await deleteNow(ids)
      return
    }

    const targets = (items ?? []).filter((i) => ids.includes(i.id))
    const allIn = (folderId: number | null): boolean =>
      targets.every((t) => (t.folderId ?? null) === folderId)
    const moveItems: PopupMenuItem[] = [
      { id: 'move:none', label: 'No Folder', checked: allIn(null) },
      ...(folders.length > 0 ? [{ type: 'separator' as const }] : []),
      ...folders.map((f) => ({ id: `move:${f.id}`, label: f.name, checked: allIn(f.id) }))
    ]
    const choice = await window.api.popupMenu([
      { type: 'submenu', label: 'Move To', items: moveItems },
      { id: 'duplicate', label: 'Duplicate', enabled: ids.length === 1 },
      { id: 'checkpoint', label: 'Create Checkpoint…', enabled: ids.length === 1 },
      { type: 'separator' },
      { id: 'delete', label: 'Delete' }
    ])
    if (choice === 'move:none') await moveEntries(ids, null)
    else if (choice?.startsWith('move:')) await moveEntries(ids, Number(choice.slice(5)))
    else if (choice === 'duplicate') await duplicateEntry(item.id)
    else if (choice === 'checkpoint') setCheckpointOpen(true)
    else if (choice === 'delete') await trashEntries(ids)
  }

  const isNow = selection.kind === 'now'
  const openEntryId = isNow ? nowId : selection.kind === 'thoughts' ? null : selectedId

  // A preview belongs to one entry: opening another entry ends it.
  useEffect(() => setPreviewRevisionId(null), [openEntryId])

  // Save the selection and the open entry on each change, for the next
  // launch. Only once the list matches the selection: while it loads, the
  // open entry may still be one from the previous list. Now saves no entry:
  // it always opens its one page.
  useEffect(() => {
    if (!launched || items === null) return
    void window.api.view.setLastOpen({ selection, entryId: isNow ? null : openEntryId })
  }, [launched, items, selection, openEntryId])

  // File → Create Checkpoint… (Shift+Cmd+S) and the toolbar button open the
  // sheet when an entry that can change is open.
  const openCheckpointSheet = useCallback(() => {
    if (openEntryId === null || selection.kind === 'trash') return
    setCheckpointOpen(true)
  }, [openEntryId, selection.kind])
  useEffect(() => window.api.onMenu('menu:checkpoint', openCheckpointSheet), [openCheckpointSheet])

  async function createCheckpoint(name: string): Promise<void> {
    if (openEntryId === null) return
    // The checkpoint keeps what is on screen, so save it first.
    await flushAll()
    await window.api.entries.createCheckpoint(openEntryId, name)
    setCheckpointOpen(false)
    refresh()
  }
  const canSort = selection.kind === 'all' || selection.kind === 'folder'
  const scope = searchScope(selection)

  // Edit → Find (Cmd+F), also with the editor focused, and the editor's
  // Search button: focus the list's search field. Thoughts and Recently
  // Deleted cannot be searched, so Find moves to All Entries; Focus mode
  // ends, so the list shows.
  const focusSearch = useCallback(() => {
    setQuickOpenShown(false)
    setFocusMode(false)
    if (!searchScope(selectionRef.current)) {
      setItems(null)
      setSelection({ kind: 'all' })
    }
    setSearchFocusRequested(true)
  }, [])
  useEffect(() => window.api.onMenu('menu:find', focusSearch), [focusSearch])

  // View → Quick Open… (Cmd+K): a second Cmd+K closes it.
  const toggleQuickOpen = useCallback(() => {
    setQuickOpenShown((shown) => {
      if (!shown) focusBeforeQuickOpen.current = document.activeElement
      return !shown
    })
  }, [])
  useEffect(() => window.api.onMenu('menu:quick-open', toggleQuickOpen), [toggleQuickOpen])

  // Esc: the focus goes back to where it was when the palette opened.
  function closeQuickOpen(): void {
    setQuickOpenShown(false)
    const previous = focusBeforeQuickOpen.current
    focusBeforeQuickOpen.current = null
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
  }

  // Return in Quick Open: show the entry in a list that holds it (the current
  // one when it does, else its folder or All Entries), selected and open.
  function openFromQuickOpen(entry: EntrySummary): void {
    const target = selectionForEntry(selection, entry)
    setQuery('')
    if (!sameSelection(target, selection)) {
      setItems(null)
      setSelection(target)
    }
    setListSel(selectOne(entry.id))
    refresh()
    // The focus goes to the list, on the opened entry: the editor that had
    // it may be gone. In Focus mode there is no list, so it goes back.
    setQuickOpenShown(false)
    const list = document.getElementById(ENTRY_LIST_ID)
    if (list) list.focus()
    else closeQuickOpen()
    focusBeforeQuickOpen.current = null
  }

  return (
    <div className="flex h-full w-full overflow-hidden">
      {!sidebarHidden && !focusMode && (
        <Sidebar
          folders={folders}
          thoughtCount={thoughtCount}
          selection={selection}
          onSelect={selectSidebar}
          onFoldersChanged={refresh}
          onToggleSidebar={toggleSidebar}
          onDropEntries={dropEntries}
        />
      )}
      {!focusMode && !isNow && (
        <EntryList
          title={listTitle(selection, folders)}
          items={
            // All Entries mixes folders: each row names its folder.
            selection.kind === 'all' && items
              ? withFolderBadges(items, (id) => folders.find((f) => f.id === id)?.name)
              : items
          }
          grouped={canSort ? sort !== 'title' : true}
          sort={canSort ? sort : undefined}
          onSortChange={changeSort}
          onNewEntry={
            selection.kind === 'thoughts'
              ? openCapture
              : selection.kind === 'trash'
                ? undefined
                : () => void newEntry()
          }
          newLabel={selection.kind === 'thoughts' ? 'New Thought' : undefined}
          newShortcut={selection.kind === 'thoughts' ? '⇧⌘N' : undefined}
          noun={selection.kind === 'thoughts' ? ['thought', 'thoughts'] : undefined}
          selection={listSel}
          onSelectionChange={setListSel}
          onDeleteKey={deleteKey}
          draggableRows={selection.kind !== 'thoughts' && selection.kind !== 'trash'}
          banner={
            selection.kind === 'trash' &&
            items !== null &&
            items.length > 0 && (
              <TrashBanner
                count={listSel.ids.length}
                onRestore={() => void restoreEntries(selectedInOrder())}
                onDeleteNow={() => void deleteNow(selectedInOrder())}
              />
            )
          }
          onItemContextMenu={(item, e) => void showEntryMenu(item, e)}
          emptyText={
            selection.kind === 'thoughts'
              ? 'No Thoughts'
              : selection.kind === 'trash'
                ? 'No Deleted Entries'
                : 'No Entries'
          }
          insetForTrafficLights={sidebarHidden}
          folderName={(id) => folders.find((f) => f.id === id)?.name}
          search={
            scope
              ? { query, onChange: setQuery, focusRequested: searchFocusRequested, onFocused: searchFocused }
              : undefined
          }
          leadingTools={
            sidebarHidden && (
              <button
                type="button"
                onClick={toggleSidebar}
                className="tool-button"
                aria-label="Show Sidebar"
                title="Show Sidebar"
              >
                <SidebarLeftIcon size={18} />
              </button>
            )
          }
        />
      )}
      {selection.kind === 'thoughts' ? (
        <ThoughtPane
          thought={thoughts.find((t) => t.id === selectedId) ?? null}
          insetForTrafficLights={focusMode}
          onSaved={refresh}
          onPromote={(t) => void promoteWithMenu(t.id)}
          onDelete={(t) => void deleteThoughts([t.id])}
        />
      ) : (
        <EditorPane
          entryId={openEntryId}
          nowPage={isNow}
          onShowSidebar={isNow && sidebarHidden && !focusMode ? toggleSidebar : undefined}
          refreshToken={refreshToken}
          onSaved={refresh}
          insetForTrafficLights={focusMode || (isNow && sidebarHidden)}
          inspectorOpen={!!inspectorOpen && !focusMode}
          onToggleInspector={focusMode ? undefined : toggleInspector}
          focusMode={focusMode}
          onToggleFocus={() => setFocusMode((on) => !on)}
          onCreateCheckpoint={openCheckpointSheet}
          onSearch={focusSearch}
          previewRevisionId={previewRevisionId}
          onEndPreview={() => setPreviewRevisionId(null)}
        />
      )}
      {inspectorOpen && !focusMode && selection.kind !== 'thoughts' && (
        <Inspector
          entryId={openEntryId}
          folders={folders}
          refreshToken={refreshToken}
          onFolderChanged={refresh}
          previewRevisionId={previewRevisionId}
          onPreview={setPreviewRevisionId}
          historyOnly={isNow}
        />
      )}
      {quickOpenShown && (
        <QuickOpen folders={folders} onOpen={openFromQuickOpen} onClose={closeQuickOpen} />
      )}
      {checkpointOpen && (
        <CheckpointSheet onConfirm={createCheckpoint} onCancel={() => setCheckpointOpen(false)} />
      )}
      {captureOpen && <ThoughtSheet onSave={saveCapture} onCancel={closeCapture} />}
      {helpOpen && <HelpSheet onClose={closeHelp} />}
    </div>
  )
}

export default App
