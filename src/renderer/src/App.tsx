import { useCallback, useEffect, useState } from 'react'
import type { EntrySort, Folder, Thought } from '../../shared/types'
import { Sidebar } from '@renderer/components/Sidebar'
import { EntryList, entryItems, type ListItem } from '@renderer/components/EntryList'
import { EditorPane } from '@renderer/components/EditorPane'
import { Inspector } from '@renderer/components/Inspector'
import { SidebarLeftIcon } from '@renderer/components/icons'
import { followAppearance } from '@renderer/lib/appearance'
import { dateGroupLabel, parseDbDate } from '@renderer/lib/date'
import { folderForNewEntry, type SidebarSelection } from '@renderer/lib/selection'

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
  const [sort, setSort] = useState<EntrySort>(storedSort)
  const [items, setItems] = useState<ListItem[] | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [sidebarHidden, setSidebarHidden] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1')
  const [focusMode, setFocusMode] = useState(false)
  // Null until the saved state is read, so the first load never writes it back.
  const [inspectorOpen, setInspectorOpen] = useState<boolean | null>(null)

  const refresh = useCallback(() => setRefreshToken((t) => t + 1), [])

  useEffect(() => followAppearance(), [])

  // The body font (serif or sans) is read once at start; the Settings
  // window (#18) will change it live. The inspector opens as it was left.
  useEffect(() => {
    window.api.settings.get().then((settings) => {
      document.documentElement.dataset.bodyFont = settings.bodyFont
      setInspectorOpen(settings.inspectorOpen)
    })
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
  useEffect(() => {
    void window.api.view.setFocusMode(focusMode)
  }, [focusMode])

  useEffect(() => {
    window.api.folders.list().then(setFolders)
    window.api.thoughts.count().then(setThoughtCount)
  }, [refreshToken])

  // Load the list for the sidebar selection.
  useEffect(() => {
    let current = true
    const load = async (): Promise<ListItem[]> => {
      switch (selection.kind) {
        case 'thoughts':
          return thoughtItems(await window.api.thoughts.list())
        case 'trash':
          return entryItems(await window.api.entries.listTrashed(), 'deletedAt')
        case 'today': {
          // A stand-in until #14: the entries changed today.
          const entries = await window.api.entries.list(null, 'modified')
          return entryItems(
            entries.filter((e) => dateGroupLabel(parseDbDate(e.updatedAt)) === 'Today'),
            'updatedAt'
          )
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
  }, [selection, sort, refreshToken])

  function selectSidebar(next: SidebarSelection): void {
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
    // Thoughts and Recently Deleted do not list entries, so show the new one in All Entries.
    if (selection.kind === 'thoughts' || selection.kind === 'trash') setSelection({ kind: 'all' })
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
  const canSort = selection.kind === 'all' || selection.kind === 'folder'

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
          grouped={canSort ? sort !== 'title' : selection.kind !== 'today'}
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
        entryId={isEntryList ? selectedId : null}
        refreshToken={refreshToken}
        onSaved={refresh}
        insetForTrafficLights={focusMode}
        inspectorOpen={!!inspectorOpen && !focusMode}
        onToggleInspector={focusMode ? undefined : toggleInspector}
      />
      {inspectorOpen && !focusMode && (
        <Inspector
          entryId={isEntryList ? selectedId : null}
          folders={folders}
          refreshToken={refreshToken}
          onFolderChanged={refresh}
        />
      )}
    </div>
  )
}

export default App
