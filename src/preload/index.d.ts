import { ElectronAPI } from '@electron-toolkit/preload'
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

type MenuChannel =
  | 'menu:new-entry'
  | 'menu:now'
  | 'menu:reset-now'
  | 'menu:toggle-focus'
  | 'menu:exit-focus'
  | 'menu:toggle-inspector'
  | 'menu:save'
  | 'menu:checkpoint'
  | 'menu:find'
  | 'menu:quick-open'
  | 'menu:new-thought'
  | 'menu:toggle-sidebar'
  | 'menu:help'

interface Api {
  entries: {
    /** Entries not in the trash, sorted; all of them when `folderId` is null. */
    list: (folderId: number | null, sort?: EntrySort) => Promise<EntrySummary[]>
    /** Entries in a scope whose title or visible body text contains the query, in any case. */
    search: (query: string, scope: SearchScope, sort?: EntrySort) => Promise<EntrySummary[]>
    /** Entries in Recently Deleted, most recently deleted first. */
    listTrashed: () => Promise<EntrySummary[]>
    /** The Now page; created on first open. */
    openNow: () => Promise<Entry>
    /** Keeps the Now page as a named checkpoint, then empties it. */
    resetNow: (name: string) => Promise<Entry>
    get: (id: number) => Promise<Entry | null>
    create: (input: EntryInput) => Promise<Entry>
    /** Saves the title and body only; the brainstorm and folder stay as stored. */
    updateContent: (id: number, content: EntryContent) => Promise<Entry>
    /** Ends the entry's editing session: one snapshot if the text changed. */
    endSession: (id: number) => Promise<void>
    /** Stores the current title and body as a named checkpoint. */
    createCheckpoint: (id: number, name: string) => Promise<Revision>
    /** Moves an entry to a folder, or out of every folder with null. */
    moveToFolder: (id: number, folderId: number | null) => Promise<void>
    updateBrainstorm: (id: number, text: string) => Promise<void>
    /** Moves entries to a folder, or out of every folder with null; all or none. */
    moveEntries: (ids: number[], folderId: number | null) => Promise<void>
    /** Moves entries to Recently Deleted. */
    trashEntries: (ids: number[]) => Promise<void>
    /** Brings entries back from Recently Deleted. */
    restoreEntries: (ids: number[]) => Promise<void>
    /** Deletes entries for good (Delete Now). */
    deleteEntries: (ids: number[]) => Promise<void>
    /** A copy of an entry: "<title> copy", same body, brainstorm, and folder. */
    duplicate: (id: number) => Promise<Entry>
    listRevisions: (entryId: number) => Promise<Revision[]>
    getRevision: (entryId: number, revisionId: number) => Promise<RevisionDetail | null>
    revertToRevision: (entryId: number, revisionId: number) => Promise<Entry>
  }
  folders: {
    list: () => Promise<Folder[]>
    create: (name: string) => Promise<Folder>
    rename: (id: number, name: string) => Promise<void>
    delete: (id: number) => Promise<void>
    reorder: (orderedIds: number[]) => Promise<void>
  }
  thoughts: {
    list: () => Promise<Thought[]>
    /** Stores a thought, trimmed; blank text is refused. */
    create: (text: string) => Promise<Thought>
    /** Replaces a thought's text, trimmed; blank text is refused. */
    update: (id: number, text: string) => Promise<Thought>
    /** Deletes thoughts for good. */
    delete: (ids: number[]) => Promise<void>
    /** A new entry from a thought (first line: title, rest: body); the thought is removed. */
    promote: (id: number, folderId: number | null) => Promise<Entry>
    count: () => Promise<number>
  }
  media: {
    /** `http://127.0.0.1:<port>/<secret>/`; append an encoded file name, or `thumbs/` and one. */
    baseUrl: string
    import: (sourcePath: string) => Promise<ImportedMedia>
    /** Imports media from bytes, for pasted media that has no file. */
    importData: (name: string, data: Uint8Array) => Promise<ImportedMedia>
    /** Imports a video filmed in the app, raised to a normal loudness. */
    importRecording: (name: string, data: Uint8Array) => Promise<ImportedMedia>
    /** The file's path on disk, or '' when it has none. */
    getPathForFile: (file: File) => string
    /** An Open panel (sheet) for images and videos; the chosen paths, or none. */
    choose: () => Promise<string[]>
    /** A video's length in seconds, for the strip badge; makes the thumbnail too. */
    info: (fileName: string) => Promise<{ duration: number | null }>
    /** A video's speech as text; runs on this Mac and can take minutes. */
    transcribe: (fileName: string) => Promise<TranscriptResult>
    showInFinder: (fileName: string) => Promise<void>
    /** Copies an image as image data, or a video as its file. */
    copy: (fileName: string) => Promise<void>
  }
  view: {
    setFocusMode: (on: boolean) => Promise<void>
    /** Tells the main process the sidebar state, for the View menu label. */
    setSidebarHidden: (hidden: boolean) => Promise<void>
    /** Tells the main process whether the body editor has the focus, to enable the Format menu. */
    setEditorFocused: (focused: boolean) => Promise<void>
    /** Tells the main process whether the Now page shows with text, to enable Reset Now…. */
    setCanResetNow: (can: boolean) => Promise<void>
    /** Tells the main process the inspector state, to save it and label the menu. */
    setInspectorOpen: (open: boolean) => Promise<void>
    /** Saves the sidebar selection and the open entry, for the next launch. */
    setLastOpen: (lastOpen: LastOpen) => Promise<void>
  }
  /** Shows a native menu at the mouse; resolves to the chosen item id, or null. */
  popupMenu: (items: PopupMenuItem[]) => Promise<string | null>
  /** Shows a native confirmation sheet; resolves to true when confirmed. */
  confirm: (options: ConfirmOptions) => Promise<boolean>
  /** Runs `flush` when the main process asks for pending edits to be saved. */
  onFlushRequest: (flush: () => Promise<void>) => () => void
  onMenu: (channel: MenuChannel, callback: () => void) => () => void
  /** Format → <item>: the editor command id (editor/format.ts), or `link`. */
  onFormat: (callback: (id: string) => void) => () => void
  help: {
    /** Each menu's shortcuts, as the menu bar shows them. */
    shortcuts: () => Promise<ShortcutGroup[]>
  }
  /** The only part of the API the Settings window has. */
  appearance: {
    get: () => Promise<AppearanceState>
    setTheme: (source: ThemeSource) => Promise<void>
    setBodyFont: (bodyFont: BodyFont) => Promise<void>
    onUpdate: (callback: (state: AppearanceState) => void) => () => void
  }
  settings: {
    get: () => Promise<Settings>
  }
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: Api
  }
}
