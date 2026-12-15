import { describe, expect, it } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import {
  acceleratorGlyphs,
  effectiveAccelerator,
  menuTemplate,
  normalizeAccelerator,
  shortcutGroups,
  type MenuState
} from './menu'

// The application menu as data: built from the app state, with no Electron
// at run time. The tests check the items #7 lists, their shortcuts, and that
// no two items share a shortcut.

const STATE: MenuState = {
  isMac: true,
  appName: 'Archive',
  dev: false,
  sidebarHidden: false,
  inspectorOpen: false,
  focusMode: false,
  editorFocused: false,
  canResetNow: false
}

type Item = MenuItemConstructorOptions

function flatten(items: Item[]): Item[] {
  return items.flatMap((item) =>
    Array.isArray(item.submenu) ? [item, ...flatten(item.submenu)] : [item]
  )
}

function menu(template: Item[], label: string): Item[] {
  const top = template.find((m) => m.label === label || m.role?.toLowerCase() === label.toLowerCase())
  if (!top || !Array.isArray(top.submenu)) throw new Error(`No menu ${label}`)
  return flatten(top.submenu)
}

/** The item with this label or role in a top menu, with its shortcut. */
function find(template: Item[], top: string, name: string): { item: Item; accelerator?: string } {
  const item = menu(template, top).find((i) => i.label === name || i.role === name)
  if (!item) throw new Error(`No item ${name} in ${top}`)
  const accelerator = effectiveAccelerator(item)
  return { item, accelerator: accelerator && normalizeAccelerator(accelerator) }
}

const n = normalizeAccelerator

// [menu, label or role, shortcut]. The list in #7 and #18.
const SPEC: [string, string, string | undefined][] = [
  ['Archive', 'about', undefined],
  ['Archive', 'Settings…', n('Cmd+,')],
  ['Archive', 'services', undefined],
  ['Archive', 'hide', n('Cmd+H')],
  ['Archive', 'hideOthers', n('Alt+Cmd+H')],
  ['Archive', 'unhide', undefined],
  ['Archive', 'quit', n('Cmd+Q')],
  ['File', 'New Entry', n('Cmd+N')],
  ['File', 'New Thought', n('Shift+Cmd+N')],
  ['File', 'Now', n('Cmd+T')],
  ['File', 'Create Checkpoint…', n('Shift+Cmd+S')],
  ['File', 'Reset Now…', undefined],
  ['File', 'Save', n('Cmd+S')],
  ['File', 'close', n('Cmd+W')],
  ['Edit', 'undo', n('Cmd+Z')],
  ['Edit', 'redo', n('Shift+Cmd+Z')],
  ['Edit', 'cut', n('Cmd+X')],
  ['Edit', 'copy', n('Cmd+C')],
  ['Edit', 'paste', n('Cmd+V')],
  ['Edit', 'selectAll', n('Cmd+A')],
  ['Edit', 'Find…', n('Cmd+F')],
  ['Format', 'Title', n('Alt+Cmd+1')],
  ['Format', 'Heading', n('Alt+Cmd+2')],
  ['Format', 'Subheading', n('Alt+Cmd+3')],
  ['Format', 'Body', n('Alt+Cmd+0')],
  ['Format', 'Bold', n('Cmd+B')],
  ['Format', 'Italic', n('Cmd+I')],
  ['Format', 'Strikethrough', n('Shift+Cmd+X')],
  ['Format', 'Code', n('Cmd+E')],
  ['Format', 'Bulleted List', n('Shift+Cmd+8')],
  ['Format', 'Numbered List', n('Shift+Cmd+7')],
  ['Format', 'Checklist', n('Shift+Cmd+9')],
  ['Format', 'Quote', n('Shift+Cmd+B')],
  ['Format', 'Code Block', n('Alt+Cmd+C')],
  ['Format', 'Link…', n('Shift+Cmd+K')],
  ['Format', 'Divider', undefined],
  ['View', 'Show Sidebar', n('Ctrl+Cmd+S')],
  ['View', 'Show Inspector', n('Alt+Cmd+I')],
  ['View', 'Enter Focus', n('Ctrl+Cmd+F')],
  ['View', 'Quick Open…', n('Cmd+K')],
  ['View', 'Toggle Full Screen', undefined],
  ['Help', 'Archive Help', n('Cmd+?')]
]

describe('menuTemplate', () => {
  it('has every item the spec lists, with its shortcut', () => {
    // With the sidebar shown the item says Hide; check the hidden state too.
    const template = menuTemplate({ ...STATE, sidebarHidden: true }, () => {})
    for (const [top, name, accelerator] of SPEC) {
      expect(find(template, top, name).accelerator, `${top} → ${name}`).toBe(accelerator)
    }
  })

  it('has the top menus in the macOS order', () => {
    const labels = menuTemplate(STATE, () => {}).map((m) => m.label ?? m.role)
    expect(labels).toEqual(['Archive', 'File', 'Edit', 'Format', 'View', 'windowMenu', 'help'])
  })

  it('gives no two items the same shortcut, in any state', () => {
    for (const dev of [false, true]) {
      for (const editorFocused of [false, true]) {
        const items = flatten(menuTemplate({ ...STATE, dev, editorFocused }, () => {}))
        const seen = new Map<string, string>()
        for (const item of items) {
          const accelerator = effectiveAccelerator(item)
          if (!accelerator) continue
          const key = normalizeAccelerator(accelerator)
          const name = String(item.label ?? item.role)
          expect(seen.get(key), `${name} and ${seen.get(key)} share ${key}`).toBeUndefined()
          seen.set(key, name)
        }
      }
    }
  })

  it('names the toggles for the state they change', () => {
    const shown = menuTemplate(STATE, () => {})
    expect(find(shown, 'View', 'Hide Sidebar').item).toBeTruthy()
    expect(find(shown, 'View', 'Show Inspector').item).toBeTruthy()
    expect(find(shown, 'View', 'Enter Focus').item).toBeTruthy()
    const other = menuTemplate({ ...STATE, sidebarHidden: true, inspectorOpen: true, focusMode: true }, () => {})
    expect(find(other, 'View', 'Show Sidebar').item).toBeTruthy()
    expect(find(other, 'View', 'Hide Inspector').item).toBeTruthy()
    expect(find(other, 'View', 'Exit Focus').item).toBeTruthy()
  })

  it('enables the Format items only while an editor has the focus', () => {
    const formatItems = (editorFocused: boolean): Item[] =>
      menu(menuTemplate({ ...STATE, editorFocused }, () => {}), 'Format').filter((i) => i.type !== 'separator')
    expect(formatItems(false).every((i) => i.enabled === false)).toBe(true)
    expect(formatItems(true).every((i) => i.enabled !== false)).toBe(true)
  })

  it('enables Reset Now… only while the Now page has text', () => {
    expect(find(menuTemplate(STATE, () => {}), 'File', 'Reset Now…').item.enabled).toBe(false)
    expect(find(menuTemplate({ ...STATE, canResetNow: true }, () => {}), 'File', 'Reset Now…').item.enabled).toBe(true)
  })

  it('has no Today item: Now replaced it', () => {
    expect(menu(menuTemplate(STATE, () => {}), 'File').some((i) => i.label === 'Today')).toBe(false)
  })

  it('shows Reload and the developer tools only in development', () => {
    const roles = (dev: boolean): unknown[] => menu(menuTemplate({ ...STATE, dev }, () => {}), 'View').map((i) => i.role)
    expect(roles(false)).not.toContain('reload')
    expect(roles(false)).not.toContain('toggleDevTools')
    expect(roles(true)).toContain('reload')
    expect(roles(true)).toContain('toggleDevTools')
  })

  it('has no Appearance submenu: the theme is in Settings', () => {
    expect(() => find(menuTemplate(STATE, () => {}), 'View', 'Appearance')).toThrow()
  })

  it('runs each command item with its id', () => {
    const ran: string[] = []
    const template = menuTemplate({ ...STATE, editorFocused: true }, (id) => ran.push(id))
    const click = (top: string, name: string): void => {
      const { item } = find(template, top, name)
      ;(item.click as () => void)()
    }
    click('File', 'New Entry')
    click('Archive', 'Settings…')
    click('Format', 'Bold')
    click('Format', 'Link…')
    click('View', 'Quick Open…')
    click('Help', 'Archive Help')
    expect(ran).toEqual(['new-entry', 'settings', 'format:bold', 'format:link', 'quick-open', 'help'])
  })
})

describe('acceleratorGlyphs', () => {
  it('writes a shortcut as macOS shows it, modifiers in Apple order', () => {
    expect(acceleratorGlyphs('Alt+CmdOrCtrl+I')).toBe('⌥⌘I')
    expect(acceleratorGlyphs('CmdOrCtrl+Shift+N')).toBe('⇧⌘N')
    expect(acceleratorGlyphs('Ctrl+Cmd+F')).toBe('⌃⌘F')
    expect(acceleratorGlyphs('CmdOrCtrl+,')).toBe('⌘,')
    expect(acceleratorGlyphs('CmdOrCtrl+Plus')).toBe('⌘+')
    expect(acceleratorGlyphs('CmdOrCtrl+?')).toBe('⌘?')
  })
})

describe('shortcutGroups', () => {
  it('lists each menu’s shortcuts for the Help page', () => {
    const groups = shortcutGroups(menuTemplate(STATE, () => {}))
    const file = groups.find((g) => g.menu === 'File')
    expect(file?.items).toContainEqual({ label: 'New Entry', shortcut: '⌘N' })
    expect(file?.items).toContainEqual({ label: 'Close', shortcut: '⌘W' })
    const view = groups.find((g) => g.menu === 'View')
    expect(view?.items).toContainEqual({ label: 'Show or Hide Inspector', shortcut: '⌥⌘I' })
    // Items with no shortcut are left out.
    expect(groups.flatMap((g) => g.items).some((i) => i.label === 'Divider')).toBe(false)
  })
})
