import type { AppearanceState } from '../../../shared/types'

/** `#rrggbb` as the `r g b` triplet the CSS tokens use. */
export function hexToRgbTriplet(hex: string): string | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!match) return null
  return match
    .slice(1)
    .map((part) => parseInt(part, 16))
    .join(' ')
}

/** Applies the theme and the system accent to the document's tokens. */
export function applyAppearance(state: AppearanceState): void {
  const root = document.documentElement
  root.classList.toggle('dark', state.dark)
  const accent = hexToRgbTriplet(state.accent)
  if (accent) root.style.setProperty('--accent', accent)
}

/** Reads the appearance now and on every change. Returns the unsubscribe. */
export function followAppearance(onChange?: (state: AppearanceState) => void): () => void {
  const apply = (state: AppearanceState): void => {
    applyAppearance(state)
    onChange?.(state)
  }
  window.api.appearance.get().then(apply)
  return window.api.appearance.onUpdate(apply)
}
