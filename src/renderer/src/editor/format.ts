import type { Editor } from '@tiptap/core'

// The formatting commands, shared by the floating toolbar, the Format (Aa)
// popover, and (in #18) the Format menu. Each names its shortcut, so the UI
// teaches it.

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
    shortcut: '⌥⌘1',
    isActive: (e) => e.isActive('heading', { level: 1 }),
    run: (e) => chain(e).setHeading({ level: 1 }).run()
  },
  {
    id: 'heading',
    label: 'Heading',
    shortcut: '⌥⌘2',
    isActive: (e) => e.isActive('heading', { level: 2 }),
    run: (e) => chain(e).setHeading({ level: 2 }).run()
  },
  {
    id: 'subheading',
    label: 'Subheading',
    shortcut: '⌥⌘3',
    isActive: (e) => e.isActive('heading', { level: 3 }),
    run: (e) => chain(e).setHeading({ level: 3 }).run()
  },
  {
    id: 'body',
    label: 'Body',
    shortcut: '⌥⌘0',
    isActive: (e) => e.isActive('paragraph') && !e.isActive('codeBlock'),
    run: (e) => chain(e).setParagraph().run()
  }
]

export const INLINE_STYLES: FormatCommand[] = [
  {
    id: 'bold',
    label: 'Bold',
    shortcut: '⌘B',
    isActive: (e) => e.isActive('bold'),
    run: (e) => chain(e).toggleBold().run()
  },
  {
    id: 'italic',
    label: 'Italic',
    shortcut: '⌘I',
    isActive: (e) => e.isActive('italic'),
    run: (e) => chain(e).toggleItalic().run()
  },
  {
    id: 'strike',
    label: 'Strikethrough',
    shortcut: '⇧⌘X',
    isActive: (e) => e.isActive('strike'),
    run: (e) => chain(e).toggleStrike().run()
  },
  {
    id: 'code',
    label: 'Code',
    shortcut: '⌘E',
    isActive: (e) => e.isActive('code'),
    run: (e) => chain(e).toggleCode().run()
  }
]

export const LIST_STYLES: FormatCommand[] = [
  {
    id: 'bulletList',
    label: 'Bulleted List',
    shortcut: '⇧⌘8',
    isActive: (e) => e.isActive('bulletList'),
    run: (e) => chain(e).toggleBulletList().run()
  },
  {
    id: 'orderedList',
    label: 'Numbered List',
    shortcut: '⇧⌘7',
    isActive: (e) => e.isActive('orderedList'),
    run: (e) => chain(e).toggleOrderedList().run()
  },
  {
    id: 'taskList',
    label: 'Checklist',
    shortcut: '⇧⌘9',
    isActive: (e) => e.isActive('taskList'),
    run: (e) => chain(e).toggleTaskList().run()
  }
]

export const BLOCK_INSERTS: FormatCommand[] = [
  {
    id: 'blockquote',
    label: 'Quote',
    shortcut: '⇧⌘B',
    isActive: (e) => e.isActive('blockquote'),
    run: (e) => chain(e).toggleBlockquote().run()
  },
  {
    id: 'codeBlock',
    label: 'Code Block',
    shortcut: '⌥⌘C',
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
export const LINK_SHORTCUT = '⇧⌘K'

/** A typed URL as a link target: adds https:// to a bare domain. */
export function normalizeHref(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return `mailto:${trimmed}`
  return `https://${trimmed}`
}
