import { useCallback, useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Entry, RevisionDetail } from '../../../shared/types'
import { formatHistoryDate, formatLongDate, parseDbDate } from '@renderer/lib/date'
import { flushAll } from '@renderer/lib/flush'
import type { SaveStatus } from '@renderer/editor/use-entry-save'
import { EntryEditor, type OpenLinkEditor } from '@renderer/components/EntryEditor'
import { FormatPopover } from '@renderer/components/FormatPopover'
import { FORMAT_COMMANDS } from '@renderer/editor/format'
import { RevisionPreview } from '@renderer/components/RevisionPreview'
import { RecordSheet } from '@renderer/components/RecordSheet'
import { addToEntry } from '@renderer/editor/additions'
import { stripItemFor } from '@renderer/editor/media-views'
import { transcribeInto } from '@renderer/lib/transcription'
import { CheckpointSheet } from '@renderer/components/CheckpointSheet'
import {
  BookmarkIcon,
  ResetIcon,
  SearchIcon, EnterFocusIcon, ExitFocusIcon,
  SidebarLeftIcon,
  SidebarRightIcon,
  TextFormatIcon,
  VideoIcon
} from '@renderer/components/icons'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The Reset sheet's suggested checkpoint name: "Now: 14 Dec 2026". */
function resetName(date: Date): string {
  return `Now: ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

// The editor pane: a toolbar, then the entry's title and rich-text body in a
// 680px column. The inspector opens to the right of this pane.
//
// For the Now page the title is fixed, and the toolbar has Reset (also File →
// Reset Now…): a sheet asks for a checkpoint name, then the page is kept as
// that checkpoint and emptied. The editor then reloads, so Undo cannot
// cross the reset; History brings the old text back.
export function EditorPane({
  entryId,
  nowPage = false,
  onShowSidebar,
  refreshToken,
  onSaved,
  insetForTrafficLights,
  inspectorOpen,
  onToggleInspector,
  focusMode,
  onToggleFocus,
  onCreateCheckpoint,
  onSearch,
  previewRevisionId,
  onEndPreview
}: {
  entryId: number | null
  /** The open entry is the Now page. */
  nowPage?: boolean
  /** Shows the sidebar; given when it is hidden and no list shows its button. */
  onShowSidebar?: () => void
  refreshToken: number
  /** An edit was saved: the list's titles, previews, and order may change. */
  onSaved: (entry: Entry) => void
  /** Leave room for the window buttons, when this pane is the only one. */
  insetForTrafficLights: boolean
  inspectorOpen: boolean
  /** Shows or hides the inspector; absent when it cannot show (Focus mode). */
  onToggleInspector?: () => void
  /** Focus mode: full screen with only the editor. */
  focusMode: boolean
  onToggleFocus: () => void
  /** Opens the Create Checkpoint sheet. */
  onCreateCheckpoint: () => void
  /** Focuses the entry list's search field (as Edit → Find does). */
  onSearch: () => void
  /** A snapshot of this entry to show read-only instead of the editor. */
  previewRevisionId: number | null
  /** Leaves the preview (Done, or after a restore). */
  onEndPreview: () => void
}): JSX.Element {
  const [entry, setEntry] = useState<Entry | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [openLink, setOpenLink] = useState<OpenLinkEditor | null>(null)
  const [formatOpen, setFormatOpen] = useState(false)
  const [status, setStatus] = useState<SaveStatus>('saved')
  // Bumped by a restore: the editor remounts and loads the restored text.
  const [editorVersion, setEditorVersion] = useState(0)
  const [preview, setPreview] = useState<RevisionDetail | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  // The entry a video is being recorded for. It can differ from the open one:
  // a menu command can open another entry while the sheet shows.
  const [recordingFor, setRecordingFor] = useState<number | null>(null)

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

  useEffect(() => setStatus('saved'), [entryId])

  useEffect(() => {
    let current = true
    if (entryId === null || previewRevisionId === null) {
      setPreview(null)
      return
    }
    window.api.entries.getRevision(entryId, previewRevisionId).then((r) => current && setPreview(r))
    return () => {
      current = false
    }
  }, [entryId, previewRevisionId])

  const shown = entry && entry.id === entryId ? entry : null
  const previewing = !!shown && !!preview && previewRevisionId === preview.id

  // Restore: save pending edits first, so nothing overwrites the restored
  // text. The store snapshots the current text before it restores, so a
  // restore can be undone from History.
  async function restorePreview(): Promise<void> {
    if (!shown || !preview) return
    await flushAll()
    const restored = await window.api.entries.revertToRevision(shown.id, preview.id)
    setEntry(restored)
    setEditorVersion((v) => v + 1)
    onEndPreview()
    onSaved(restored)
  }

  // Reset is possible when the Now page shows with saved text. (Autosave
  // runs a second after typing, so new text enables it then.)
  const canReset = nowPage && !!shown && !previewing && shown.body.trim() !== ''
  useEffect(() => {
    void window.api.view.setCanResetNow(canReset)
  }, [canReset])
  useEffect(() => () => void window.api.view.setCanResetNow(false), [])
  const openReset = useCallback(() => {
    if (canReset) setResetOpen(true)
  }, [canReset])
  useEffect(() => window.api.onMenu('menu:reset-now', openReset), [openReset])

  // Save pending edits first, so the checkpoint keeps what is on screen.
  // A page that turns out empty is left as it is.
  async function resetNow(name: string): Promise<void> {
    if (!shown) return
    await flushAll()
    try {
      const page = await window.api.entries.resetNow(name)
      setEntry(page)
      setEditorVersion((v) => v + 1)
      onSaved(page)
    } catch (error) {
      console.error('Reset failed:', error)
    } finally {
      setResetOpen(false)
    }
  }

  // Adds the video to its entry, then transcribes it in the background.
  async function saveRecording(entryId: number, video: File): Promise<void> {
    const imported = await window.api.media.importRecording(
      video.name,
      new Uint8Array(await video.arrayBuffer())
    )
    await addToEntry(entryId, { media: [stripItemFor(imported)] })
    void transcribeInto(entryId, imported.fileName)
  }

  const onLinkEditor = useCallback((open: OpenLinkEditor | null) => setOpenLink(() => open), [])
  const closeFormat = useCallback(() => setFormatOpen(false), [])
  const canFormat = !!editor && !!shown && !shown.deletedAt && !previewing
  const canCheckpoint = !!shown && !shown.deletedAt

  useEffect(() => {
    if (!canFormat) setFormatOpen(false)
  }, [canFormat])

  // The Format menu is enabled while the body editor has the focus: tell
  // the main process on each change, and when the editor goes away.
  useEffect(() => {
    if (!editor) return
    const report = (): void => void window.api.view.setEditorFocused(editor.isFocused)
    const onBlur = (): void => void window.api.view.setEditorFocused(false)
    editor.on('focus', report)
    editor.on('blur', onBlur)
    report()
    return () => {
      editor.off('focus', report)
      editor.off('blur', onBlur)
      void window.api.view.setEditorFocused(false)
    }
  }, [editor])

  // Format → <item>: run the command on the body editor, when it has the
  // focus (the menu item is disabled otherwise).
  useEffect(
    () =>
      window.api.onFormat((id) => {
        if (!editor || !canFormat || !editor.isFocused) return
        if (id === 'link') {
          openLink?.()
          return
        }
        FORMAT_COMMANDS.find((c) => c.id === id)?.run(editor)
      }),
    [editor, canFormat, openLink]
  )

  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-content" aria-label="Editor">
      <div
        className={[
          'toolbar justify-end gap-1 pr-2.5',
          insetForTrafficLights ? 'pl-[86px]' : 'pl-2.5',
          scrolled ? 'border-b-hairline' : ''
        ].join(' ')}
      >
        {onShowSidebar && (
          <button
            type="button"
            onClick={onShowSidebar}
            className="tool-button"
            aria-label="Show Sidebar"
            title="Show Sidebar (⌃⌘S)"
          >
            <SidebarLeftIcon size={18} />
          </button>
        )}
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
        {/* No Save button: autosave. A quiet state label instead. */}
        {shown && !shown.deletedAt && (
          <span
            role="status"
            aria-live="polite"
            className="mr-auto pl-1 text-[12px] text-label-3"
          >
            {status === 'editing' ? 'Editing' : 'Saved'}
          </span>
        )}
        <button
          type="button"
          disabled={!canFormat}
          onClick={() => shown && setRecordingFor(shown.id)}
          className="tool-button"
          aria-label="Record Video"
          title="Record Video: film yourself and add the transcript"
        >
          <VideoIcon size={18} />
        </button>
        {nowPage && (
          <button
            type="button"
            disabled={!canReset}
            onClick={openReset}
            className="tool-button"
            aria-label="Reset"
            title="Reset: keep this page as a checkpoint, then clear it"
          >
            <ResetIcon size={17} />
          </button>
        )}
        <button
          type="button"
          disabled={!canCheckpoint}
          onClick={onCreateCheckpoint}
          className="tool-button"
          aria-label="Create Checkpoint"
          title="Create Checkpoint (⇧⌘S)"
        >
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
        <button
          type="button"
          onClick={onToggleFocus}
          aria-label={focusMode ? 'Exit Focus' : 'Enter Focus'}
          aria-pressed={focusMode}
          title={`${focusMode ? 'Exit' : 'Enter'} Focus (⌃⌘F)`}
          className={['tool-button', focusMode ? 'bg-fill-2 text-label' : ''].join(' ')}
        >
          {focusMode ? <ExitFocusIcon size={17} /> : <EnterFocusIcon size={17} />}
        </button>
        <button type="button" onClick={onSearch} className="tool-button" aria-label="Search Entries" title="Search Entries (⌘F)">
          <SearchIcon size={17} />
        </button>
      </div>
      {previewing && preview && (
        <div className="flex flex-none items-center gap-2 border-b-hairline bg-fill-4 px-4 py-2" role="region" aria-label="Snapshot preview">
          <p className="min-w-0 flex-1 truncate text-[12px] text-label-2">
            Previewing{' '}
            <span className="font-medium text-label">
              {preview.kind === 'checkpoint' && preview.name ? `“${preview.name}”, ` : ''}
              {formatHistoryDate(parseDbDate(preview.createdAt))}
            </span>
          </p>
          <button type="button" className="push-button" onClick={() => void restorePreview()} disabled={!!shown.deletedAt}>
            Restore
          </button>
          <button type="button" className="push-button is-default" onClick={onEndPreview}>
            Done
          </button>
        </div>
      )}
      {formatOpen && editor && (
        <FormatPopover editor={editor} onOpenLink={() => openLink?.()} onClose={closeFormat} />
      )}

      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      >
        {previewing && preview && (
          <article className="mx-auto max-w-[760px] px-10 pb-[40vh] pt-3">
            <RevisionPreview key={preview.id} revision={preview} />
          </article>
        )}
        {shown ? (
          // The editor stays mounted while a snapshot shows, so the editing
          // session goes on and nothing pending is lost.
          // Its bottom space belongs to the editor, so a drop there counts.
          <article className="mx-auto max-w-[760px] px-10 pt-3" hidden={previewing}>
            <p className="mb-5 text-center text-[12px] text-label-3">
              {formatLongDate(parseDbDate(shown.updatedAt))}
            </p>
            {shown.deletedAt && (
              <p className="mb-5 rounded-md bg-fill-3 px-3 py-2 text-center text-[12px] text-label-2">
                This entry is in Recently Deleted. Restore it to edit.
              </p>
            )}
            <EntryEditor
              key={`${shown.id}:${editorVersion}`}
              entry={shown}
              titleLocked={nowPage}
              onSaved={onSaved}
              onStatus={setStatus}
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
      {recordingFor !== null && (
        <RecordSheet
          onSave={(video) => saveRecording(recordingFor, video)}
          onClose={() => setRecordingFor(null)}
        />
      )}
      {resetOpen && (
        <CheckpointSheet
          title="Reset Now"
          detail="Keeps this page as a checkpoint in History, then clears it."
          initialName={resetName(new Date())}
          confirmLabel="Save and Clear"
          onConfirm={resetNow}
          onCancel={() => setResetOpen(false)}
        />
      )}
    </section>
  )
}
