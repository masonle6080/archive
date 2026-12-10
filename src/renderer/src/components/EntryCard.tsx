import type { EntrySummary } from '../../../shared/types'
import { formatDate } from '@renderer/lib/date'

export function EntryCard({
  entry,
  onOpen
}: {
  entry: EntrySummary
  onOpen: (id: number) => void
}): JSX.Element {
  return (
    <button onClick={() => onOpen(entry.id)} className="block w-full text-left group">
      <article className="min-w-0">
        <p className="text-xs text-ink-400 tracking-wide mb-1">{formatDate(entry.createdAt)}</p>
        <h3 className="font-serif font-medium text-xl text-ink-800 group-hover:text-accent-600 transition-colors mb-1">
          {entry.title}
        </h3>
      </article>
    </button>
  )
}
