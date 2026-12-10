import { useEffect, useState } from 'react'
import type { Folder, ThemeSource, ThemeState } from '../../shared/types'
import type { Route } from '@renderer/lib/route'
import { EntryListView } from '@renderer/views/EntryListView'
import { EntryPage } from '@renderer/views/EntryPage'
import { SettingsView } from '@renderer/views/SettingsView'
import { Sidebar } from '@renderer/components/Sidebar'

function App(): JSX.Element {
  const [folders, setFolders] = useState<Folder[]>([])
  const [route, setRoute] = useState<Route>({ kind: 'folder', id: null })
  const [openEntry, setOpenEntry] = useState<{ id: number } | 'new' | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [fullWidth, setFullWidth] = useState(false)
  const [themeState, setThemeState] = useState<ThemeState | null>(null)

  useEffect(() => {
    window.api.folders.list().then(setFolders)
  }, [refreshToken])

  useEffect(() => {
    window.api.theme.get().then(setThemeState)
    const offThemeUpdate = window.api.theme.onUpdate(({ shouldUseDarkColors }) => {
      setThemeState((s) => (s ? { ...s, shouldUseDarkColors } : s))
    })
    return offThemeUpdate
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeState?.shouldUseDarkColors ?? false)
  }, [themeState?.shouldUseDarkColors])

  async function setThemeSource(source: ThemeSource): Promise<void> {
    await window.api.theme.set(source)
    setThemeState(await window.api.theme.get())
  }

  const selectRoute = (r: Route): void => {
    setOpenEntry(null)
    setRoute(r)
  }

  const selectFolder = (id: number | null): void => selectRoute({ kind: 'folder', id })

  const closeEntry = (): void => {
    setOpenEntry(null)
    setRefreshToken((t) => t + 1)
  }

  useEffect(() => {
    const offNewEntry = window.api.onMenu('menu:new-entry', () => setOpenEntry('new'))
    return offNewEntry
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key !== 'Escape') return
      if (openEntry) closeEntry()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openEntry])

  const selectedFolder =
    route.kind === 'folder' ? folders.find((f) => f.id === route.id) ?? null : null
  const selectedFolderId = route.kind === 'folder' ? route.id : null

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden">
      <div className="h-9 shrink-0" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} />
      <div className="flex flex-1 min-h-0">
        <Sidebar
          folders={folders}
          route={route}
          onSelectSettings={() => selectRoute({ kind: 'settings' })}
          onSelectFolder={selectFolder}
          onFoldersChanged={() => setRefreshToken((t) => t + 1)}
        />
        <main className="flex-1 overflow-y-auto">
          <div className={fullWidth ? 'max-w-6xl mx-auto px-12 py-10' : 'max-w-2xl mx-auto px-12 py-10'}>
            {openEntry ? (
              <EntryPage
                entry={openEntry}
                folders={folders}
                currentFolderId={selectedFolderId}
                onDone={closeEntry}
                onSaved={() => setRefreshToken((t) => t + 1)}
                onFullWidthChange={setFullWidth}
              />
            ) : route.kind === 'settings' ? (
              <SettingsView
                themeSource={themeState?.themeSource ?? 'system'}
                onSetTheme={setThemeSource}
              />
            ) : (
              <EntryListView
                folder={selectedFolder}
                refreshToken={refreshToken}
                onOpenEntry={(id) => setOpenEntry({ id })}
                onNewEntry={() => setOpenEntry('new')}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

export default App
