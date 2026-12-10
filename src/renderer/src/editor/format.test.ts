import { describe, expect, it } from 'vitest'
import { FORMAT_ITEMS } from '../../../shared/shortcuts'
import { FORMAT_COMMANDS, LINK_SHORTCUT } from './format'

// The Format menu (main process) runs the editor's commands by id, and the
// editor shows the menu's shortcuts. Both read one table.

describe('the Format menu and the editor commands', () => {
  const menuIds = FORMAT_ITEMS.flatMap((i) => (i === 'separator' ? [] : [i.id]))

  it('has a menu item for every editor command, and a command for every item but Link', () => {
    expect(menuIds.filter((id) => id !== 'link').sort()).toEqual(FORMAT_COMMANDS.map((c) => c.id).sort())
  })

  it('shows the same shortcuts as the menu', () => {
    const shortcut = (id: string): string | undefined => FORMAT_COMMANDS.find((c) => c.id === id)?.shortcut
    expect(shortcut('bold')).toBe('⌘B')
    expect(shortcut('strike')).toBe('⇧⌘X')
    expect(shortcut('title')).toBe('⌥⌘1')
    expect(shortcut('codeBlock')).toBe('⌥⌘C')
    expect(shortcut('divider')).toBeUndefined()
    expect(LINK_SHORTCUT).toBe('⇧⌘K')
  })
})
