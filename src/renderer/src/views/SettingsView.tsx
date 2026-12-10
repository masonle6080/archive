import type { ThemeSource } from '../../../shared/types'

const THEME_OPTIONS: { value: ThemeSource; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

export function SettingsView({
  themeSource,
  onSetTheme
}: {
  themeSource: ThemeSource
  onSetTheme: (source: ThemeSource) => Promise<void>
}): JSX.Element {
  return (
    <div>
      <h2 className="font-serif font-medium text-2xl text-ink-800 mb-8">Settings</h2>

      <div className="mb-10">
        <h3 className="text-xs font-medium text-ink-400 mb-3">Theme</h3>
        <div className="flex gap-4">
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => onSetTheme(opt.value)}
              className={[
                'text-sm transition-colors',
                themeSource === opt.value
                  ? 'bg-line-100 text-ink-800'
                  : 'text-ink-500 hover:bg-line-100 hover:text-ink-800'
              ].join(' ')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
