import { ElectronAPI } from '@electron-toolkit/preload'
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

type MenuChannel = 'menu:new-entry' | 'menu:save'

interface Api {
  getVersion: () => Promise<string>
  entries: {
    /** Entries not in the trash; all of them when `folderId` is null. */
    list: (folderId: number | null) => Promise<EntrySummary[]>
    get: (id: number) => Promise<Entry | null>
    create: (input: EntryInput) => Promise<Entry>
    update: (id: number, input: EntryInput) => Promise<Entry>
    updateBrainstorm: (id: number, text: string) => Promise<void>
    trash: (id: number) => Promise<void>
    restore: (id: number) => Promise<void>
    delete: (id: number) => Promise<void>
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
    contextMenu: () => Promise<'rename' | 'delete' | null>
  }
  thoughts: {
    list: () => Promise<Thought[]>
    create: (text: string) => Promise<Thought>
  }
  media: {
    /** `http://127.0.0.1:<port>/<secret>/`; append an encoded file name. */
    baseUrl: string
    import: (sourcePath: string) => Promise<ImportedMedia>
    getPathForFile: (file: File) => string
  }
  onMenu: (channel: MenuChannel, callback: () => void) => () => void
  theme: {
    get: () => Promise<ThemeState>
    set: (source: ThemeSource) => Promise<void>
    onUpdate: (callback: (state: { shouldUseDarkColors: boolean }) => void) => () => void
  }
  settings: {
    get: () => Promise<Settings>
    update: (patch: Partial<Settings>) => Promise<Settings>
  }
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: Api
  }
}
