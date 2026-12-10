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
}

export interface Entry extends EntrySummary {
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

export interface ThemeState {
  themeSource: ThemeSource
  shouldUseDarkColors: boolean
}

export interface Settings {
  themeSource: ThemeSource
}
