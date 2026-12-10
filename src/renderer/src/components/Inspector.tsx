import { useCallback, useEffect, useRef, useState } from 'react'
import type { Entry, Folder } from '../../../shared/types'
import { textStats } from '../../../shared/text-stats'
import { formatLongDate, parseDbDate } from '@renderer/lib/date'
import { ChevronUpDownIcon } from '@renderer/components/icons'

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

// The right pane: Brainstorm, Info, and History (#13) for the open entry.
// Every tab stays mounted and only the selected one shows, so a pending
// brainstorm save is not lost when the user switches tabs.
export function Inspector({
  entryId,
  folders,
  refreshToken,
  onFolderChanged
}: {
  entryId: number | null
  folders: Folder[]
  refreshToken: number
  /** The entry moved to another folder: the list and sidebar counts change. */
  onFolderChanged: () => void
}): JSX.Element {
  const [tab, setTab] = useState<Tab>(storedTab)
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
    setTab(next)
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
        <div role="tablist" aria-label="Inspector" className="segmented w-full">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`inspector-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`inspector-panel-${t.id}`}
              onClick={() => selectTab(t.id)}
              className={['segmented-item', tab === t.id ? 'is-selected' : ''].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {TABS.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`inspector-panel-${t.id}`}
          aria-labelledby={`inspector-tab-${t.id}`}
          hidden={tab !== t.id}
          className="min-h-0 flex-1 flex-col overflow-y-auto [&:not([hidden])]:flex"
        >
          {t.id === 'history' ? (
            <Placeholder title="No History" detail="Snapshots and checkpoints of this entry appear here." />
          ) : !shown ? (
            entryId === null && <Placeholder title="No Entry Selected" />
          ) : t.id === 'brainstorm' ? (
            <BrainstormField key={shown.id} entry={shown} onSaved={onBrainstormSaved} />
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

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next === null || next === saved.current) return
    saved.current = next
    onSavedRef.current(id, next)
    void window.api.entries.updateBrainstorm(id, next)
  }, [id])

  useEffect(() => () => flush(), [flush])

  function change(value: string): void {
    setText(value)
    pending.current = value
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, BRAINSTORM_SAVE_DELAY_MS)
  }

  return (
    <textarea
      value={text}
      readOnly={!editable}
      onChange={(e) => change(e.target.value)}
      onBlur={flush}
      placeholder="Notes, ideas, an outline…"
      aria-label="Brainstorm"
      spellCheck
      className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 pb-4 pt-1 text-[13px] leading-[1.5] text-label placeholder:text-label-3"
    />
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
