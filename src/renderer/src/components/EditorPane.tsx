import { useEffect, useState } from 'react'
import type { Entry } from '../../../shared/types'
import { formatLongDate, parseDbDate } from '@renderer/lib/date'
import { renderMarkdown } from '@renderer/lib/markdown'
import {
  BookmarkIcon,
  SearchIcon,
  SidebarRightIcon,
  TextFormatIcon
} from '@renderer/components/icons'

// The editor pane. For now it shows the entry's title and body as rendered
// Markdown; the rich-text editor (#11) replaces the body, and the inspector
// (#12) opens to the right of this pane.
export function EditorPane({
  entryId,
  refreshToken
}: {
  entryId: number | null
  refreshToken: number
}): JSX.Element {
  const [entry, setEntry] = useState<Entry | null>(null)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    let current = true
    if (entryId === null) {
      setEntry(null)
      return
    }
    window.api.entries.get(entryId).then((e) => current && setEntry(e))
    return () => {
      current = false
    }
  }, [entryId, refreshToken])

  const shown = entry && entry.id === entryId ? entry : null

  return (
    <section className="flex h-full min-w-0 flex-1 flex-col bg-content" aria-label="Editor">
      <div className={['toolbar justify-end gap-1 px-2.5', scrolled ? 'border-b-hairline' : ''].join(' ')}>
        {/* Placeholders: Format (#11), Checkpoint (#13), Inspector (#12), Search (#16). */}
        <button type="button" disabled className="tool-button" aria-label="Format" title="Format">
          <TextFormatIcon size={18} />
        </button>
        <button type="button" disabled className="tool-button" aria-label="Create Checkpoint" title="Create Checkpoint">
          <BookmarkIcon size={17} />
        </button>
        <button type="button" disabled className="tool-button" aria-label="Show Inspector" title="Show Inspector">
          <SidebarRightIcon size={18} />
        </button>
        <button type="button" disabled className="tool-button" aria-label="Search" title="Search">
          <SearchIcon size={17} />
        </button>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      >
        {shown ? (
          <article className="selectable mx-auto max-w-[680px] px-10 pb-24 pt-3">
            <p className="mb-5 text-center text-[12px] text-label-3">
              {formatLongDate(parseDbDate(shown.updatedAt))}
            </p>
            {shown.deletedAt && (
              <p className="mb-5 rounded-md bg-fill-3 px-3 py-2 text-center text-[12px] text-label-2">
                This entry is in Recently Deleted.
              </p>
            )}
            <h1
              className={[
                'font-serif text-[28px] font-bold leading-tight',
                shown.title ? 'text-label' : 'text-label-3'
              ].join(' ')}
            >
              {shown.title || 'Untitled'}
            </h1>
            <div
              className="entry-body mt-4"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(shown.body) }}
            />
          </article>
        ) : (
          entryId === null && (
            <p className="mt-[30vh] text-center text-[20px] font-medium text-label-3">No Entry Selected</p>
          )
        )}
      </div>
    </section>
  )
}
