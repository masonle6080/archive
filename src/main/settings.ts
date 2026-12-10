import { app } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { BodyFont, Settings, ThemeSource } from '../shared/types'

// Settings hold the theme, the body font, and whether the inspector is open. The Home view's user name, quotes, and goals
// are gone: readSettings drops them, so the next write removes them from disk.
const DEFAULT_SETTINGS: Settings = {
  themeSource: 'system',
  bodyFont: 'serif',
  inspectorOpen: false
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
        typeof parsed.inspectorOpen === 'boolean' ? parsed.inspectorOpen : DEFAULT_SETTINGS.inspectorOpen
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
  writeSettings(next)
  return next
}

export function getThemeSource(): ThemeSource {
  return readSettings().themeSource
}

export function setThemeSource(themeSource: ThemeSource): void {
  updateSettings({ themeSource })
}
