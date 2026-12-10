import { app } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { Settings, ThemeSource } from '../shared/types'

// Settings hold only the theme. The Home view's user name, quotes, and goals
// are gone: readSettings drops them, so the next write removes them from disk.
const DEFAULT_SETTINGS: Settings = {
  themeSource: 'system'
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
      themeSource:
        parsed.themeSource === 'light' || parsed.themeSource === 'dark' || parsed.themeSource === 'system'
          ? parsed.themeSource
          : DEFAULT_SETTINGS.themeSource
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
  const next: Settings = { ...readSettings(), ...(patch.themeSource ? { themeSource: patch.themeSource } : {}) }
  writeSettings(next)
  return next
}

export function getThemeSource(): ThemeSource {
  return readSettings().themeSource
}

export function setThemeSource(themeSource: ThemeSource): void {
  updateSettings({ themeSource })
}
