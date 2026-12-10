import { useEffect, useRef, useState } from 'react'
import type { Entry, EntryInput, Folder, Revision, RevisionDetail } from '../../../shared/types'
import { mediaMarkdown } from '@renderer/lib/media'
import { formatDate, formatDateTime } from '@renderer/lib/date'
import { renderMarkdown } from '@renderer/lib/markdown'
import { DropZone } from '@renderer/components/DropZone'
import { Divider } from '@renderer/components/Divider'
import { FadeIn } from '@renderer/components/FadeIn'

type Mode = 'view' | 'edit'
type SidePanel = 'none' | 'brainstorm' | 'history'

interface Draft {
  title: string
  body: string
  brainstorm: string
  folderId: number | null
}

function blankDraft(folderId: number | null): Draft {
  return { title: '', body: '', brainstorm: '', folderId }
}

function draftFromDetail(detail: Entry): Draft {
  return {
    title: detail.title,
    body: detail.body,
    brainstorm: detail.brainstorm ?? '',
    folderId: detail.folderId
  }
}

export function EntryPage({
  entry,
  folders,
  currentFolderId,
  onDone,
  onSaved,
  onFullWidthChange
}: {
  entry: { id: number } | 'new'
  folders: Folder[]
  currentFolderId: number | null
  onDone: () => void
  onSaved: () => void
  onFullWidthChange: (full: boolean) => void
}): JSX.Element {
  const [savedDetail, setSavedDetail] = useState<Entry | null>(null)
  const [mode, setMode] = useState<Mode>('view')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [sidePanel, setSidePanel] = useState<SidePanel>('none')
  const [revisions, setRevisions] = useState<Revision[]>([])
  const [previewRevisionId, setPreviewRevisionId] = useState<number | null>(null)
  const [revisionDetails, setRevisionDetails] = useState<Record<number, RevisionDetail>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  // Auto-grow the body textarea to fit its content instead of scrolling
  // internally — the page itself scrolls, the textarea just keeps expanding.
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft?.body, mode])

  useEffect(() => {
    if (entry === 'new') {
      setSavedDetail(null)
      setDraft(blankDraft(currentFolderId))
      setMode('edit')
      setSidePanel('none')
      return
    }
    setSavedDetail(null)
    setMode('view')
    setSidePanel('none')
    setPreviewRevisionId(null)
    setRevisionDetails({})
    window.api.entries.get(entry.id).then((d) => setSavedDetail(d))
  }, [entry])

  useEffect(() => {
    onFullWidthChange(mode === 'edit' && sidePanel !== 'none')
  }, [mode, sidePanel])

  // Reset only on true unmount (leaving the entry entirely) — a plain
  // dependency-keyed cleanup would also fire on every mode/sidePanel change,
  // flickering the layout narrow before the new value takes effect.
  useEffect(() => {
    return () => onFullWidthChange(false)
  }, [])

  function startEdit(): void {
    if (!savedDetail) return
    setDraft(draftFromDetail(savedDetail))
    setSidePanel('none')
    setPreviewRevisionId(null)
    setMode('edit')
  }

  function backFromEdit(): void {
    setSidePanel('none')
    setPreviewRevisionId(null)
    if (savedDetail) setMode('view')
    else onDone()
  }

  async function persistBrainstormIfNeeded(): Promise<void> {
    if (savedDetail && draft) {
      await window.api.entries.updateBrainstorm(savedDetail.id, draft.brainstorm)
    }
  }

  async function selectPanel(panel: 'brainstorm' | 'history'): Promise<void> {
    setPreviewRevisionId(null)
    if (sidePanel === panel) {
      if (panel === 'brainstorm') await persistBrainstormIfNeeded()
      setSidePanel('none')
      return
    }
    if (sidePanel === 'brainstorm') await persistBrainstormIfNeeded()
    if (panel === 'history' && savedDetail) {
      setRevisions(await window.api.entries.listRevisions(savedDetail.id))
    }
    setSidePanel(panel)
  }

  async function togglePreview(revisionId: number): Promise<void> {
    if (previewRevisionId === revisionId) {
      setPreviewRevisionId(null)
      return
    }
    if (!revisionDetails[revisionId] && savedDetail) {
      const detail = await window.api.entries.getRevision(savedDetail.id, revisionId)
      if (detail) setRevisionDetails((prev) => ({ ...prev, [revisionId]: detail }))
    }
    setPreviewRevisionId(revisionId)
  }

  async function revert(revisionId: number): Promise<void> {
    if (!savedDetail) return
    if (!confirm('Revert to this version? Unsaved changes in the form will be replaced.')) return
    const result = await window.api.entries.revertToRevision(savedDetail.id, revisionId)
    setSavedDetail(result)
    setDraft(draftFromDetail(result))
    setSidePanel('none')
    setPreviewRevisionId(null)
    onSaved()
  }

  async function importFiles(files: File[]): Promise<{ fileName: string; type: 'image' | 'video' }[]> {
    const results: { fileName: string; type: 'image' | 'video' }[] = []
    for (const file of files) {
      const sourcePath = window.api.media.getPathForFile(file)
      try {
        results.push(await window.api.media.import(sourcePath))
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not import file')
      }
    }
    return results
  }

  // Media live inline in the body: each import appends its Markdown.
  async function handleMediaDrop(files: File[]): Promise<void> {
    if (files.length === 0) return
    const imported = await importFiles(files)
    const blocks = imported.map((m) => mediaMarkdown(m.type, m.fileName))
    setDraft((d) => d && { ...d, body: [d.body.trimEnd(), ...blocks].filter(Boolean).join('\n\n') })
  }

  async function save(): Promise<void> {
    if (!draft) return
    if (!draft.title.trim()) {
      setError('Give it a title first.')
      return
    }
    setSaving(true)
    setError(null)

    const input: EntryInput = {
      title: draft.title.trim(),
      body: draft.body,
      brainstorm: draft.brainstorm || null,
      folderId: draft.folderId
    }

    try {
      const result = savedDetail
        ? await window.api.entries.update(savedDetail.id, input)
        : await window.api.entries.create(input)
      setSavedDetail(result)
      setSidePanel('none')
      setPreviewRevisionId(null)
      setMode('view')
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save entry')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(): Promise<void> {
    if (!savedDetail) return
    if (!confirm(`Move "${savedDetail.title}" to Recently Deleted?`)) return
    await window.api.entries.trash(savedDetail.id)
    onDone()
  }

  useEffect(() => {
    const offSave = window.api.onMenu('menu:save', () => {
      if (mode === 'edit') save()
    })
    return offSave
  }, [mode, draft, savedDetail])

  if (mode === 'view') {
    if (!savedDetail) return <p className="text-sm text-ink-400">Loading…</p>

    const createdLabel = formatDate(savedDetail.createdAt)
    const updatedLabel = formatDate(savedDetail.updatedAt)
    const wasEdited = updatedLabel !== createdLabel

    return (
      <FadeIn>
        <button onClick={onDone} className="text-sm text-ink-400 hover:text-accent-600 mb-8">
          ← Back
        </button>

        <p className="text-xs text-ink-400 tracking-wide mb-2">
          Created {createdLabel}
          {wasEdited && <> · Updated {updatedLabel}</>}
        </p>
        <div className="flex items-center justify-between gap-4 mb-3">
          <h1 className="font-serif font-medium text-3xl text-ink-800">{savedDetail.title}</h1>
          <button
            onClick={startEdit}
            className="inline-flex items-center h-8 px-3 rounded-lg text-sm font-medium bg-accent-600 text-paper hover:bg-accent-500 transition-colors shrink-0"
          >
            Edit
          </button>
        </div>
        <article
          className="prose-journal mt-8"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(savedDetail.body) }}
        />

      </FadeIn>
    )
  }

  // edit mode
  if (!draft) return <p className="text-sm text-ink-400">Loading…</p>

  const panelButtonClass = (active: boolean): string =>
    ['text-sm transition-colors', active ? 'text-accent-600' : 'text-ink-500 hover:text-accent-600'].join(
      ' '
    )

  const previewRevision =
    previewRevisionId != null ? revisions.find((r) => r.id === previewRevisionId) : undefined
  const previewDetail = previewRevisionId != null ? revisionDetails[previewRevisionId] : undefined

  return (
    <div className="pb-16 flex gap-10 items-start">
      <div className="flex-1 max-w-2xl min-w-0">
        <div className="flex items-center justify-between mb-8">
          <button onClick={backFromEdit} className="text-sm text-ink-400 hover:text-accent-600">
            ← {savedDetail ? 'Back' : 'Back to list'}
          </button>
          <button
            disabled={saving}
            onClick={save}
            className="inline-flex items-center h-8 px-3 rounded-lg text-sm font-medium bg-accent-600 text-paper hover:bg-accent-500 disabled:opacity-50 transition-colors"
          >
            Save
          </button>
        </div>

        {error && <p className="text-sm text-rose-600 mb-4">{error}</p>}

        <div className="flex items-center gap-4 mb-2">
          <input
            value={draft.title}
            onChange={(e) =>
              setDraft(
                (d) =>
                  d && {
                    ...d,
                    title: e.target.value
                  }
              )
            }
            placeholder="Entry title"
            className="flex-1 min-w-0 font-serif font-medium text-3xl text-ink-800 bg-transparent outline-none placeholder:text-ink-300"
          />
          <div className="flex items-center gap-4 shrink-0">
            <button onClick={() => selectPanel('brainstorm')} className={panelButtonClass(sidePanel === 'brainstorm')}>
              Brainstorm
            </button>
            {savedDetail && (
              <button onClick={() => selectPanel('history')} className={panelButtonClass(sidePanel === 'history')}>
                History
              </button>
            )}
            {savedDetail && (
              <button onClick={handleDelete} className="text-sm text-ink-400 hover:text-accent-600">
                Delete
              </button>
            )}
          </div>
        </div>

        {previewRevision ? (
          <div>
            <div className="flex items-center justify-between gap-4 mb-6 px-4 py-3 rounded-lg border border-accent-400/50 bg-line-50">
              <div>
                <p className="text-xs font-medium text-accent-600 mb-0.5">
                  Viewing an earlier version
                </p>
                <p className="text-sm text-ink-600">{formatDateTime(previewRevision.createdAt)}</p>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <button
                  onClick={() => setPreviewRevisionId(null)}
                  className="text-sm text-ink-500 hover:text-accent-600 transition-colors"
                >
                  Return to editing
                </button>
                <button
                  onClick={() => revert(previewRevision.id)}
                  className="inline-flex items-center h-8 px-3 rounded-lg text-sm font-medium bg-accent-600 text-paper hover:bg-accent-500 transition-colors"
                >
                  Restore this version
                </button>
              </div>
            </div>

            {!previewDetail ? (
              <p className="text-sm text-ink-400">Loading…</p>
            ) : (
              <div className="opacity-80">
                <h2 className="font-serif font-medium text-2xl text-ink-800 mb-2">{previewDetail.title}</h2>
                <article
                  className="prose-journal"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(previewDetail.body) }}
                />
              </div>
            )}
          </div>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm text-ink-400 mb-6">
              <span>Folder:</span>
              <select
                value={draft.folderId ?? ''}
                onChange={(e) =>
                  setDraft((d) => d && { ...d, folderId: e.target.value ? Number(e.target.value) : null })
                }
                className="bg-transparent outline-none text-ink-600"
              >
                <option value="">No folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>

            <DropZone onFiles={handleMediaDrop} multiple className="mb-6">
              <div className="w-full h-16 border border-dashed border-line-300 rounded-lg flex items-center justify-center text-sm text-ink-400">
                Drag images or video here to add them to the body
              </div>
            </DropZone>

            <Divider className="mb-6" />

            <p className="text-xs font-medium text-ink-400 mb-2">Body (Markdown)</p>

            <textarea
              ref={bodyRef}
              value={draft.body}
              onChange={(e) => setDraft((d) => d && { ...d, body: e.target.value })}
              placeholder="Write in Markdown…"
              rows={4}
              className="w-full text-base text-ink-700 leading-relaxed bg-transparent outline-none placeholder:text-ink-300 mb-6 resize-none overflow-hidden"
            />
          </>
        )}
      </div>

      {sidePanel === 'brainstorm' && (
        <div className="flex-1 min-w-0 border-l border-line-200/70 pl-10 sticky top-0">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-ink-400">Brainstorm</p>
            <button
              onClick={() => selectPanel('brainstorm')}
              className="text-xs text-ink-400 hover:text-accent-600"
            >
              Close
            </button>
          </div>
          <textarea
            autoFocus
            value={draft.brainstorm}
            onChange={(e) => setDraft((d) => d && { ...d, brainstorm: e.target.value })}
            placeholder="Loose notes, outline, half-formed ideas…"
            rows={28}
            className="w-full text-base text-ink-700 leading-relaxed bg-transparent outline-none placeholder:text-ink-300 resize-y"
          />
        </div>
      )}

      {sidePanel === 'history' && (
        <div className="w-72 shrink-0 border-l border-line-200/70 pl-10 sticky top-0">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-ink-400">History</p>
            <button
              onClick={() => selectPanel('history')}
              className="text-xs text-ink-400 hover:text-accent-600"
            >
              Close
            </button>
          </div>
          {revisions.length === 0 ? (
            <p className="text-sm text-ink-400">No edits yet — this history fills in each time you save.</p>
          ) : (
            <div className="flex flex-col">
              {revisions.map((r, i) => {
                const active = previewRevisionId === r.id
                return (
                  <div key={r.id}>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <button
                        onClick={() => togglePreview(r.id)}
                        className={[
                          'text-sm transition-colors text-left',
                          active ? 'text-accent-600' : 'text-ink-700 hover:text-accent-600'
                        ].join(' ')}
                      >
                        {formatDateTime(r.createdAt)}
                      </button>
                      <button
                        onClick={() => revert(r.id)}
                        className="text-xs text-accent-600 hover:text-accent-500 shrink-0"
                      >
                        Revert
                      </button>
                    </div>
                    {i < revisions.length - 1 && <Divider />}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
