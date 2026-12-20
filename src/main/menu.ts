import type { MenuItemConstructorOptions } from 'electron'
import type { ShortcutGroup } from '../shared/types'
import { FORMAT_ITEMS, acceleratorGlyphs, normalizeAccelerator } from '../shared/shortcuts'

export { acceleratorGlyphs, normalizeAccelerator }

// The application menu bar, as data. menuTemplate is a pure function of the
// app state: index.ts builds the real menu from it, and the tests read it
// without Electron. Each command item has an id; a click calls `run` with it
// (index.ts sends most of them to the main window's renderer).

type Item = MenuItemConstructorOptions

/** What the menu shows depends on. */
export interface MenuState {
  isMac: boolean
  appName: string
  /** Development build: Reload and the developer tools show. */
  dev: boolean
  sidebarHidden: boolean
  inspectorOpen: boolean
  focusMode: boolean
  /** The entry body editor has the focus: the Format items are enabled. */
  editorFocused: boolean
  /** The Now page shows and has text: Reset Now… is enabled. */
  canResetNow: boolean
}

/**
 * The names and built-in shortcuts of the roles this menu uses. Electron
 * gives a role item its shortcut on its own; the duplicate check and the
 * Help page need to know it.
 */
export const ROLES: Partial<Record<NonNullable<Item['role']>, { label: string; accelerator?: string }>> = {
  about: { label: 'About' },
  services: { label: 'Services' },
  hide: { label: 'Hide', accelerator: 'CmdOrCtrl+H' },
  hideOthers: { label: 'Hide Others', accelerator: 'Alt+CmdOrCtrl+H' },
  unhide: { label: 'Show All' },
  quit: { label: 'Quit', accelerator: 'CmdOrCtrl+Q' },
  close: { label: 'Close', accelerator: 'CmdOrCtrl+W' },
  undo: { label: 'Undo', accelerator: 'CmdOrCtrl+Z' },
  redo: { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z' },
  cut: { label: 'Cut', accelerator: 'CmdOrCtrl+X' },
  copy: { label: 'Copy', accelerator: 'CmdOrCtrl+C' },
  paste: { label: 'Paste', accelerator: 'CmdOrCtrl+V' },
  pasteAndMatchStyle: { label: 'Paste and Match Style', accelerator: 'Alt+Shift+CmdOrCtrl+V' },
  delete: { label: 'Delete' },
  selectAll: { label: 'Select All', accelerator: 'CmdOrCtrl+A' },
  resetZoom: { label: 'Actual Size', accelerator: 'CmdOrCtrl+0' },
  zoomIn: { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus' },
  zoomOut: { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-' },
  reload: { label: 'Reload', accelerator: 'CmdOrCtrl+R' },
  toggleDevTools: { label: 'Toggle Developer Tools', accelerator: 'Alt+CmdOrCtrl+I' },
  // The Window menu: Minimize (Cmd+M), Zoom, Bring All to Front, the windows.
  windowMenu: { label: 'Window', accelerator: 'CmdOrCtrl+M' },
  help: { label: 'Help' }
}

/** The Help page's name for a toggle, whose menu label changes with the state. */
const HELP_LABELS: Record<string, string> = {
  'toggle-sidebar': 'Show or Hide Sidebar',
  'toggle-inspector': 'Show or Hide Inspector',
  'toggle-focus': 'Enter or Exit Focus'
}

/** The shortcut an item has: its own, or its role's built-in one. */
export function effectiveAccelerator(item: Item): string | undefined {
  if (item.accelerator) return String(item.accelerator)
  return item.role ? ROLES[item.role]?.accelerator : undefined
}

export function menuTemplate(state: MenuState, run: (id: string) => void): Item[] {
  const command = (id: string, label: string, accelerator?: string, extra: Partial<Item> = {}): Item => ({
    id,
    label,
    ...(accelerator ? { accelerator } : {}),
    click: () => run(id),
    ...extra
  })
  const separator: Item = { type: 'separator' }

  const appMenu: Item = {
    label: state.appName,
    submenu: [
      { role: 'about' },
      separator,
      command('settings', 'Settings…', 'CmdOrCtrl+,'),
      separator,
      { role: 'services' },
      separator,
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      separator,
      { role: 'quit' }
    ]
  }

  const fileMenu: Item = {
    label: 'File',
    submenu: [
      command('new-entry', 'New Entry', 'CmdOrCtrl+N'),
      command('new-thought', 'New Thought', 'Shift+CmdOrCtrl+N'),
      command('now', 'Now', 'CmdOrCtrl+T'),
      separator,
      command('checkpoint', 'Create Checkpoint…', 'Shift+CmdOrCtrl+S'),
      command('reset-now', 'Reset Now…', undefined, { enabled: state.canResetNow }),
      // Autosave saves on its own; Save only flushes the pending save.
      command('save', 'Save', 'CmdOrCtrl+S'),
      separator,
      state.isMac ? { role: 'close' } : { role: 'quit' }
    ]
  }

  const editMenu: Item = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      separator,
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'pasteAndMatchStyle' },
      { role: 'delete' },
      { role: 'selectAll' },
      separator,
      // Find filters the entry list (#16), also from the editor.
      { label: 'Find', submenu: [command('find', 'Find…', 'CmdOrCtrl+F')] }
    ]
  }

  // The Format items act on the focused body editor; with none, they are
  // disabled, so a key the menu would take does nothing.
  const formatMenu: Item = {
    label: 'Format',
    submenu: FORMAT_ITEMS.map((item) =>
      item === 'separator'
        ? separator
        : command(`format:${item.id}`, item.label, item.accelerator, { enabled: state.editorFocused })
    )
  }

  const viewMenu: Item = {
    label: 'View',
    submenu: [
      command('toggle-sidebar', state.sidebarHidden ? 'Show Sidebar' : 'Hide Sidebar', 'Ctrl+Cmd+S'),
      command('toggle-inspector', state.inspectorOpen ? 'Hide Inspector' : 'Show Inspector', 'Alt+CmdOrCtrl+I'),
      separator,
      command('toggle-focus', state.focusMode ? 'Exit Focus' : 'Enter Focus', 'Ctrl+Cmd+F'),
      // Focus (Ctrl+Cmd+F) enters full screen with only the editor, so full
      // screen has no shortcut of its own; the green button and Fn+F work.
      command('full-screen', 'Toggle Full Screen'),
      separator,
      command('quick-open', 'Quick Open…', 'CmdOrCtrl+K'),
      separator,
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      ...(state.dev
        ? [
            separator,
            { role: 'reload' as const },
            // Opt+Cmd+I is the inspector, so the developer tools move to Opt+Cmd+J.
            { role: 'toggleDevTools' as const, accelerator: 'Alt+CmdOrCtrl+J' }
          ]
        : [])
    ]
  }

  // macOS adds the search field to the Help menu by itself.
  const helpMenu: Item = {
    role: 'help',
    submenu: [command('help', `${state.appName} Help`, 'CmdOrCtrl+?')]
  }

  return [
    ...(state.isMac ? [appMenu] : []),
    fileMenu,
    editMenu,
    formatMenu,
    viewMenu,
    { role: 'windowMenu' },
    helpMenu
  ]
}

/** Each menu's items that have a shortcut, for the Help page. */
export function shortcutGroups(template: Item[]): ShortcutGroup[] {
  const collect = (items: Item[]): ShortcutGroup['items'] =>
    items.flatMap((item) => {
      if (Array.isArray(item.submenu)) return collect(item.submenu)
      const accelerator = effectiveAccelerator(item)
      if (!accelerator || item.role === 'windowMenu') return []
      const label =
        (item.id && HELP_LABELS[item.id]) ??
        (item.label || (item.role ? ROLES[item.role]?.label : undefined) || '')
      return [{ label: label.replace(/…$/, ''), shortcut: acceleratorGlyphs(accelerator) }]
    })
  return template.flatMap((top) => {
    const menu = top.label ?? (top.role ? ROLES[top.role]?.label : undefined) ?? ''
    const items =
      top.role === 'windowMenu'
        ? [{ label: 'Minimize', shortcut: '⌘M' }]
        : Array.isArray(top.submenu)
          ? collect(top.submenu)
          : []
    return items.length > 0 ? [{ menu, items }] : []
  })
}
