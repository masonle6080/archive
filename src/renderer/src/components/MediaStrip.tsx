import { useEffect, useRef, useState } from 'react'
import {
  mediaFileName,
  mediaLabel,
  formatDuration,
  moveMedia,
  removeMedia,
  type StripItem
} from '@renderer/editor/strip'
import { displaySrc } from '@renderer/editor/media-views'
import { thumbnailUrl } from '@renderer/lib/media'
import { MediaViewer } from '@renderer/components/MediaViewer'
import { PhotoIcon, PlayIcon, PlusIcon } from '@renderer/components/icons'

// An entry's images and videos in one row of square thumbnails, between the
// title and the text. The row is one tab stop; the arrow keys move between
// thumbnails. Click or Space opens the viewer. When editable: drag to
// reorder (or Option+arrow), Delete or the context menu removes, and the "+"
// tile at the end adds files.

/** The drag type of a thumbnail being reordered (not a file drop). */
export const STRIP_DRAG_TYPE = 'application/x-archive-strip-item'

export function MediaStrip({
  items,
  editable,
  onChange,
  onAdd,
  onTranscribe
}: {
  items: readonly StripItem[]
  editable: boolean
  /** A reorder or a remove; only when editable. */
  onChange?: (items: readonly StripItem[]) => void
  /** The "+" tile; only when editable. */
  onAdd?: () => void
  /** Transcribe, in a video's menu; only when editable. */
  onTranscribe?: (fileName: string) => void
}): JSX.Element | null {
  const [selected, setSelected] = useState(0)
  const [viewing, setViewing] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const dragFrom = useRef<number | null>(null)
  const tiles = useRef<(HTMLElement | null)[]>([])
  const durations = useRef(new Map<string, number | null>())
  const [, setDurationsVersion] = useState(0)
  const canEdit = editable && !!onChange
  // The "+" tile takes the index after the last item.
  const last = canEdit && onAdd ? items.length : items.length - 1

  // Keep the selection on an item when items go away.
  useEffect(() => {
    if (selected > last) setSelected(Math.max(0, last))
  }, [selected, last])

  // Video lengths for the badges: read once per file, with the thumbnail.
  useEffect(() => {
    let current = true
    for (const item of items) {
      const file = mediaFileName(item)
      if (item.kind !== 'video' || !file || durations.current.has(file)) continue
      durations.current.set(file, null)
      window.api.media
        .info(file)
        .then(({ duration }) => {
          durations.current.set(file, duration)
          if (current) setDurationsVersion((v) => v + 1)
        })
        .catch(() => {})
    }
    return () => {
      current = false
    }
  }, [items])

  if (items.length === 0) return null

  function durationOf(item: StripItem): number | null {
    const file = mediaFileName(item)
    return file ? durations.current.get(file) ?? null : null
  }

  function focusTile(index: number): void {
    setSelected(index)
    const tile = tiles.current[index]
    tile?.focus()
    tile?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function change(next: readonly StripItem[], select: number): void {
    onChange?.(next)
    // Focus after the new order renders.
    requestAnimationFrame(() => focusTile(Math.max(0, Math.min(select, next.length - 1))))
  }

  function remove(index: number): void {
    if (!canEdit) return
    const next = removeMedia(items, index)
    if (next.length === 0) {
      onChange?.(next)
      return
    }
    change(next, Math.min(index, next.length - 1))
  }

  async function showMenu(index: number): Promise<void> {
    const item = items[index]
    const file = mediaFileName(item)
    const choice = await window.api.popupMenu([
      { id: 'open', label: 'Open' },
      { type: 'separator' },
      { id: 'finder', label: 'Show in Finder', enabled: !!file },
      { id: 'copy', label: 'Copy', enabled: !!file },
      ...(canEdit && onTranscribe && item.kind === 'video'
        ? [{ type: 'separator' as const }, { id: 'transcribe', label: 'Transcribe', enabled: !!file }]
        : []),
      ...(canEdit ? [{ type: 'separator' as const }, { id: 'remove', label: 'Remove' }] : [])
    ])
    if (choice === 'open') setViewing(index)
    else if (choice === 'finder' && file) void window.api.media.showInFinder(file)
    else if (choice === 'copy' && file) void window.api.media.copy(file)
    else if (choice === 'transcribe' && file) onTranscribe?.(file)
    else if (choice === 'remove') remove(index)
  }

  function onKeyDown(event: React.KeyboardEvent, index: number): void {
    const isItem = index < items.length
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        event.preventDefault()
        const step = event.key === 'ArrowLeft' ? -1 : 1
        if (event.altKey && canEdit && isItem) {
          // Option+arrow moves the item.
          const to = index + step
          if (to < 0 || to >= items.length) return
          change(moveMedia(items, index, step < 0 ? to : to + 1), to)
          return
        }
        focusTile(Math.max(0, Math.min(last, index + step)))
        return
      }
      case 'Home':
        event.preventDefault()
        focusTile(0)
        return
      case 'End':
        event.preventDefault()
        focusTile(last)
        return
      case ' ':
      case 'Enter':
        event.preventDefault()
        if (isItem) setViewing(index)
        else onAdd?.()
        return
      case 'Delete':
      case 'Backspace':
        if (!isItem || !canEdit) return
        event.preventDefault()
        remove(index)
    }
  }

  // Reorder by drag: the drop goes before or after the thumbnail under the
  // pointer, by which half it is in.
  function onDragOver(event: React.DragEvent, index: number): void {
    if (dragFrom.current === null) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    setDropAt(event.clientX < rect.left + rect.width / 2 ? index : index + 1)
  }

  function onDrop(event: React.DragEvent): void {
    const from = dragFrom.current
    if (from === null || dropAt === null) return
    event.preventDefault()
    event.stopPropagation()
    const next = moveMedia(items, from, dropAt)
    dragFrom.current = null
    setDropAt(null)
    if (next !== items) change(next, dropAt > from ? dropAt - 1 : dropAt)
  }

  const viewerItem = viewing !== null ? items[viewing] : undefined
  // Keys follow the item, not its place, so a reorder moves the thumbnails
  // instead of loading them again. A file can show twice.
  const seen = new Map<string, number>()
  const keys = items.map((item) => {
    const n = (seen.get(item.src) ?? 0) + 1
    seen.set(item.src, n)
    return `${item.src}#${n}`
  })

  return (
    <>
      <div
        role="listbox"
        aria-label={`Media, ${items.length} ${items.length === 1 ? 'item' : 'items'}`}
        aria-orientation="horizontal"
        className="media-strip"
        onDragOver={(e) => {
          // Past the last thumbnail: the drop goes at the end.
          if (dragFrom.current === null) return
          e.preventDefault()
          if (e.target === e.currentTarget) setDropAt(items.length)
        }}
        onDrop={onDrop}
      >
        {items.map((item, index) => (
          <div
            key={keys[index]}
            ref={(el) => (tiles.current[index] = el)}
            role="option"
            aria-selected={index === selected}
            aria-label={mediaLabel(item, index, items.length, durationOf(item))}
            title={item.alt ?? undefined}
            tabIndex={index === selected ? 0 : -1}
            draggable={canEdit}
            className={[
              'media-tile',
              dropAt === index ? 'is-drop-before' : '',
              dropAt === index + 1 && index === items.length - 1 ? 'is-drop-after' : ''
            ].join(' ')}
            onFocus={() => setSelected(index)}
            onClick={() => {
              setSelected(index)
              setViewing(index)
            }}
            onKeyDown={(e) => onKeyDown(e, index)}
            onContextMenu={(e) => {
              e.preventDefault()
              focusTile(index)
              void showMenu(index)
            }}
            onDragStart={(e) => {
              dragFrom.current = index
              e.dataTransfer.setData(STRIP_DRAG_TYPE, String(index))
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => onDragOver(e, index)}
            onDragEnd={() => {
              dragFrom.current = null
              setDropAt(null)
            }}
          >
            <Thumbnail item={item} duration={durationOf(item)} />
          </div>
        ))}
        {canEdit && onAdd && (
          <button
            type="button"
            ref={(el) => (tiles.current[items.length] = el)}
            tabIndex={selected === items.length ? 0 : -1}
            aria-label="Add Photos or Videos"
            title="Add Photos or Videos"
            className="media-tile media-add"
            onFocus={() => setSelected(items.length)}
            onClick={onAdd}
            onKeyDown={(e) => onKeyDown(e, items.length)}
          >
            <PlusIcon size={20} />
          </button>
        )}
      </div>
      {viewerItem && viewing !== null && (
        <MediaViewer
          items={items}
          index={viewing}
          onIndex={(i) => {
            setViewing(i)
            setSelected(i)
          }}
          onClose={() => {
            const at = viewing
            setViewing(null)
            requestAnimationFrame(() => focusTile(at))
          }}
        />
      )}
    </>
  )
}

function Thumbnail({ item, duration }: { item: StripItem; duration: number | null }): JSX.Element {
  const file = mediaFileName(item)
  // A file from the library shows its cached thumbnail; any other image
  // shows itself. A video from elsewhere has no frame to show.
  const src = file ? thumbnailUrl(file) : item.kind === 'image' ? displaySrc(item.src) : null
  const [failed, setFailed] = useState(false)
  return (
    <>
      {src && !failed ? (
        <img src={src} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span className="media-placeholder" aria-hidden>
          <PhotoIcon size={22} />
        </span>
      )}
      {item.kind === 'video' && (
        <span className="media-badge" aria-hidden>
          <PlayIcon size={9} />
          {duration != null && <span>{formatDuration(duration)}</span>}
        </span>
      )}
    </>
  )
}
