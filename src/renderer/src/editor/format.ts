import type { Editor } from '@tiptap/core'
import { formatShortcut } from '../../../shared/shortcuts'

// The formatting commands, shared by the floating toolbar, the Format (Aa)
// popover, and the Format menu (which runs them by id). Each names its
// shortcut, from the menu's table (shared/shortcuts.ts), so the UI teaches it.

export interface FormatCommand {
  id: string
  label: string
  /** The shortcut as macOS shows it. */
  shortcut?: string
  isActive: (editor: Editor) => boolean
  run: (editor: Editor) => void
}

const chain = (editor: Editor) => editor.chain().focus()

export const BLOCK_STYLES: FormatCommand[] = [
  {
    id: 'title',
    label: 'Title',
    shortcut: formatShortcut('title'),
    isActive: (e) => e.isActive('heading', { level: 1 }),
    run: (e) => chain(e).setHeading({ level: 1 }).run()
  },
  {
    id: 'heading',
    label: 'Heading',
    shortcut: formatShortcut('heading'),
    isActive: (e) => e.isActive('heading', { level: 2 }),
    run: (e) => chain(e).setHeading({ level: 2 }).run()
  },
  {
    id: 'subheading',
    label: 'Subheading',
    shortcut: formatShortcut('subheading'),
    isActive: (e) => e.isActive('heading', { level: 3 }),
    run: (e) => chain(e).setHeading({ level: 3 }).run()
  },
  {
    id: 'body',
    label: 'Body',
    shortcut: formatShortcut('body'),
    isActive: (e) => e.isActive('paragraph') && !e.isActive('codeBlock'),
    run: (e) => chain(e).setParagraph().run()
  }
]

export const INLINE_STYLES: FormatCommand[] = [
  {
    id: 'bold',
    label: 'Bold',
    shortcut: formatShortcut('bold'),
    isActive: (e) => e.isActive('bold'),
    run: (e) => chain(e).toggleBold().run()
  },
  {
    id: 'italic',
    label: 'Italic',
    shortcut: formatShortcut('italic'),
    isActive: (e) => e.isActive('italic'),
    run: (e) => chain(e).toggleItalic().run()
  },
  {
    id: 'strike',
    label: 'Strikethrough',
    shortcut: formatShortcut('strike'),
    isActive: (e) => e.isActive('strike'),
    run: (e) => chain(e).toggleStrike().run()
  },
  {
    id: 'code',
    label: 'Code',
    shortcut: formatShortcut('code'),
    isActive: (e) => e.isActive('code'),
    run: (e) => chain(e).toggleCode().run()
  }
]

export const LIST_STYLES: FormatCommand[] = [
  {
    id: 'bulletList',
    label: 'Bulleted List',
    shortcut: formatShortcut('bulletList'),
    isActive: (e) => e.isActive('bulletList'),
    run: (e) => chain(e).toggleBulletList().run()
  },
  {
    id: 'orderedList',
    label: 'Numbered List',
    shortcut: formatShortcut('orderedList'),
    isActive: (e) => e.isActive('orderedList'),
    run: (e) => chain(e).toggleOrderedList().run()
  },
  {
    id: 'taskList',
    label: 'Checklist',
    shortcut: formatShortcut('taskList'),
    isActive: (e) => e.isActive('taskList'),
    run: (e) => chain(e).toggleTaskList().run()
  }
]

export const BLOCK_INSERTS: FormatCommand[] = [
  {
    id: 'blockquote',
    label: 'Quote',
    shortcut: formatShortcut('blockquote'),
    isActive: (e) => e.isActive('blockquote'),
    run: (e) => chain(e).toggleBlockquote().run()
  },
  {
    id: 'codeBlock',
    label: 'Code Block',
    shortcut: formatShortcut('codeBlock'),
    isActive: (e) => e.isActive('codeBlock'),
    run: (e) => chain(e).toggleCodeBlock().run()
  },
  {
    id: 'divider',
    label: 'Divider',
    isActive: () => false,
    run: (e) => chain(e).setHorizontalRule().run()
  }
]

/** Cmd+K is Quick Open (#16), so Link is Shift+Cmd+K. */
export const LINK_SHORTCUT = formatShortcut('link') as string

/** Every command, so the Format menu can run one by id. */
export const FORMAT_COMMANDS: FormatCommand[] = [...BLOCK_STYLES, ...INLINE_STYLES, ...LIST_STYLES, ...BLOCK_INSERTS]

/** A typed URL as a link target: adds https:// to a bare domain. */
export function normalizeHref(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return `mailto:${trimmed}`
  return `https://${trimmed}`
}
