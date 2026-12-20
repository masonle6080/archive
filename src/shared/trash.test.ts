import { describe, expect, it } from 'vitest'
import { daysUntilPurge, purgeLabel } from './trash'

const DAY_MS = 24 * 60 * 60 * 1000
const deletedAt = new Date(2026, 11, 9, 8, 30)
const after = (ms: number): Date => new Date(deletedAt.getTime() + ms)

describe('daysUntilPurge', () => {
  it('is 30 just after the delete', () => {
    expect(daysUntilPurge(deletedAt, deletedAt)).toBe(30)
    expect(daysUntilPurge(deletedAt, after(60 * 1000))).toBe(30)
  })

  it('is 29 one day after the delete', () => {
    expect(daysUntilPurge(deletedAt, after(DAY_MS))).toBe(29)
  })

  it('is 1 on the last day, and 0 once the entry is due', () => {
    expect(daysUntilPurge(deletedAt, after(30 * DAY_MS - 1000))).toBe(1)
    expect(daysUntilPurge(deletedAt, after(30 * DAY_MS))).toBe(0)
    expect(daysUntilPurge(deletedAt, after(31 * DAY_MS))).toBe(0)
  })
})

describe('purgeLabel', () => {
  it('says days, one day, or Today', () => {
    expect(purgeLabel(29)).toBe('29 days')
    expect(purgeLabel(1)).toBe('1 day')
    expect(purgeLabel(0)).toBe('Today')
  })
})
