// Recently Deleted keeps an entry for 30 days. After that, the purge (at
// launch, and once a day while the app runs) deletes it for good.

export const TRASH_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
export const TRASH_KEEP_MS = TRASH_DAYS * DAY_MS

/**
 * Whole days left before the purge can delete an entry trashed at
 * `deletedAt`, rounded up: 30 just after the delete, 1 on the last day, and
 * 0 once the entry is due (the next purge deletes it).
 */
export function daysUntilPurge(deletedAt: Date, now: Date): number {
  const left = deletedAt.getTime() + TRASH_KEEP_MS - now.getTime()
  return Math.max(0, Math.ceil(left / DAY_MS))
}

/** The row label for the days left: "29 days", "1 day", or "Today". */
export function purgeLabel(days: number): string {
  if (days <= 0) return 'Today'
  return days === 1 ? '1 day' : `${days} days`
}
