import { forwardRef } from 'react'
import { ClearIcon, SearchIcon } from '@renderer/components/icons'

// A HIG search field: a magnifier, the text, and a clear button while it
// holds text. Esc goes to `onEscape` (the list clears its filter).
export const SearchField = forwardRef<
  HTMLInputElement,
  {
    value: string
    onChange: (value: string) => void
    onEscape: () => void
    /** Down arrow: move into the results. */
    onArrowDown?: () => void
    placeholder?: string
    label: string
    /** The listbox the field drives, for a combobox (Quick Open). */
    listId?: string
    /** The active option in that listbox. */
    activeId?: string
  }
>(function SearchField(
  { value, onChange, onEscape, onArrowDown, placeholder = 'Search', label, listId, activeId },
  ref
) {
  return (
    <div className="search-field">
      <SearchIcon size={14} className="shrink-0" />
      <input
        ref={ref}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        role={listId ? 'combobox' : undefined}
        aria-controls={listId}
        aria-expanded={listId ? true : undefined}
        aria-activedescendant={activeId}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onEscape()
          } else if (e.key === 'ArrowDown' && onArrowDown) {
            e.preventDefault()
            onArrowDown()
          }
        }}
      />
      {value && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Clear Search"
          title="Clear"
          className="flex h-5 w-5 shrink-0 items-center justify-center text-label-3 hover:text-label-2"
          // Keep the focus in the field.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange('')}
        >
          <ClearIcon size={14} />
        </button>
      )}
    </div>
  )
})
