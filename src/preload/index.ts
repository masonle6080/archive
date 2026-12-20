import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  AppearanceState,
  BodyFont,
  ConfirmOptions,
  Entry,
  EntryContent,
  EntryInput,
  EntrySort,
  EntrySummary,
  Folder,
  LastOpen,
  ImportedMedia,
  PopupMenuItem,
  Revision,
  RevisionDetail,
  SearchScope,
  ShortcutGroup,
  Thought,
  ThemeSource,
  TranscriptResult,
  Settings
} from '../shared/types'

// Set by the main process; see createWindow.
const mediaBaseUrl =
  process.argv.find((arg) => arg.startsWith('--media-base-url='))?.slice('--media-base-url='.length) ?? ''

const MENU_CHANNELS = [
  'menu:new-entry',
  'menu:now',
  'menu:reset-now',
  'menu:toggle-focus',
  'menu:exit-focus',
  'menu:toggle-inspector',
  'menu:save',
  'menu:checkpoint',
  'menu:find',
  'menu:quick-open',
  'menu:new-thought',
  'menu:toggle-sidebar',
  'menu:help'
] as const
type MenuChannel = (typeof MENU_CHANNELS)[number]

const appearance = {
  get: (): Promise<AppearanceState> => ipcRenderer.invoke('appearance:get'),
  setTheme: (source: ThemeSource): Promise<void> => ipcRenderer.invoke('theme:set', source),
  setBodyFont: (bodyFont: BodyFont): Promise<void> => ipcRenderer.invoke('bodyFont:set', bodyFont),
  onUpdate: (callback: (state: AppearanceState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppearanceState): void => callback(state)
    ipcRenderer.on('appearance:updated', listener)
    return () => ipcRenderer.removeListener('appearance:updated', listener)
  }
}

const api = {
  entries: {
    list: (folderId: number | null, sort?: EntrySort): Promise<EntrySummary[]> =>
      ipcRenderer.invoke('entries:list', folderId, sort),
    /** Entries in a scope whose title or visible body text contains the query, in any case. */
    search: (query: string, scope: SearchScope, sort?: EntrySort): Promise<EntrySummary[]> =>
      ipcRenderer.invoke('entries:search', query, scope, sort),
    listTrashed: (): Promise<EntrySummary[]> => ipcRenderer.invoke('entries:listTrashed'),
    /** The Now page; created on first open. */
    openNow: (): Promise<Entry> => ipcRenderer.invoke('entries:openNow'),
    /** Keeps the Now page as a named checkpoint, then empties it. */
    resetNow: (name: string): Promise<Entry> => ipcRenderer.invoke('entries:resetNow', name),
    get: (id: number): Promise<Entry | null> => ipcRenderer.invoke('entries:get', id),
    create: (input: EntryInput): Promise<Entry> => ipcRenderer.invoke('entries:create', input),
    /** Saves the title and body only; the brainstorm and folder stay as stored. */
    updateContent: (id: number, content: EntryContent): Promise<Entry> =>
      ipcRenderer.invoke('entries:updateContent', id, content),
    /** Ends the entry's editing session: one snapshot if the text changed. */
    endSession: (id: number): Promise<void> => ipcRenderer.invoke('entries:endSession', id),
    createCheckpoint: (id: number, name: string): Promise<Revision> =>
      ipcRenderer.invoke('entries:createCheckpoint', id, name),
    /** Moves an entry to a folder, or out of every folder with null. */
    moveToFolder: (id: number, folderId: number | null): Promise<void> =>
      ipcRenderer.invoke('entries:moveToFolder', id, folderId),
    updateBrainstorm: (id: number, text: string): Promise<void> =>
      ipcRenderer.invoke('entries:updateBrainstorm', id, text),
    /** Moves entries to a folder, or out of every folder with null; all or none. */
    moveEntries: (ids: number[], folderId: number | null): Promise<void> =>
      ipcRenderer.invoke('entries:moveEntries', ids, folderId),
    /** Moves entries to Recently Deleted. */
    trashEntries: (ids: number[]): Promise<void> => ipcRenderer.invoke('entries:trashEntries', ids),
    /** Brings entries back from Recently Deleted. */
    restoreEntries: (ids: number[]): Promise<void> =>
      ipcRenderer.invoke('entries:restoreEntries', ids),
    /** Deletes entries for good (Delete Now). */
    deleteEntries: (ids: number[]): Promise<void> => ipcRenderer.invoke('entries:deleteEntries', ids),
    /** A copy of an entry: "<title> copy", same body, brainstorm, and folder. */
    duplicate: (id: number): Promise<Entry> => ipcRenderer.invoke('entries:duplicate', id),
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
    reorder: (orderedIds: number[]): Promise<void> => ipcRenderer.invoke('folders:reorder', orderedIds)
  },
  thoughts: {
    list: (): Promise<Thought[]> => ipcRenderer.invoke('thoughts:list'),
    /** Stores a thought, trimmed; blank text is refused. */
    create: (text: string): Promise<Thought> => ipcRenderer.invoke('thoughts:create', text),
    /** Replaces a thought's text, trimmed; blank text is refused. */
    update: (id: number, text: string): Promise<Thought> =>
      ipcRenderer.invoke('thoughts:update', id, text),
    /** Deletes thoughts for good. */
    delete: (ids: number[]): Promise<void> => ipcRenderer.invoke('thoughts:delete', ids),
    /** A new entry from a thought (first line: title, rest: body); the thought is removed. */
    promote: (id: number, folderId: number | null): Promise<Entry> =>
      ipcRenderer.invoke('thoughts:promote', id, folderId),
    count: (): Promise<number> => ipcRenderer.invoke('thoughts:count')
  },
  media: {
    baseUrl: mediaBaseUrl,
    import: (sourcePath: string): Promise<ImportedMedia> =>
      ipcRenderer.invoke('media:import', sourcePath),
    importData: (name: string, data: Uint8Array): Promise<ImportedMedia> =>
      ipcRenderer.invoke('media:importData', name, data),
    importRecording: (name: string, data: Uint8Array): Promise<ImportedMedia> =>
      ipcRenderer.invoke('media:importRecording', name, data),
    getPathForFile: (file: File): string => webUtils.getPathForFile(file),
    choose: (): Promise<string[]> => ipcRenderer.invoke('media:choose'),
    info: (fileName: string): Promise<{ duration: number | null }> => ipcRenderer.invoke('media:info', fileName),
    transcribe: (fileName: string): Promise<TranscriptResult> =>
      ipcRenderer.invoke('media:transcribe', fileName),
    showInFinder: (fileName: string): Promise<void> => ipcRenderer.invoke('media:showInFinder', fileName),
    copy: (fileName: string): Promise<void> => ipcRenderer.invoke('media:copy', fileName)
  },
  view: {
    /** Tells the main process the focus state, for the View menu label. */
    setFocusMode: (on: boolean): Promise<void> => ipcRenderer.invoke('view:setFocusMode', on),
    /** Tells the main process the sidebar state, for the View menu label. */
    setSidebarHidden: (hidden: boolean): Promise<void> =>
      ipcRenderer.invoke('view:setSidebarHidden', hidden),
    /** Tells the main process whether the body editor has the focus, to enable the Format menu. */
    setEditorFocused: (focused: boolean): Promise<void> =>
      ipcRenderer.invoke('view:setEditorFocused', focused),
    /** Tells the main process whether the Now page shows with text, to enable Reset Now…. */
    setCanResetNow: (can: boolean): Promise<void> => ipcRenderer.invoke('view:setCanResetNow', can),
    /** Tells the main process the inspector state, to save it and label the menu. */
    setInspectorOpen: (open: boolean): Promise<void> =>
      ipcRenderer.invoke('view:setInspectorOpen', open),
    /** Saves the sidebar selection and the open entry, for the next launch. */
    setLastOpen: (lastOpen: LastOpen): Promise<void> =>
      ipcRenderer.invoke('view:setLastOpen', lastOpen)
  },
  /** Shows a native menu at the mouse; resolves to the chosen item id, or null. */
  popupMenu: (items: PopupMenuItem[]): Promise<string | null> =>
    ipcRenderer.invoke('menu:popup', items),
  /** Shows a native confirmation sheet; resolves to true when confirmed. */
  confirm: (options: ConfirmOptions): Promise<boolean> => ipcRenderer.invoke('dialog:confirm', options),
  /**
   * Runs `flush` when the main process asks for every pending edit to be
   * saved (before the window closes or the app quits), then reports back.
   */
  onFlushRequest: (flush: () => Promise<void>): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, id: string): void => {
      flush()
        .catch((error) => console.error('Flush failed:', error))
        .finally(() => ipcRenderer.send('app:flushed', id))
    }
    ipcRenderer.on('app:flush', listener)
    return () => ipcRenderer.removeListener('app:flush', listener)
  },
  onMenu: (channel: MenuChannel, callback: () => void): (() => void) => {
    if (!MENU_CHANNELS.includes(channel)) throw new Error(`Unknown menu channel: ${channel}`)
    const listener = (): void => callback()
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  /** Format → <item>: the editor command id (editor/format.ts), or `link`. */
  onFormat: (callback: (id: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, id: string): void => callback(id)
    ipcRenderer.on('menu:format', listener)
    return () => ipcRenderer.removeListener('menu:format', listener)
  },
  help: {
    /** Each menu's shortcuts, as the menu bar shows them. */
    shortcuts: (): Promise<ShortcutGroup[]> => ipcRenderer.invoke('help:shortcuts')
  },
  appearance,
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke('settings:get')
  }
}

// The Settings window gets only the appearance API: it reads and changes
// the theme and body font, and cannot reach the archive. (The main process
// still answers every channel; this keeps the window's surface small.)
const isSettingsWindow = process.argv.includes('--archive-window=settings')
const exposed = isSettingsWindow ? { appearance } : api

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', exposed)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = exposed
}
