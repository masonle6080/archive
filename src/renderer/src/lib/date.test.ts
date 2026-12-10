import { describe, expect, it } from 'vitest'
import { dateGroupLabel, formatHistoryDate, formatListDate, groupByDate, parseDbDate } from './date'

// A fixed local "now": Thursday, December 10, 2026, 15:00.
const now = new Date(2026, 11, 10, 15, 0, 0)

function local(y: number, m: number, d: number, h = 12): Date {
  return new Date(y, m - 1, d, h)
}

describe('parseDbDate', () => {
  it('reads a SQLite UTC timestamp', () => {
    expect(parseDbDate('2026-12-10 08:20:36').toISOString()).toBe('2026-12-10T08:20:36.000Z')
  })

  it('reads an ISO timestamp', () => {
    expect(parseDbDate('2026-12-10T08:20:36.000Z').toISOString()).toBe('2026-12-10T08:20:36.000Z')
  })
})

describe('dateGroupLabel', () => {
  it('labels today and yesterday by calendar day', () => {
    expect(dateGroupLabel(local(2026, 12, 10, 0), now)).toBe('Today')
    expect(dateGroupLabel(local(2026, 12, 9, 23), now)).toBe('Yesterday')
    expect(dateGroupLabel(local(2026, 12, 9, 0), now)).toBe('Yesterday')
  })

  it('labels the previous 7 and 30 days', () => {
    expect(dateGroupLabel(local(2026, 12, 8), now)).toBe('Previous 7 Days')
    expect(dateGroupLabel(local(2026, 12, 3), now)).toBe('Previous 7 Days')
    expect(dateGroupLabel(local(2026, 12, 2), now)).toBe('Previous 30 Days')
    expect(dateGroupLabel(local(2026, 11, 10), now)).toBe('Previous 30 Days')
  })

  it('labels older dates by month, with the year when it is not this year', () => {
    expect(dateGroupLabel(local(2026, 11, 9), now)).toBe('November')
    expect(dateGroupLabel(local(2026, 1, 5), now)).toBe('January')
    expect(dateGroupLabel(local(2025, 12, 25), now)).toBe('December 2025')
  })

  it('puts a future date in Today', () => {
    expect(dateGroupLabel(local(2026, 12, 11), now)).toBe('Today')
  })
})

describe('groupByDate', () => {
  it('groups sorted items in order, one group per label', () => {
    const items = [
      { id: 1, at: local(2026, 12, 10) },
      { id: 2, at: local(2026, 12, 10, 8) },
      { id: 3, at: local(2026, 12, 9) },
      { id: 4, at: local(2026, 12, 5) },
      { id: 5, at: local(2026, 10, 1) },
      { id: 6, at: local(2026, 9, 30) }
    ]

    const groups = groupByDate(items, (i) => i.at, now)

    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ['Today', [1, 2]],
      ['Yesterday', [3]],
      ['Previous 7 Days', [4]],
      ['October', [5]],
      ['September', [6]]
    ])
  })

  it('returns no groups for no items', () => {
    expect(groupByDate([], () => now, now)).toEqual([])
  })
})

describe('formatListDate', () => {
  it('shows the time for today', () => {
    expect(formatListDate(local(2026, 12, 10, 9), now)).toMatch(/^9:00\sAM$/)
  })

  it('shows Yesterday, then the weekday within a week', () => {
    expect(formatListDate(local(2026, 12, 9), now)).toBe('Yesterday')
    expect(formatListDate(local(2026, 12, 5), now)).toBe('Saturday')
  })

  it('shows a short numeric date for older dates', () => {
    expect(formatListDate(local(2026, 11, 2), now)).toBe('11/2/26')
  })
})

describe('formatHistoryDate', () => {
  it('names today and yesterday, with the time', () => {
    expect(formatHistoryDate(new Date(2026, 11, 10, 9, 5), now)).toBe('Today, 9:05 AM')
    expect(formatHistoryDate(new Date(2026, 11, 9, 21, 30), now)).toBe('Yesterday, 9:30 PM')
  })

  it('names the weekday within the last week', () => {
    expect(formatHistoryDate(new Date(2026, 11, 7, 14, 0), now)).toBe('Monday, 2:00 PM')
  })

  it('gives the full date after that', () => {
    expect(formatHistoryDate(new Date(2026, 10, 2, 8, 15), now)).toBe('November 2, 2026, 8:15 AM')
  })
})
