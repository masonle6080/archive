import { useEffect, useRef, useState } from 'react'
import type { ShortcutGroup } from '../../../shared/types'

// Help → Archive Help (Cmd+?): a sheet with a short guide and every
// keyboard shortcut, read from the menu bar itself (see menu.ts), so the
// list is always what the menus show. Return, Esc, or Done closes it.
export function HelpSheet({ onClose }: { onClose: () => void }): JSX.Element {
  const [groups, setGroups] = useState<ShortcutGroup[] | null>(null)
  const done = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    void window.api.help.shortcuts().then(setGroups)
    done.current?.focus()
  }, [])

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/[0.06] pt-[52px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-sheet-title"
        className="sheet flex h-fit max-h-[calc(100%-80px)] w-[600px] flex-col"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
      >
        <div className="min-h-0 overflow-y-auto px-6 pb-2 pt-5">
          <h2 id="help-sheet-title" className="text-[15px] font-bold">
            Archive Help
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] leading-[1.45] text-label-2">
            <li>
              <b className="font-semibold text-label">Now</b> (⌘T) is one page for current goals and things parked
              for later. Reset keeps it as a checkpoint in History, then clears it.
            </li>
            <li>
              <b className="font-semibold text-label">Entries save themselves</b> as you type. Save (⌘S) saves now;
              Create Checkpoint (⇧⌘S) keeps a named version you can restore from the inspector’s History.
            </li>
            <li>
              <b className="font-semibold text-label">Thoughts</b> catch quick ideas (⇧⌘N) from anywhere in the app.
              Promote a thought to turn it into an entry.
            </li>
            <li>
              <b className="font-semibold text-label">Recently Deleted</b> keeps deleted entries for 30 days.
            </li>
            <li>
              Type Markdown as you write: <code className="font-mono"># </code> for a heading,{' '}
              <code className="font-mono">- </code> for a list, <code className="font-mono">- [ ] </code> for a
              checklist, <code className="font-mono">**bold**</code>.
            </li>
            <li>Theme and body font are in Archive → Settings (⌘,).</li>
          </ul>

          <h3 className="mt-4 text-[13px] font-bold">Keyboard Shortcuts</h3>
          <div className="mt-2 columns-2 gap-6">
            {groups?.map((group) => (
              <section key={group.menu} className="mb-3 break-inside-avoid" aria-label={`${group.menu} menu`}>
                <h4 className="mb-0.5 text-[11px] font-semibold text-label-2">{group.menu}</h4>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 text-[12px] leading-[1.6]">
                  {group.items.map((item) => (
                    <div key={item.label} className="contents">
                      <dt className="truncate text-label">{item.label}</dt>
                      <dd className="text-right font-sans tabular-nums text-label-2">{item.shortcut}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
        <div className="flex flex-none justify-end border-t-hairline px-5 py-3">
          <button ref={done} type="button" className="push-button is-default" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
