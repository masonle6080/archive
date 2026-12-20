import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Extension, type Editor } from '@tiptap/core'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { Placeholder } from '@tiptap/extensions'
import { NodeSelection } from '@tiptap/pm/state'
import type { Entry } from '../../../shared/types'
import { contentExtensions } from '@renderer/editor/schema'
import { markdownSchema, parseMarkdown } from '@renderer/editor/markdown'
import { ImageView, VideoView, importFiles, importPaths, mediaFiles } from '@renderer/editor/media-views'
import { paragraphNodes, registerOpenEntry, type Addition } from '@renderer/editor/additions'
import { dismissTranscription, transcribeInto, useTranscription } from '@renderer/lib/transcription'
import { splitBody, type StripItem } from '@renderer/editor/strip'
import { MediaStrip, STRIP_DRAG_TYPE } from '@renderer/components/MediaStrip'
import { INLINE_STYLES, LINK_SHORTCUT, normalizeHref } from '@renderer/editor/format'
import { useEntrySave, type SaveStatus } from '@renderer/editor/use-entry-save'
import { LinkIcon } from '@renderer/components/icons'

/** Opens the link field for the selection, or for the link at the cursor. */
export type OpenLinkEditor = () => void

// One entry's title, media strip, and text. The parent keys this by entry
// id, so the editor loads an entry once and a list refresh never resets the
// text. The body's images and videos go to the strip (see editor/strip.ts);
// the text editor holds the rest. A file dropped or pasted anywhere on the
// entry is imported and added at the end of the strip.
export function EntryEditor({
  entry,
  titleLocked = false,
  onSaved,
  onEditor,
  onLinkEditor,
  onStatus
}: {
  entry: Entry
  /** The title cannot change (the Now page): it shows read-only. */
  titleLocked?: boolean
  onSaved: (entry: Entry) => void
  /** The autosave state, for the toolbar's quiet Saved / Editing label. */
  onStatus: (status: SaveStatus) => void
  /** The editor, for the toolbar's Format popover; null when it goes away. */
  onEditor: (editor: Editor | null) => void
  onLinkEditor: (open: OpenLinkEditor | null) => void
}): JSX.Element {
  const save = useEntrySave(entry, onSaved, onStatus)
  const [title, setTitle] = useState(entry.title)
  const titleRef = useRef(entry.title)
  const titleField = useRef<HTMLTextAreaElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const openLinkRef = useRef<OpenLinkEditor>(() => {})
  const editable = !entry.deletedAt
  // Split once, on load.
  const [loaded] = useState(() => splitBody(entry.body))
  const [media, setMedia] = useState<readonly StripItem[]>(loaded.media)
  const mediaRef = useRef(loaded.media as readonly StripItem[])
  const transcription = useTranscription(entry.id)
  const addRef = useRef<(addition: Addition) => void>(() => {})
  const unregister = useRef<() => void>(() => {})
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
      unregister.current()
    },
    []
  )

  // Shift+Cmd+K opens the link field (Cmd+K is Quick Open).
  const linkShortcut = useMemo(
    () =>
      Extension.create({
        name: 'linkShortcut',
        addKeyboardShortcuts() {
          return {
            'Mod-Shift-k': () => {
              openLinkRef.current()
              return true
            }
          }
        }
      }),
    []
  )

  const editor = useEditor({
    extensions: [
      ...contentExtensions({ image: ImageView, video: VideoView }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
      linkShortcut
    ],
    content: parseMarkdown(loaded.text, markdownSchema).toJSON(),
    editable,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'entry-body entry-text', 'aria-label': 'Body', spellcheck: 'true' },
      // Cmd-click opens a link in the browser; a plain click places the caret.
      handleClick: (_view, _pos, event) => {
        if (!event.metaKey) return false
        const link = (event.target as HTMLElement).closest('a')
        if (!link?.href) return false
        window.open(link.href, '_blank')
        return true
      }
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed
      save.setBaseline(entry.title, mediaRef.current, ed.state.doc)
      // Only now: an earlier change would count as already saved.
      unregister.current = registerOpenEntry(entry.id, (addition) => addRef.current(addition))
    },
    onUpdate: ({ editor: ed }) => save.change(titleRef.current, mediaRef.current, ed.state.doc)
  })

  useEffect(() => {
    onEditor(editor)
    return () => onEditor(null)
  }, [editor, onEditor])

  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])

  // A new entry with no title starts in the title field.
  useEffect(() => {
    if (!entry.title && !entry.body && editable) titleField.current?.focus()
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The title field grows with its text, and again when its width changes
  // (the inspector or sidebar opens or closes, or the window resizes).
  const fitTitle = useCallback(() => {
    const field = titleField.current
    if (!field) return
    field.style.height = '0px'
    field.style.height = `${field.scrollHeight}px`
  }, [])
  useLayoutEffect(fitTitle, [title, fitTitle])
  useEffect(() => {
    const field = titleField.current
    if (!field) return
    let width = field.clientWidth
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return
      width = field.clientWidth
      fitTitle()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [fitTitle])

  function changeTitle(value: string): void {
    const next = value.replace(/\n/g, ' ')
    setTitle(next)
    titleRef.current = next
    if (editor) save.change(next, mediaRef.current, editor.state.doc)
  }

  const changeMedia = useCallback(
    (next: readonly StripItem[]) => {
      const ed = editorRef.current
      if (!mounted.current || !ed) return
      mediaRef.current = next
      setMedia(next)
      save.change(titleRef.current, next, ed.state.doc)
    },
    [save]
  )

  // Imports finish after the drop; each lands at the end of the strip as it
  // is then. An entry closed meanwhile keeps nothing (the sweep frees it).
  const appendMedia = useCallback(
    (items: StripItem[]) => {
      if (items.length) changeMedia([...mediaRef.current, ...items])
    },
    [changeMedia]
  )

  // A recording or a transcript that arrives while this entry is open.
  addRef.current = ({ media: items = [], paragraphs = [] }) => {
    appendMedia(items)
    const ed = editorRef.current
    if (!ed || !paragraphs.length) return
    // After the text, in place of an empty last paragraph. A plain
    // transaction, so the cursor stays where the user is writing.
    const { doc, schema, tr } = ed.state
    const last = doc.lastChild
    const end = doc.content.size
    const from = last?.type.name === 'paragraph' && last.content.size === 0 ? end - last.nodeSize : end
    ed.view.dispatch(tr.replaceWith(from, end, paragraphNodes(schema, paragraphs)))
  }

  const addFromPanel = useCallback(async () => {
    const paths = await window.api.media.choose()
    appendMedia(await importPaths(paths))
  }, [appendMedia])

  // Drop or paste of image and video files anywhere on the entry: title,
  // strip, or text. Capture, so the text editor never inserts them itself.
  // A thumbnail dragged out of the strip drops nowhere.
  function onDragOverCapture(event: React.DragEvent): void {
    if (!editable) return
    const types = event.dataTransfer.types
    if (types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
  }
  function onDropCapture(event: React.DragEvent): void {
    const types = event.dataTransfer.types
    if (types.includes(STRIP_DRAG_TYPE)) {
      if ((event.target as HTMLElement).closest('.media-strip')) return
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const files = mediaFiles(event.dataTransfer.files)
    if (!files.length || !editable) return
    event.preventDefault()
    event.stopPropagation()
    void importFiles(files).then(appendMedia)
  }
  function onPasteCapture(event: React.ClipboardEvent): void {
    const files = mediaFiles(event.clipboardData.files)
    if (!files.length || !editable) return
    event.preventDefault()
    event.stopPropagation()
    void importFiles(files).then(appendMedia)
  }

  const openLinkEditor = useCallback(() => {
    const ed = editorRef.current
    if (!ed || !ed.isEditable) return
    if (ed.isActive('link')) ed.chain().focus().extendMarkRange('link').run()
    setLinkDraft(ed.getAttributes('link').href ?? '')
  }, [])
  openLinkRef.current = openLinkEditor

  // Show or hide the floating toolbar's link field now: the toolbar checks
  // its state on each editor transaction.
  useEffect(() => {
    const ed = editorRef.current
    if (ed && !ed.isDestroyed) ed.view.dispatch(ed.state.tr.setMeta('linkDraft', linkDraft))
  }, [linkDraft])

  useEffect(() => {
    onLinkEditor(openLinkEditor)
    return () => onLinkEditor(null)
  }, [onLinkEditor, openLinkEditor])

  function applyLink(value: string): void {
    const ed = editorRef.current
    setLinkDraft(null)
    if (!ed) return
    const href = normalizeHref(value)
    if (!href) {
      ed.chain().focus().extendMarkRange('link').unsetLink().run()
    } else if (ed.state.selection.empty && !ed.isActive('link')) {
      // No text to link: insert the URL itself as the link text.
      ed.chain().focus().insertContent({ type: 'text', text: value.trim(), marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      ed.chain().focus().extendMarkRange('link').setLink({ href }).run()
    }
  }

  return (
    <div className="pb-[40vh]" onDragOverCapture={onDragOverCapture} onDropCapture={onDropCapture} onPasteCapture={onPasteCapture}>
      <textarea
        ref={titleField}
        value={title}
        rows={1}
        readOnly={!editable || titleLocked}
        tabIndex={titleLocked ? -1 : undefined}
        placeholder="Title"
        aria-label="Title"
        spellCheck
        onChange={(e) => changeTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === title.length)) {
            e.preventDefault()
            editor?.commands.focus('start')
          }
        }}
        className="entry-title entry-text block w-full resize-none overflow-hidden bg-transparent text-label placeholder:text-label-3"
      />
      <MediaStrip
        items={media}
        editable={editable}
        onChange={changeMedia}
        onAdd={() => void addFromPanel()}
        onTranscribe={(fileName) => void transcribeInto(entry.id, fileName)}
      />
      {transcription && (
        <p role="status" className="mt-2 text-[12px] text-label-2">
          {transcription.kind === 'working' ? (
            'Transcribing video…'
          ) : (
            <>
              {transcription.message}{' '}
              <button type="button" className="underline" onClick={() => dismissTranscription(entry.id)}>
                Dismiss
              </button>
            </>
          )}
        </p>
      )}
      <EditorContent editor={editor} className="mt-3" />
      {editor && (
        <SelectionToolbar
          editor={editor}
          linkDraft={linkDraft}
          onOpenLink={openLinkEditor}
          onApplyLink={applyLink}
          onCancelLink={() => {
            setLinkDraft(null)
            editor.commands.focus()
          }}
        />
      )}
    </div>
  )
}

// The floating toolbar over a text selection. It also holds the link field.
function SelectionToolbar({
  editor,
  linkDraft,
  onOpenLink,
  onApplyLink,
  onCancelLink
}: {
  editor: Editor
  linkDraft: string | null
  onOpenLink: () => void
  onApplyLink: (value: string) => void
  onCancelLink: () => void
}): JSX.Element {
  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      ...Object.fromEntries(INLINE_STYLES.map((s) => [s.id, s.isActive(ed)])),
      link: ed.isActive('link')
    })
  }) as Record<string, boolean>
  const linkDraftRef = useRef(linkDraft)
  linkDraftRef.current = linkDraft

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: 'top', offset: 8 }}
      shouldShow={({ editor: ed, state }) => {
        if (linkDraftRef.current !== null) return true
        if (!ed.isEditable || state.selection.empty) return false
        if (state.selection instanceof NodeSelection) return false
        return !ed.isActive('codeBlock')
      }}
      className="floating-toolbar"
    >
      {linkDraft !== null ? (
        <LinkField initial={linkDraft} onApply={onApplyLink} onCancel={onCancelLink} />
      ) : (
        <>
          {INLINE_STYLES.map((style) => (
            <button
              key={style.id}
              type="button"
              aria-label={style.label}
              aria-pressed={active[style.id]}
              title={`${style.label} (${style.shortcut})`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => style.run(editor)}
              className={['floating-button', active[style.id] ? 'is-active' : ''].join(' ')}
            >
              <InlineGlyph id={style.id} />
            </button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-separator" aria-hidden />
          <button
            type="button"
            aria-label="Link"
            aria-pressed={active.link}
            title={`Link (${LINK_SHORTCUT})`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenLink}
            className={['floating-button', active.link ? 'is-active' : ''].join(' ')}
          >
            <LinkIcon size={15} />
          </button>
        </>
      )}
    </BubbleMenu>
  )
}

function InlineGlyph({ id }: { id: string }): JSX.Element {
  switch (id) {
    case 'bold':
      return <span className="font-bold">B</span>
    case 'italic':
      return <span className="font-serif italic">I</span>
    case 'strike':
      return <span className="line-through">S</span>
    default:
      return <span className="font-mono text-[11px]">{'</>'}</span>
  }
}

function LinkField({
  initial,
  onApply,
  onCancel
}: {
  initial: string
  onApply: (value: string) => void
  onCancel: () => void
}): JSX.Element {
  const [value, setValue] = useState(initial)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  return (
    <form
      className="flex items-center gap-1 px-1"
      onSubmit={(e) => {
        e.preventDefault()
        onApply(value)
      }}
    >
      <LinkIcon size={14} className="shrink-0 text-label-2" />
      <input
        ref={field}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
        onBlur={onCancel}
        placeholder="Paste or type a link"
        aria-label="Link address"
        className="w-56 bg-transparent px-1 py-0.5 text-[13px] text-label outline-none placeholder:text-label-3"
      />
    </form>
  )
}
