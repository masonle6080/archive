import { useEffect, useState } from 'react'
import type { AppearanceState, BodyFont, ThemeSource } from '../../shared/types'
import { followAppearance } from '@renderer/lib/appearance'
import { ChevronUpDownIcon, GearIcon } from '@renderer/components/icons'

const THEMES: { value: ThemeSource; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

const FONTS: { value: BodyFont; label: string; sample: string }[] = [
  { value: 'serif', label: 'Serif', sample: 'New York' },
  { value: 'sans', label: 'Sans Serif', sample: 'SF Pro' }
]

// The Settings window (Archive → Settings…, Cmd+,): a toolbar with one tab,
// General, over a form. Each change is saved at once in the main process,
// which pushes it to every window, so the main window changes live. There
// is no Save button, as in a Mac settings window.
export function SettingsApp(): JSX.Element {
  const [state, setState] = useState<AppearanceState | null>(null)

  useEffect(() => {
    // The window title follows the selected tab.
    document.title = 'General'
    return followAppearance(setState)
  }, [])

  return (
    <div className="flex h-full flex-col bg-content">
      {/* The title bar and toolbar: one drag region, the title centered
          beside the traffic lights, the tab under it. */}
      <header className="toolbar h-auto flex-col items-stretch border-b-hairline bg-fill-4 pb-1.5">
        <h1 className="flex h-7 items-center justify-center text-[13px] font-semibold text-label">General</h1>
        <div role="tablist" aria-label="Settings" className="flex justify-center">
          <button
            type="button"
            role="tab"
            id="settings-tab-general"
            aria-selected
            aria-controls="settings-panel-general"
            className="flex h-[46px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-md bg-fill-2 px-2 text-accent"
          >
            <GearIcon size={22} />
            <span className="text-[11px] text-label">General</span>
          </button>
        </div>
      </header>

      <main
        role="tabpanel"
        id="settings-panel-general"
        aria-labelledby="settings-tab-general"
        className="flex flex-1 justify-center px-8 pt-6"
      >
        {state && (
          <div className="grid h-fit grid-cols-[120px_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-4 text-[13px]">
            <label htmlFor="settings-theme" className="text-right text-label">
              Appearance:
            </label>
            <div className="relative w-[140px]">
              <select
                id="settings-theme"
                value={state.themeSource}
                onChange={(e) => void window.api.appearance.setTheme(e.target.value as ThemeSource)}
                className="popup-button w-full appearance-none pr-6"
              >
                {THEMES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ChevronUpDownIcon
                size={12}
                className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-label-2"
              />
            </div>

            <span id="settings-font-label" className="text-right text-label">
              Body font:
            </span>
            <div role="radiogroup" aria-labelledby="settings-font-label" className="flex flex-col gap-1.5">
              {FONTS.map((f) => (
                <label key={f.value} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="body-font"
                    value={f.value}
                    checked={state.bodyFont === f.value}
                    onChange={() => void window.api.appearance.setBodyFont(f.value)}
                    className="h-[14px] w-[14px]"
                    style={{ accentColor: 'rgb(var(--accent))' }}
                  />
                  <span>{f.label}</span>
                  <span className={['text-label-2', f.value === 'serif' ? 'font-serif' : 'font-sans'].join(' ')}>
                    ({f.sample})
                  </span>
                </label>
              ))}
              <p className="text-[11px] text-label-2">The typeface of entry titles and text.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
