// Dates in the database are SQLite `datetime('now')` strings: UTC, no zone.

const LOCALE = 'en-US'

/** Reads a SQLite UTC timestamp (or an ISO string) as a Date. */
export function parseDbDate(value: string): Date {
  return new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Whole calendar days from `date` to `now`, in local time. Never negative. */
function daysAgo(date: Date, now: Date): number {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000))
}

/** The entry list group for a date: Today, Yesterday, Previous 7/30 Days, or a month. */
export function dateGroupLabel(date: Date, now: Date = new Date()): string {
  const days = daysAgo(date, now)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days <= 7) return 'Previous 7 Days'
  if (days <= 30) return 'Previous 30 Days'
  return date.getFullYear() === now.getFullYear()
    ? date.toLocaleDateString(LOCALE, { month: 'long' })
    : date.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })
}

export interface DateGroup<T> {
  label: string
  items: T[]
}

/** Groups items that are already sorted by date. Group order follows the items. */
export function groupByDate<T>(
  items: T[],
  dateOf: (item: T) => Date,
  now: Date = new Date()
): DateGroup<T>[] {
  const groups: DateGroup<T>[] = []
  for (const item of items) {
    const label = dateGroupLabel(dateOf(item), now)
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

/** The short date of an entry list row: a time today, then Yesterday, a weekday, a date. */
export function formatListDate(date: Date, now: Date = new Date()): string {
  const days = daysAgo(date, now)
  if (days === 0) return date.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  if (days < 7) return date.toLocaleDateString(LOCALE, { weekday: 'long' })
  return date.toLocaleDateString(LOCALE, { month: 'numeric', day: 'numeric', year: '2-digit' })
}

/** A long date and time, for the editor pane. */
export function formatLongDate(date: Date): string {
  return date.toLocaleString(LOCALE, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

/** A snapshot's date in the History list: Today, Yesterday, a weekday, or a date, with the time. */
export function formatHistoryDate(date: Date, now: Date = new Date()): string {
  const days = daysAgo(date, now)
  const time = date.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' })
  const day =
    days === 0
      ? 'Today'
      : days === 1
        ? 'Yesterday'
        : days < 7
          ? date.toLocaleDateString(LOCALE, { weekday: 'long' })
          : date.toLocaleDateString(LOCALE, { month: 'long', day: 'numeric', year: 'numeric' })
  return `${day}, ${time}`
}
