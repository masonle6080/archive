import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { mediaLabel, type StripItem } from '@renderer/editor/strip'
import { displaySrc } from '@renderer/editor/media-views'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from '@renderer/components/icons'

// The full-window viewer for one strip item, over a dark backdrop. Left and
// Right move through the strip, Esc closes. A video plays and seeks with its
// own controls. It is a modal dialog in the window (not a new window), so the
// Focus-mode Esc handler leaves it alone.

export function MediaViewer({
  items,
  index,
  onIndex,
  onClose
}: {
  items: readonly StripItem[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}): JSX.Element {
  const item = items[index]
  const dialog = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const hasPrevious = index > 0
  const hasNext = index < items.length - 1

  const keys = useRef({ index, count: items.length, onIndex, onClose })
  keys.current = { index, count: items.length, onIndex, onClose }

  // The keys go to the viewer first (capture), and no further.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const { index: at, count, onIndex: go, onClose: close } = keys.current
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowLeft' && !event.metaKey) at > 0 && go(at - 1)
      else if (event.key === 'ArrowRight' && !event.metaKey) at < count - 1 && go(at + 1)
      else if (event.key === 'Tab') trapTab(event)
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  // The focus goes into the viewer: on a video, so Space plays it.
  useEffect(() => {
    if (item.kind === 'video') video.current?.focus()
    else dialog.current?.focus()
  }, [index, item.kind])

  function trapTab(event: KeyboardEvent): void {
    const root = dialog.current
    if (!root) return
    const stops = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), video'))
    if (stops.length === 0) return
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length
    stops[next].focus()
  }

  const label = mediaLabel(item, index, items.length)

  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      className="media-viewer"
      onMouseDown={(e) => {
        // A click on the backdrop closes the viewer.
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="media-viewer-bar">
        <span className="tabular-nums" aria-live="polite">
          {index + 1} of {items.length}
        </span>
        <button type="button" className="media-viewer-button absolute right-3" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </div>
      <div className="media-viewer-stage" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {item.kind === 'video' ? (
          <video
            key={item.src}
            ref={video}
            src={displaySrc(item.src)}
            title={item.title ?? undefined}
            controls
            playsInline
            preload="metadata"
            aria-label={label}
          />
        ) : (
          <img key={item.src} src={displaySrc(item.src)} alt={item.alt ?? ''} title={item.title ?? undefined} draggable={false} />
        )}
      </div>
      <p className="media-viewer-caption selectable">{item.alt || item.title || ''}</p>
      <button
        type="button"
        className="media-viewer-button media-viewer-previous"
        aria-label="Previous"
        title="Previous (←)"
        disabled={!hasPrevious}
        onClick={() => onIndex(index - 1)}
      >
        <ChevronLeftIcon size={20} />
      </button>
      <button
        type="button"
        className="media-viewer-button media-viewer-next"
        aria-label="Next"
        title="Next (→)"
        disabled={!hasNext}
        onClick={() => onIndex(index + 1)}
      >
        <ChevronRightIcon size={20} />
      </button>
    </div>,
    document.body
  )
}
