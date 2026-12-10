import { useCallback, useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Entry } from '../../../shared/types'
import { formatLongDate, parseDbDate } from '@renderer/lib/date'
import { EntryEditor, type OpenLinkEditor } from '@renderer/components/EntryEditor'
import { FormatPopover } from '@renderer/components/FormatPopover'
import {
  BookmarkIcon,
  SearchIcon,
  SidebarRightIcon,
  TextFormatIcon
} from '@renderer/components/icons'

// The editor pane: a toolbar, then the entry's title and rich-text body in a
// 680px column. The inspector opens to the right of this pane.
export function EditorPane({
  entryId,
  refreshToken,
  onSaved,
  insetForTrafficLights,
  inspectorOpen,
  onToggleInspector
}: {
  entryId: number | null
  refreshToken: number
  /** An edit was saved: the list's titles, previews, and order may change. */
  onSaved: (entry: Entry) => void
  /** Leave room for the window buttons, when this pane is the only one. */
  insetForTrafficLights: boolean
  inspectorOpen: boolean
  /** Shows or hides the inspector; absent when it cannot show (Focus mode). */
  onToggleInspector?: () => void
}): JSX.Element {
  const [entry, setEntry] = useState<Entry | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [openLink, setOpenLink] = useState<OpenLinkEditor | null>(null)
  const [formatOpen, setFormatOpen] = useState(false)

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
  const onLinkEditor = useCallback((open: OpenLinkEditor | null) => setOpenLink(() => open), [])
  const closeFormat = useCallback(() => setFormatOpen(false), [])
  const canFormat = !!editor && !!shown && !shown.deletedAt

  useEffect(() => {
    if (!canFormat) setFormatOpen(false)
  }, [canFormat])

  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-content" aria-label="Editor">
      <div
        className={[
          'toolbar justify-end gap-1 pr-2.5',
          insetForTrafficLights ? 'pl-[86px]' : 'pl-2.5',
          scrolled ? 'border-b-hairline' : ''
        ].join(' ')}
      >
        <button
          type="button"
          data-format-button
          disabled={!canFormat}
          onClick={() => setFormatOpen((open) => !open)}
          aria-label="Format"
          aria-expanded={formatOpen}
          title="Format"
          className={['tool-button', formatOpen ? 'bg-fill-2 text-label' : ''].join(' ')}
        >
          <TextFormatIcon size={18} />
        </button>
        {/* Placeholders: Checkpoint (#13), Search (#16). */}
        <button type="button" disabled className="tool-button" aria-label="Create Checkpoint" title="Create Checkpoint">
          <BookmarkIcon size={17} />
        </button>
        <button
          type="button"
          disabled={!onToggleInspector}
          onClick={onToggleInspector}
          aria-label={inspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
          aria-pressed={inspectorOpen}
          title={`${inspectorOpen ? 'Hide' : 'Show'} Inspector (⌥⌘I)`}
          className={['tool-button', inspectorOpen ? 'bg-fill-2 text-label' : ''].join(' ')}
        >
          <SidebarRightIcon size={18} />
        </button>
        <button type="button" disabled className="tool-button" aria-label="Search" title="Search">
          <SearchIcon size={17} />
        </button>
      </div>
      {formatOpen && editor && (
        <FormatPopover editor={editor} onOpenLink={() => openLink?.()} onClose={closeFormat} />
      )}

      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      >
        {shown ? (
          <article className="mx-auto max-w-[760px] px-10 pb-[40vh] pt-3">
            <p className="mb-5 text-center text-[12px] text-label-3">
              {formatLongDate(parseDbDate(shown.updatedAt))}
            </p>
            {shown.deletedAt && (
              <p className="mb-5 rounded-md bg-fill-3 px-3 py-2 text-center text-[12px] text-label-2">
                This entry is in Recently Deleted. Restore it to edit.
              </p>
            )}
            <EntryEditor
              key={shown.id}
              entry={shown}
              onSaved={onSaved}
              onEditor={setEditor}
              onLinkEditor={onLinkEditor}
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
