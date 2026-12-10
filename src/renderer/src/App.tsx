import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntrySort, Folder, Thought } from '../../shared/types'
import { Sidebar } from '@renderer/components/Sidebar'
import { EntryList, entryItems, type ListItem } from '@renderer/components/EntryList'
import { EditorPane } from '@renderer/components/EditorPane'
import { Inspector } from '@renderer/components/Inspector'
import { CheckpointSheet } from '@renderer/components/CheckpointSheet'
import { flushAll } from '@renderer/lib/flush'
import { SidebarLeftIcon } from '@renderer/components/icons'
import { followAppearance } from '@renderer/lib/appearance'
import { folderForNewEntry, launchPlan, type SidebarSelection } from '@renderer/lib/selection'

const SORT_KEY = 'archive.listSort'
const SIDEBAR_KEY = 'archive.sidebarHidden'

function storedSort(): EntrySort {
  const value = localStorage.getItem(SORT_KEY)
  return value === 'created' || value === 'title' ? value : 'modified'
}

function listTitle(selection: SidebarSelection, folders: Folder[]): string {
  switch (selection.kind) {
    case 'today':
      return 'Today'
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

function thoughtItems(thoughts: Thought[]): ListItem[] {
  return thoughts.map((t) => {
    const [first, ...rest] = t.text.trim().split('\n')
    return { id: t.id, title: first, date: t.createdAt, preview: rest.join(' ').trim() }
  })
}

function App(): JSX.Element {
  const [folders, setFolders] = useState<Folder[]>([])
  const [thoughtCount, setThoughtCount] = useState(0)
  const [selection, setSelection] = useState<SidebarSelection>({ kind: 'all' })
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  // False until the launch state is restored: nothing loads or saves before.
  const [launched, setLaunched] = useState(false)
  const [sort, setSort] = useState<EntrySort>(storedSort)
  const [items, setItems] = useState<ListItem[] | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [sidebarHidden, setSidebarHidden] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1')
  const [focusMode, setFocusMode] = useState(false)
  // Null until the saved state is read, so the first load never writes it back.
  const [inspectorOpen, setInspectorOpen] = useState<boolean | null>(null)

  const [checkpointOpen, setCheckpointOpen] = useState(false)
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

  // A preview belongs to one entry: opening another entry ends it.
  useEffect(() => setPreviewRevisionId(null), [selectedId])

  useEffect(() => followAppearance(), [])

  // Today (the sidebar item, File → Today, Cmd+T): open today's journal
  // entry, or create it. The list shows the Journal folder, with today's
  // entry selected.
  const openToday = useCallback(async () => {
    const entry = await window.api.entries.openToday()
    // Clear the list only when coming from another selection, so a second
    // Today does not blank it.
    if (selectionRef.current.kind !== 'today') setItems(null)
    setSelection({ kind: 'today' })
    setSelectedId(entry.id)
    refresh()
  }, [refresh])
  useEffect(() => window.api.onMenu('menu:today', () => void openToday()), [openToday])

  // At launch: read the settings once. The body font (serif or sans) is set;
  // the Settings window (#18) will change it live. The inspector opens as it
  // was left. The last sidebar selection and entry reopen; when that entry is
  // gone or deleted, Today opens instead (see launchPlan).
  useEffect(() => {
    const launch = async (): Promise<void> => {
      const settings = await window.api.settings.get()
      document.documentElement.dataset.bodyFont = settings.bodyFont
      setInspectorOpen(settings.inspectorOpen)
      const saved = settings.lastOpen
      const [entry, folders] = await Promise.all([
        saved?.entryId ? window.api.entries.get(saved.entryId) : Promise.resolve(null),
        window.api.folders.list()
      ])
      const plan = launchPlan(saved, entry, folders.map((f) => f.id))
      if (plan.kind === 'today') {
        await openToday()
      } else {
        setSelection(plan.selection)
        setSelectedId(plan.entryId)
      }
    }
    launch()
      .catch((error) => console.error('Launch restore failed:', error))
      .finally(() => setLaunched(true))
  }, [openToday])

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
    const load = async (): Promise<ListItem[]> => {
      switch (selection.kind) {
        case 'thoughts':
          return thoughtItems(await window.api.thoughts.list())
        case 'trash':
          return entryItems(await window.api.entries.listTrashed(), 'deletedAt')
        case 'today': {
          const entries = await window.api.entries.listJournal(sort)
          return entryItems(entries, sort === 'created' ? 'createdAt' : 'updatedAt')
        }
        case 'all':
        case 'folder': {
          const folderId = selection.kind === 'folder' ? selection.id : null
          const entries = await window.api.entries.list(folderId, sort)
          return entryItems(entries, sort === 'created' ? 'createdAt' : 'updatedAt')
        }
      }
    }
    load().then((next) => {
      if (!current) return
      setItems(next)
      // Keep the open entry when it is in the new list; otherwise open the first.
      setSelectedId((id) => (next.some((i) => i.id === id) ? id : next[0]?.id ?? null))
    })
    return () => {
      current = false
    }
  }, [launched, selection, sort, refreshToken])

  function selectSidebar(next: SidebarSelection): void {
    if (next.kind === 'today') {
      void openToday()
      return
    }
    setItems(null)
    setSelection(next)
  }

  function changeSort(next: EntrySort): void {
    localStorage.setItem(SORT_KEY, next)
    setSort(next)
  }

  function toggleSidebar(): void {
    setSidebarHidden((hidden) => {
      localStorage.setItem(SIDEBAR_KEY, hidden ? '0' : '1')
      return !hidden
    })
  }

  const newEntry = useCallback(async () => {
    const folderId = folderForNewEntry(selection)
    const entry = await window.api.entries.create({ title: '', body: '', brainstorm: null, folderId })
    // Thoughts and Recently Deleted do not list entries, and Today lists the
    // journal only, so show the new one in All Entries.
    if (selection.kind === 'thoughts' || selection.kind === 'trash' || selection.kind === 'today') {
      setSelection({ kind: 'all' })
    }
    setSelectedId(entry.id)
    refresh()
  }, [selection, refresh])

  useEffect(() => window.api.onMenu('menu:new-entry', () => void newEntry()), [newEntry])

  async function showEntryMenu(item: ListItem, e: React.MouseEvent): Promise<void> {
    e.preventDefault()
    setSelectedId(item.id)
    if (selection.kind === 'thoughts') return
    if (selection.kind === 'trash') {
      const choice = await window.api.popupMenu([{ id: 'restore', label: 'Restore' }])
      if (choice === 'restore') await window.api.entries.restore(item.id)
    } else {
      const choice = await window.api.popupMenu([{ id: 'delete', label: 'Delete' }])
      if (choice === 'delete') await window.api.entries.trash(item.id)
    }
    refresh()
  }

  const isEntryList = selection.kind !== 'thoughts'
  const openEntryId = isEntryList ? selectedId : null

  // Save the selection and the open entry on each change, for the next
  // launch. Only once the list matches the selection: while it loads, the
  // open entry may still be one from the previous list.
  useEffect(() => {
    if (!launched || items === null) return
    void window.api.view.setLastOpen({ selection, entryId: openEntryId })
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
  const canSort = selection.kind === 'all' || selection.kind === 'folder' || selection.kind === 'today'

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
        />
      )}
      {!focusMode && (
        <EntryList
          title={listTitle(selection, folders)}
          items={items}
          grouped={canSort ? sort !== 'title' : true}
          sort={canSort ? sort : undefined}
          onSortChange={changeSort}
          onNewEntry={selection.kind === 'trash' || selection.kind === 'thoughts' ? undefined : () => void newEntry()}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onItemContextMenu={(item, e) => void showEntryMenu(item, e)}
          emptyText={
            selection.kind === 'thoughts'
              ? 'No Thoughts'
              : selection.kind === 'trash'
                ? 'No Deleted Entries'
                : 'No Entries'
          }
          insetForTrafficLights={sidebarHidden}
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
      <EditorPane
        entryId={openEntryId}
        refreshToken={refreshToken}
        onSaved={refresh}
        insetForTrafficLights={focusMode}
        inspectorOpen={!!inspectorOpen && !focusMode}
        onToggleInspector={focusMode ? undefined : toggleInspector}
        onCreateCheckpoint={openCheckpointSheet}
        previewRevisionId={previewRevisionId}
        onEndPreview={() => setPreviewRevisionId(null)}
      />
      {inspectorOpen && !focusMode && (
        <Inspector
          entryId={openEntryId}
          folders={folders}
          refreshToken={refreshToken}
          onFolderChanged={refresh}
          previewRevisionId={previewRevisionId}
          onPreview={setPreviewRevisionId}
        />
      )}
      {checkpointOpen && (
        <CheckpointSheet onCreate={createCheckpoint} onCancel={() => setCheckpointOpen(false)} />
      )}
    </div>
  )
}

export default App
