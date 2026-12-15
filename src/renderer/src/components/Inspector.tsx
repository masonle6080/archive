import { useCallback, useEffect, useRef, useState } from 'react'
import type { Entry, Folder, Revision } from '../../../shared/types'
import { textStats } from '../../../shared/text-stats'
import { formatHistoryDate, formatLongDate, parseDbDate } from '@renderer/lib/date'
import { registerFlush } from '@renderer/lib/flush'
import { BookmarkIcon, ChevronUpDownIcon } from '@renderer/components/icons'

type Tab = 'brainstorm' | 'info' | 'history'

const TABS: { id: Tab; label: string }[] = [
  { id: 'brainstorm', label: 'Brainstorm' },
  { id: 'info', label: 'Info' },
  { id: 'history', label: 'History' }
]

const TAB_KEY = 'archive.inspectorTab'
const BRAINSTORM_SAVE_DELAY_MS = 500

function storedTab(): Tab {
  const value = localStorage.getItem(TAB_KEY)
  return value === 'info' || value === 'history' ? value : 'brainstorm'
}

// The right pane: Brainstorm, Info, and History for the open entry (History
// only, for the Now page). Every tab stays mounted and only the selected one shows, so a pending
// brainstorm save is not lost when the user switches tabs.
export function Inspector({
  entryId,
  folders,
  refreshToken,
  onFolderChanged,
  previewRevisionId,
  onPreview,
  historyOnly = false
}: {
  entryId: number | null
  folders: Folder[]
  refreshToken: number
  /** The entry moved to another folder: the list and sidebar counts change. */
  onFolderChanged: () => void
  /** The snapshot shown in the editor area, if any. */
  previewRevisionId: number | null
  /** Shows a snapshot read-only in the editor area, or ends the preview. */
  onPreview: (revisionId: number | null) => void
  /** Show the History tab only (the Now page): no Brainstorm, no Info. */
  historyOnly?: boolean
}): JSX.Element {
  const [chosenTab, setChosenTab] = useState<Tab>(storedTab)
  // The Now page shows History, and leaves the stored choice as it was.
  const tab: Tab = historyOnly ? 'history' : chosenTab
  const tabs = historyOnly ? TABS.filter((t) => t.id === 'history') : TABS
  const [entry, setEntry] = useState<Entry | null>(null)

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

  function selectTab(next: Tab): void {
    localStorage.setItem(TAB_KEY, next)
    setChosenTab(next)
  }

  // A saved brainstorm, kept here so a later render shows the new text.
  const onBrainstormSaved = useCallback((id: number, text: string) => {
    setEntry((e) => (e && e.id === id ? { ...e, brainstorm: text } : e))
  }, [])

  return (
    <aside
      className="flex h-full w-[264px] flex-none flex-col border-l-hairline bg-content"
      aria-label="Inspector"
    >
      <div className="toolbar justify-center px-3">
        <div
          role="tablist"
          aria-label="Inspector"
          className="segmented w-full"
          onKeyDown={(e) => {
            // Left and Right move between the tabs; only the selected tab is
            // a tab stop.
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            const index = tabs.findIndex((t) => t.id === tab)
            const next = tabs[(index + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
            selectTab(next.id)
            document.getElementById(`inspector-tab-${next.id}`)?.focus()
          }}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`inspector-tab-${t.id}`}
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              aria-controls={`inspector-panel-${t.id}`}
              onClick={() => selectTab(t.id)}
              className={['segmented-item', tab === t.id ? 'is-selected' : ''].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`inspector-panel-${t.id}`}
          aria-labelledby={`inspector-tab-${t.id}`}
          hidden={tab !== t.id}
          className="min-h-0 flex-1 flex-col overflow-y-auto [&:not([hidden])]:flex"
        >
          {!shown ? (
            entryId === null && <Placeholder title="No Entry Selected" />
          ) : t.id === 'brainstorm' ? (
            <BrainstormField key={shown.id} entry={shown} onSaved={onBrainstormSaved} />
          ) : t.id === 'history' ? (
            <HistoryPanel
              entryId={shown.id}
              refreshToken={refreshToken}
              selectedId={previewRevisionId}
              onSelect={onPreview}
            />
          ) : (
            <InfoPanel entry={shown} folders={folders} onFolderChanged={onFolderChanged} />
          )}
        </div>
      ))}
    </aside>
  )
}

function Placeholder({ title, detail }: { title: string; detail?: string }): JSX.Element {
  return (
    <div className="m-auto max-w-[200px] text-center">
      <p className="text-[13px] font-medium text-label-3">{title}</p>
      {detail && <p className="mt-1 text-[11px] text-label-3">{detail}</p>}
    </div>
  )
}

// The entry's plain-text brainstorm notes. Keyed by entry id, so it loads
// the text once per entry and a refresh never resets what the user types.
// It saves after a short pause, when the field loses focus, and when the
// entry closes. A brainstorm save creates no revision.
function BrainstormField({
  entry,
  onSaved
}: {
  entry: Entry
  onSaved: (id: number, text: string) => void
}): JSX.Element {
  const [text, setText] = useState(entry.brainstorm ?? '')
  const saved = useRef(entry.brainstorm ?? '')
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const id = entry.id
  const editable = !entry.deletedAt

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next === null || next === saved.current) return
    saved.current = next
    onSavedRef.current(id, next)
    await window.api.entries.updateBrainstorm(id, next)
  }, [id])

  // Cmd+S, window blur, close, and quit flush the brainstorm too.
  useEffect(() => registerFlush(flush), [flush])
  useEffect(() => () => void flush(), [flush])

  function change(value: string): void {
    setText(value)
    pending.current = value
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), BRAINSTORM_SAVE_DELAY_MS)
  }

  return (
    <textarea
      value={text}
      readOnly={!editable}
      onChange={(e) => change(e.target.value)}
      onBlur={() => void flush()}
      placeholder="Notes, ideas, an outline…"
      aria-label="Brainstorm"
      spellCheck
      className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 pb-4 pt-1 text-[13px] leading-[1.5] text-label placeholder:text-label-3"
    />
  )
}

// Snapshots and checkpoints, newest first. A checkpoint shows its name and a
// bookmark; an auto snapshot shows its date. Selecting one previews it in
// the editor area, where Restore is.
function HistoryPanel({
  entryId,
  refreshToken,
  selectedId,
  onSelect
}: {
  entryId: number
  refreshToken: number
  selectedId: number | null
  onSelect: (revisionId: number | null) => void
}): JSX.Element {
  const [revisions, setRevisions] = useState<Revision[] | null>(null)

  useEffect(() => {
    let current = true
    window.api.entries.listRevisions(entryId).then((list) => current && setRevisions(list))
    return () => {
      current = false
    }
  }, [entryId, refreshToken])

  if (!revisions) return <></>
  if (revisions.length === 0) {
    return (
      <Placeholder
        title="No History"
        detail="A snapshot is kept each time you finish editing. Create a checkpoint with ⇧⌘S."
      />
    )
  }

  return (
    <ul className="px-2 pb-3 pt-1" aria-label="History">
      {revisions.map((r) => {
        const selected = r.id === selectedId
        const date = formatHistoryDate(parseDbDate(r.createdAt))
        return (
          <li key={r.id}>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={r.kind === 'checkpoint' ? `Checkpoint ${r.name}, ${date}` : `Snapshot, ${date}`}
              onClick={() => onSelect(selected ? null : r.id)}
              className={['history-row', selected ? 'is-selected' : ''].join(' ')}
            >
              {r.kind === 'checkpoint' ? (
                <>
                  <span className="flex w-full min-w-0 items-center gap-1.5 text-[13px] font-medium text-label">
                    <BookmarkIcon size={13} className="flex-none text-accent" />
                    <span className="truncate">{r.name}</span>
                  </span>
                  <span className="pl-[19px] text-[11px] text-label-2">{date}</span>
                </>
              ) : (
                <>
                  <span className="text-[13px] text-label">{date}</span>
                  <span className="w-full truncate text-[11px] text-label-2">{r.title || 'Untitled'}</span>
                </>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function InfoPanel({
  entry,
  folders,
  onFolderChanged
}: {
  entry: Entry
  folders: Folder[]
  onFolderChanged: () => void
}): JSX.Element {
  const folderName = folders.find((f) => f.id === entry.folderId)?.name ?? 'None'
  const stats = textStats(entry.body)
  const canMove = !entry.deletedAt

  async function chooseFolder(): Promise<void> {
    const choice = await window.api.popupMenu([
      { id: 'none', label: 'None', checked: entry.folderId === null },
      { type: 'separator' },
      ...folders.map((f) => ({ id: String(f.id), label: f.name, checked: f.id === entry.folderId }))
    ])
    if (choice === null) return
    const folderId = choice === 'none' ? null : Number(choice)
    if (folderId === entry.folderId) return
    await window.api.entries.moveToFolder(entry.id, folderId)
    onFolderChanged()
  }

  return (
    <div className="px-4 pb-4 pt-1">
      <dl className="info-grid">
        <dt>Folder</dt>
        <dd>
          <button
            type="button"
            disabled={!canMove}
            onClick={() => void chooseFolder()}
            aria-label={`Folder: ${folderName}`}
            aria-haspopup="menu"
            className="popup-button"
          >
            <span className="truncate">{folderName}</span>
            <ChevronUpDownIcon size={12} className="flex-none" />
          </button>
        </dd>
      </dl>
      <div className="my-3 border-t-hairline" />
      <dl className="info-grid">
        <dt>Created</dt>
        <dd className="selectable">{formatLongDate(parseDbDate(entry.createdAt))}</dd>
        <dt>Modified</dt>
        <dd className="selectable">{formatLongDate(parseDbDate(entry.updatedAt))}</dd>
      </dl>
      <div className="my-3 border-t-hairline" />
      <dl className="info-grid">
        <dt>Words</dt>
        <dd className="tabular-nums">{stats.words.toLocaleString()}</dd>
        <dt>Characters</dt>
        <dd className="tabular-nums">{stats.characters.toLocaleString()}</dd>
      </dl>
    </div>
  )
}
