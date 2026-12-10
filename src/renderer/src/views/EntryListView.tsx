import { useEffect, useState } from 'react'
import type { EntrySummary, Folder } from '../../../shared/types'
import { EntryCard } from '@renderer/components/EntryCard'
import { FadeIn } from '@renderer/components/FadeIn'
import { Divider } from '@renderer/components/Divider'

export function EntryListView({
  folder,
  refreshToken,
  onOpenEntry,
  onNewEntry
}: {
  folder: Folder | null
  refreshToken: number
  onOpenEntry: (id: number) => void
  onNewEntry: () => void
}): JSX.Element {
  const [entries, setEntries] = useState<EntrySummary[] | null>(null)

  useEffect(() => {
    setEntries(null)
    window.api.entries.list(folder?.id ?? null).then(setEntries)
  }, [folder?.id, refreshToken])

  return (
    <div>
      <h2 className="font-serif font-medium text-2xl text-ink-800 mb-10">{folder?.name ?? 'All'}</h2>

      {entries === null && <p className="text-sm text-ink-400">Loading…</p>}

      {entries?.length === 0 && (
        <p className="text-sm text-ink-500 mb-8">Nothing here yet.</p>
      )}

      <div className="flex flex-col gap-8 mb-8">
        {entries?.map((entry, i) => (
          <FadeIn key={entry.id}>
            <EntryCard entry={entry} onOpen={onOpenEntry} />
            {entries && i < entries.length - 1 && <Divider className="mt-8" />}
          </FadeIn>
        ))}
      </div>

      <button
        onClick={onNewEntry}
        className="inline-flex items-center h-8 px-3 rounded-lg text-sm font-medium bg-accent-600 text-paper hover:bg-accent-500 transition-colors"
      >
        + New entry
      </button>
    </div>
  )
}
