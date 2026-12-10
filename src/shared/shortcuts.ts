// Keyboard shortcuts in Electron's accelerator syntax ("Alt+CmdOrCtrl+I"),
// and how macOS writes them ("⌥⌘I"). The main process builds the menu bar
// from these; the editor's Format popover and floating toolbar show the same
// shortcuts, so the two cannot drift apart.

export interface FormatItem {
  /** The editor command id (renderer editor/format.ts), or `link`. */
  id: string
  label: string
  accelerator?: string
}

/**
 * The Format menu. The ids match the editor's commands (editor/format.ts),
 * plus `link`; the shortcuts are the ones the editor handles itself, so a
 * key the editor takes never runs the menu item a second time.
 */
export const FORMAT_ITEMS: (FormatItem | 'separator')[] = [
  { id: 'title', label: 'Title', accelerator: 'Alt+CmdOrCtrl+1' },
  { id: 'heading', label: 'Heading', accelerator: 'Alt+CmdOrCtrl+2' },
  { id: 'subheading', label: 'Subheading', accelerator: 'Alt+CmdOrCtrl+3' },
  { id: 'body', label: 'Body', accelerator: 'Alt+CmdOrCtrl+0' },
  'separator',
  { id: 'bold', label: 'Bold', accelerator: 'CmdOrCtrl+B' },
  { id: 'italic', label: 'Italic', accelerator: 'CmdOrCtrl+I' },
  { id: 'strike', label: 'Strikethrough', accelerator: 'Shift+CmdOrCtrl+X' },
  { id: 'code', label: 'Code', accelerator: 'CmdOrCtrl+E' },
  'separator',
  { id: 'bulletList', label: 'Bulleted List', accelerator: 'Shift+CmdOrCtrl+8' },
  { id: 'orderedList', label: 'Numbered List', accelerator: 'Shift+CmdOrCtrl+7' },
  { id: 'taskList', label: 'Checklist', accelerator: 'Shift+CmdOrCtrl+9' },
  'separator',
  { id: 'blockquote', label: 'Quote', accelerator: 'Shift+CmdOrCtrl+B' },
  { id: 'codeBlock', label: 'Code Block', accelerator: 'Alt+CmdOrCtrl+C' },
  // Cmd+K is Quick Open, so Link is Shift+Cmd+K.
  { id: 'link', label: 'Link…', accelerator: 'Shift+CmdOrCtrl+K' },
  { id: 'divider', label: 'Divider' }
]

/** The shortcut of a Format item, as macOS shows it; undefined when it has none. */
export function formatShortcut(id: string): string | undefined {
  const item = FORMAT_ITEMS.find((i): i is FormatItem => i !== 'separator' && i.id === id)
  return item?.accelerator ? acceleratorGlyphs(item.accelerator) : undefined
}

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Cmd'] as const
type Modifier = (typeof MODIFIER_ORDER)[number]

function parse(accelerator: string): { modifiers: Set<Modifier>; key: string } {
  const parts = accelerator.split('+')
  // A trailing '+' key ("Cmd++") leaves an empty last part.
  const key = parts[parts.length - 1] === '' ? 'Plus' : parts[parts.length - 1]
  const modifiers = new Set<Modifier>()
  for (const part of parts.slice(0, -1)) {
    const p = part.toLowerCase()
    if (['cmdorctrl', 'commandorcontrol', 'cmd', 'command', 'super', 'meta'].includes(p)) modifiers.add('Cmd')
    else if (['ctrl', 'control'].includes(p)) modifiers.add('Ctrl')
    else if (['alt', 'option'].includes(p)) modifiers.add('Alt')
    else if (p === 'shift') modifiers.add('Shift')
  }
  return { modifiers, key: key.length === 1 ? key.toUpperCase() : key }
}

/** One spelling per shortcut (macOS), to compare them: "Alt+Cmd+I". */
export function normalizeAccelerator(accelerator: string): string {
  const { modifiers, key } = parse(accelerator)
  return [...MODIFIER_ORDER.filter((m) => modifiers.has(m)), key].join('+')
}

const GLYPHS: Record<Modifier, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' }
const KEY_GLYPHS: Record<string, string> = { Plus: '+', Space: 'Space', Enter: '↩', Backspace: '⌫' }

/** A shortcut as macOS shows it: "⌥⌘I". */
export function acceleratorGlyphs(accelerator: string): string {
  const { modifiers, key } = parse(accelerator)
  const mods = MODIFIER_ORDER.filter((m) => modifiers.has(m))
    .map((m) => GLYPHS[m])
    .join('')
  return mods + (KEY_GLYPHS[key] ?? key)
}

