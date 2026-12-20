export type MediaType = 'image' | 'video'

/** An ordinary entry, or the one Now page (see entry-store.ts). */
export type EntryKind = 'entry' | 'now'

export interface EntrySummary {
  id: number
  title: string
  /** The entry's folder, or null when it has none. */
  folderId: number | null
  createdAt: string
  updatedAt: string
  /** When the entry went to Recently Deleted, or null when it is not trashed. */
  deletedAt: string | null
  /** 'now' for the one Now page, which no list shows; 'entry' for every other entry. */
  kind: EntryKind
  /** The first line of body text, without Markdown or media, for the entry list. */
  preview: string
}

/** How the entry list is sorted. */
export type EntrySort = 'modified' | 'created' | 'title'

/**
 * The entries a search looks in: every entry, or one folder. Trashed
 * entries and the Now page are never searched.
 */
export type SearchScope = { kind: 'all' } | { kind: 'folder'; id: number }

export interface Entry extends Omit<EntrySummary, 'preview'> {
  /** Markdown. Media live inline as `archive-media://<file>` references. */
  body: string
  brainstorm: string | null
}

export interface EntryInput {
  title: string
  body: string
  brainstorm: string | null
  folderId: number | null
}

/** What the editor saves: the title and body, never the brainstorm or folder. */
export type EntryContent = Pick<EntryInput, 'title' | 'body'>

export interface ImportedMedia {
  fileName: string
  type: MediaType
}

/** A video's speech as paragraphs, or why there is none, as a message to show. */
export type TranscriptResult = { paragraphs: string[] } | { error: string }

export interface Folder {
  id: number
  name: string
  /** The number of entries in the folder, not counting trashed entries. */
  count: number
}

export type RevisionKind = 'auto' | 'checkpoint'

export interface Revision {
  id: number
  createdAt: string
  kind: RevisionKind
  /** The checkpoint name; null for an `auto` snapshot. */
  name: string | null
  title: string
}

export interface RevisionDetail extends Revision {
  body: string
  brainstorm: string | null
}

export interface Thought {
  id: number
  text: string
  createdAt: string
}

export type ThemeSource = 'system' | 'light' | 'dark'

/** The theme, the macOS accent color, and the body font, pushed to every window on change. */
export interface AppearanceState {
  themeSource: ThemeSource
  dark: boolean
  /** The system accent color, `#rrggbb`. */
  accent: string
  bodyFont: BodyFont
}

/** One menu's shortcuts, for the Help page. */
export interface ShortcutGroup {
  menu: string
  items: { label: string; shortcut: string }[]
}

/** One item of a native popup menu. */
export type PopupMenuItem =
  | { type: 'separator' }
  | { type?: 'normal'; id: string; label: string; checked?: boolean; enabled?: boolean }
  | { type: 'submenu'; label: string; items: PopupMenuItem[]; enabled?: boolean }

/** A native confirmation sheet. */
export interface ConfirmOptions {
  message: string
  detail?: string
  confirmLabel: string
}

/** The typeface of entry text: New York (serif) or SF Pro (sans). */
export type BodyFont = 'serif' | 'sans'

// What the sidebar has selected. The order of the sidebar is fixed:
// Now, All Entries, Thoughts, the folders, Recently Deleted.
export type SidebarSelection =
  | { kind: 'now' }
  | { kind: 'all' }
  | { kind: 'thoughts' }
  | { kind: 'folder'; id: number }
  | { kind: 'trash' }

/** The sidebar selection and the open entry, saved on change for the next launch. */
export interface LastOpen {
  selection: SidebarSelection
  /** The open entry; null when none is open (Now, Thoughts, an empty list). */
  entryId: number | null
}

export interface Settings {
  themeSource: ThemeSource
  bodyFont: BodyFont
  /** The inspector pane is open. Closed by default. */
  inspectorOpen: boolean
  /** What was open when the app last ran; null before the first change. */
  lastOpen: LastOpen | null
}
