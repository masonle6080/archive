import { app } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { BodyFont, LastOpen, Settings, ThemeSource } from '../shared/types'

// Settings hold the theme, the body font, whether the inspector is open, and
// what was open last (for launch). The Home view's user name, quotes, and goals
// are gone: readSettings drops them, so the next write removes them from disk.
const DEFAULT_SETTINGS: Settings = {
  themeSource: 'system',
  bodyFont: 'serif',
  inspectorOpen: false,
  lastOpen: null
}

// 'today' is the removed Today view: a saved one reads as Now (see lastOpenOf).
const SELECTION_KINDS = ['now', 'today', 'all', 'thoughts', 'folder', 'trash']

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isLastOpen(value: unknown): value is LastOpen {
  if (!value || typeof value !== 'object') return false
  const { selection, entryId } = value as Record<string, unknown>
  if (!selection || typeof selection !== 'object') return false
  const { kind, id } = selection as Record<string, unknown>
  if (typeof kind !== 'string' || !SELECTION_KINDS.includes(kind)) return false
  if (kind === 'folder' && !isId(id)) return false
  return entryId === null || isId(entryId)
}

/** A clean copy, so no stray keys reach the file. A saved Today opens Now. */
function lastOpenOf(value: LastOpen): LastOpen {
  if ((value.selection.kind as string) === 'today') return { selection: { kind: 'now' }, entryId: null }
  const selection =
    value.selection.kind === 'folder'
      ? { kind: 'folder' as const, id: value.selection.id }
      : { kind: value.selection.kind }
  return { selection, entryId: value.entryId }
}

function isThemeSource(value: unknown): value is ThemeSource {
  return value === 'light' || value === 'dark' || value === 'system'
}

function isBodyFont(value: unknown): value is BodyFont {
  return value === 'serif' || value === 'sans'
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function readSettings(): Settings {
  try {
    const path = settingsPath()
    if (!existsSync(path)) return DEFAULT_SETTINGS
    const parsed = JSON.parse(readFileSync(path, 'utf-8'))
    return {
      themeSource: isThemeSource(parsed.themeSource) ? parsed.themeSource : DEFAULT_SETTINGS.themeSource,
      bodyFont: isBodyFont(parsed.bodyFont) ? parsed.bodyFont : DEFAULT_SETTINGS.bodyFont,
      inspectorOpen:
        typeof parsed.inspectorOpen === 'boolean' ? parsed.inspectorOpen : DEFAULT_SETTINGS.inspectorOpen,
      lastOpen: isLastOpen(parsed.lastOpen) ? lastOpenOf(parsed.lastOpen) : null
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function writeSettings(settings: Settings): void {
  writeFileSync(settingsPath(), JSON.stringify(settings))
}

export function getSettings(): Settings {
  return readSettings()
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...readSettings() }
  if (isThemeSource(patch.themeSource)) next.themeSource = patch.themeSource
  if (isBodyFont(patch.bodyFont)) next.bodyFont = patch.bodyFont
  if (typeof patch.inspectorOpen === 'boolean') next.inspectorOpen = patch.inspectorOpen
  if (isLastOpen(patch.lastOpen)) next.lastOpen = lastOpenOf(patch.lastOpen)
  writeSettings(next)
  return next
}

export function getThemeSource(): ThemeSource {
  return readSettings().themeSource
}

export function setThemeSource(themeSource: ThemeSource): void {
  updateSettings({ themeSource })
}
