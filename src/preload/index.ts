import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  Entry,
  EntryInput,
  EntrySummary,
  Folder,
  ImportedMedia,
  Revision,
  RevisionDetail,
  Thought,
  ThemeSource,
  ThemeState,
  Settings
} from '../shared/types'

// Set by the main process; see createWindow.
const mediaBaseUrl =
  process.argv.find((arg) => arg.startsWith('--media-base-url='))?.slice('--media-base-url='.length) ?? ''

const MENU_CHANNELS = ['menu:new-entry', 'menu:save'] as const
type MenuChannel = (typeof MENU_CHANNELS)[number]

const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:getVersion'),
  entries: {
    list: (folderId: number | null): Promise<EntrySummary[]> =>
      ipcRenderer.invoke('entries:list', folderId),
    get: (id: number): Promise<Entry | null> => ipcRenderer.invoke('entries:get', id),
    create: (input: EntryInput): Promise<Entry> => ipcRenderer.invoke('entries:create', input),
    update: (id: number, input: EntryInput): Promise<Entry> =>
      ipcRenderer.invoke('entries:update', id, input),
    updateBrainstorm: (id: number, text: string): Promise<void> =>
      ipcRenderer.invoke('entries:updateBrainstorm', id, text),
    trash: (id: number): Promise<void> => ipcRenderer.invoke('entries:trash', id),
    restore: (id: number): Promise<void> => ipcRenderer.invoke('entries:restore', id),
    delete: (id: number): Promise<void> => ipcRenderer.invoke('entries:delete', id),
    listRevisions: (entryId: number): Promise<Revision[]> =>
      ipcRenderer.invoke('entries:listRevisions', entryId),
    getRevision: (entryId: number, revisionId: number): Promise<RevisionDetail | null> =>
      ipcRenderer.invoke('entries:getRevision', entryId, revisionId),
    revertToRevision: (entryId: number, revisionId: number): Promise<Entry> =>
      ipcRenderer.invoke('entries:revertToRevision', entryId, revisionId)
  },
  folders: {
    list: (): Promise<Folder[]> => ipcRenderer.invoke('folders:list'),
    create: (name: string): Promise<Folder> => ipcRenderer.invoke('folders:create', name),
    rename: (id: number, name: string): Promise<void> => ipcRenderer.invoke('folders:rename', id, name),
    delete: (id: number): Promise<void> => ipcRenderer.invoke('folders:delete', id),
    reorder: (orderedIds: number[]): Promise<void> => ipcRenderer.invoke('folders:reorder', orderedIds),
    contextMenu: (): Promise<'rename' | 'delete' | null> => ipcRenderer.invoke('folders:contextMenu')
  },
  thoughts: {
    list: (): Promise<Thought[]> => ipcRenderer.invoke('thoughts:list'),
    create: (text: string): Promise<Thought> => ipcRenderer.invoke('thoughts:create', text)
  },
  media: {
    baseUrl: mediaBaseUrl,
    import: (sourcePath: string): Promise<ImportedMedia> =>
      ipcRenderer.invoke('media:import', sourcePath),
    getPathForFile: (file: File): string => webUtils.getPathForFile(file)
  },
  onMenu: (channel: MenuChannel, callback: () => void): (() => void) => {
    if (!MENU_CHANNELS.includes(channel)) throw new Error(`Unknown menu channel: ${channel}`)
    const listener = (): void => callback()
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  theme: {
    get: (): Promise<ThemeState> => ipcRenderer.invoke('theme:get'),
    set: (source: ThemeSource): Promise<void> => ipcRenderer.invoke('theme:set', source),
    onUpdate: (callback: (state: { shouldUseDarkColors: boolean }) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: { shouldUseDarkColors: boolean }): void =>
        callback(state)
      ipcRenderer.on('theme:updated', listener)
      return () => ipcRenderer.removeListener('theme:updated', listener)
    }
  },
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<Settings>): Promise<Settings> =>
      ipcRenderer.invoke('settings:update', patch)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
