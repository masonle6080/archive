import { useEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  BLOCK_INSERTS,
  BLOCK_STYLES,
  INLINE_STYLES,
  LINK_SHORTCUT,
  LIST_STYLES,
  type FormatCommand
} from '@renderer/editor/format'

// The Format (Aa) popover under the editor toolbar button: paragraph styles,
// text styles, lists, and blocks, each with its shortcut.
export function FormatPopover({
  editor,
  onOpenLink,
  onClose
}: {
  editor: Editor
  onOpenLink: () => void
  onClose: () => void
}): JSX.Element {
  const panel = useRef<HTMLDivElement>(null)
  const all = [...BLOCK_STYLES, ...INLINE_STYLES, ...LIST_STYLES, ...BLOCK_INSERTS]
  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) => Object.fromEntries(all.map((c) => [c.id, c.isActive(ed)]))
  }) as Record<string, boolean>

  // Close on a click outside or on Escape.
  useEffect(() => {
    function onPointer(e: MouseEvent): void {
      const target = e.target as HTMLElement
      if (panel.current?.contains(target) || target.closest('[data-format-button]')) return
      onClose()
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        editor.commands.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [editor, onClose])

  const row = (command: FormatCommand): JSX.Element => (
    <button
      key={command.id}
      type="button"
      role="menuitemcheckbox"
      aria-checked={active[command.id]}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => command.run(editor)}
      className="popover-row"
    >
      <span className="w-4 text-accent">{active[command.id] ? '✓' : ''}</span>
      <span className="flex-1 text-left">{command.label}</span>
      {command.shortcut && <span className="text-label-3">{command.shortcut}</span>}
    </button>
  )

  return (
    <div
      ref={panel}
      role="menu"
      aria-label="Format"
      className="popover absolute right-2 top-[46px] z-30 w-[244px] p-1.5"
    >
      <div className="mb-1 grid grid-cols-4 gap-1">
        {INLINE_STYLES.map((command) => (
          <button
            key={command.id}
            type="button"
            aria-label={command.label}
            aria-pressed={active[command.id]}
            title={`${command.label} (${command.shortcut})`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => command.run(editor)}
            className={['segment-button', active[command.id] ? 'is-active' : ''].join(' ')}
          >
            {command.id === 'bold' ? (
              <span className="font-bold">B</span>
            ) : command.id === 'italic' ? (
              <span className="font-serif italic">I</span>
            ) : command.id === 'strike' ? (
              <span className="line-through">S</span>
            ) : (
              <span className="font-mono text-[11px]">{'</>'}</span>
            )}
          </button>
        ))}
      </div>
      {BLOCK_STYLES.map(row)}
      <div className="popover-separator" />
      {LIST_STYLES.map(row)}
      <div className="popover-separator" />
      {BLOCK_INSERTS.map(row)}
      <button
        type="button"
        role="menuitem"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onClose()
          onOpenLink()
        }}
        className="popover-row"
      >
        <span className="w-4" />
        <span className="flex-1 text-left">Link…</span>
        <span className="text-label-3">{LINK_SHORTCUT}</span>
      </button>
    </div>
  )
}
