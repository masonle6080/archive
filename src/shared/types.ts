export type MediaType = 'image' | 'video'

export interface EntrySummary {
  id: number
  title: string
  /** The entry's folder, or null when it has none. */
  folderId: number | null
  createdAt: string
  updatedAt: string
  /** When the entry went to Recently Deleted, or null when it is not trashed. */
  deletedAt: string | null
  /** The first line of body text, without Markdown or media, for the entry list. */
  preview: string
}

/** How the entry list is sorted. */
export type EntrySort = 'modified' | 'created' | 'title'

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

/** The theme and the macOS accent color, pushed to the renderer on change. */
export interface AppearanceState {
  themeSource: ThemeSource
  dark: boolean
  /** The system accent color, `#rrggbb`. */
  accent: string
}

/** One item of a native popup menu. */
export type PopupMenuItem =
  | { type: 'separator' }
  | { type?: 'normal'; id: string; label: string; checked?: boolean; enabled?: boolean }

/** A native confirmation sheet. */
export interface ConfirmOptions {
  message: string
  detail?: string
  confirmLabel: string
}

/** The typeface of entry text: New York (serif) or SF Pro (sans). */
export type BodyFont = 'serif' | 'sans'

export interface Settings {
  themeSource: ThemeSource
  bodyFont: BodyFont
  /** The inspector pane is open. Closed by default. */
  inspectorOpen: boolean
}
