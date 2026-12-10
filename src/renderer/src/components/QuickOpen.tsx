import { useEffect, useMemo, useRef, useState } from 'react'
import type { EntrySummary, Folder } from '../../../shared/types'
import { rankByTitle, shownTitle } from '@renderer/lib/fuzzy'
import { formatListDate, parseDbDate } from '@renderer/lib/date'
import { SearchField } from '@renderer/components/SearchField'

const MAX_ROWS = 50

// The title with its matched letters in bold.
function Highlighted({ text, positions }: { text: string; positions: number[] }): JSX.Element {
  if (positions.length === 0) return <>{text}</>
  const marked = new Set(positions)
  const parts: JSX.Element[] = []
  let run = ''
  let runMarked = false
  const flush = (key: number): void => {
    if (!run) return
    parts.push(runMarked ? <b key={key} className="font-bold">{run}</b> : <span key={key}>{run}</span>)
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    if (marked.has(i) !== runMarked) {
      flush(i)
      runMarked = marked.has(i)
    }
    run += text[i]
  }
  flush(text.length)
  return <>{parts}</>
}

// Quick Open (View → Quick Open…, Cmd+K): a centered palette that opens any
// entry by title. The query matches titles fuzzily; an empty query shows the
// most recently modified entries. Up and Down move, Return opens, Esc
// closes. The focus goes into the field on open; the caller puts it back.
export function QuickOpen({
  folders,
  onOpen,
  onClose
}: {
  folders: Folder[]
  onOpen: (entry: EntrySummary) => void
  onClose: () => void
}): JSX.Element {
  const [entries, setEntries] = useState<EntrySummary[] | null>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
    // Not trashed, most recently modified first.
    void window.api.entries.list(null, 'modified').then(setEntries)
  }, [])

  const results = useMemo(() => rankByTitle(query, entries ?? []).slice(0, MAX_ROWS), [query, entries])
  const folderName = (id: number | null): string =>
    id === null ? '' : (folders.find((f) => f.id === id)?.name ?? '')

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    document.getElementById(`quick-open-row-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function handleKeyDown(e: React.KeyboardEvent): void {
    // The field handled it (Esc).
    if (e.defaultPrevented) return
    const count = results.length
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault()
      if (count) setActive((a) => (a + 1) % count)
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault()
      if (count) setActive((a) => (a - 1 + count) % count)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const chosen = results[active]
      if (chosen) onOpen(chosen.item)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/[0.06] pt-[14vh]"
      onMouseDown={(e) => {
        // A click outside closes the palette.
        if (e.target === e.currentTarget) {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Open"
        className="sheet flex h-fit max-h-[60vh] w-[520px] flex-col overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="p-2.5">
          <SearchField
            ref={field}
            value={query}
            onChange={setQuery}
            onEscape={onClose}
            placeholder="Open Entry by Title"
            label="Entry title"
            listId="quick-open-list"
            activeId={results.length > 0 ? `quick-open-row-${active}` : undefined}
          />
        </div>
        <div className="border-t-hairline" />
        <div
          id="quick-open-list"
          role="listbox"
          aria-label={query.trim() ? 'Matching entries' : 'Recent entries'}
          className="min-h-0 flex-1 overflow-y-auto p-1.5"
        >
          {!query.trim() && entries && entries.length > 0 && (
            <p className="px-2.5 pb-1 pt-0.5 text-[11px] font-semibold text-label-2">Recent</p>
          )}
          {entries && results.length === 0 && (
            <p className="py-6 text-center text-[13px] text-label-3" role="status">
              {query.trim() ? 'No Results' : 'No Entries'}
            </p>
          )}
          {results.map(({ item, positions }, i) => {
            const selected = i === active
            const folder = folderName(item.folderId)
            return (
              <div
                key={item.id}
                id={`quick-open-row-${i}`}
                role="option"
                aria-selected={selected}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setActive(i)}
                onClick={() => onOpen(item)}
                className={[
                  'flex items-baseline gap-2 rounded-sm px-2.5 py-1.5',
                  selected ? 'bg-accent text-white' : ''
                ].join(' ')}
              >
                <span
                  className={[
                    'min-w-0 flex-1 truncate',
                    item.title.trim() ? '' : selected ? 'text-white/70' : 'text-label-2'
                  ].join(' ')}
                >
                  <Highlighted text={shownTitle(item.title)} positions={positions} />
                </span>
                <span className={['shrink-0 text-[12px]', selected ? 'text-white/75' : 'text-label-2'].join(' ')}>
                  {folder ? `${folder} · ` : ''}
                  {formatListDate(parseDbDate(item.updatedAt))}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
