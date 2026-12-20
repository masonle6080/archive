import { describe, expect, it } from 'vitest'
import { appendToBody } from './additions'
import type { StripItem } from './strip'

// Adding to an entry that is not open: a recorded video goes to the end of
// the media block, a transcript to the end of the text.

const clip: StripItem = { kind: 'video', src: 'archive-media://b.mp4', alt: null, title: null }
const vid = (file: string): string => `<video src="archive-media://${file}"></video>`

describe('appendToBody', () => {
  it('adds a video after the media that are there, above the text', () => {
    expect(appendToBody(`${vid('a.mp4')}\n\nMorning.`, { media: [clip] })).toBe(
      `${vid('a.mp4')}\n\n${vid('b.mp4')}\n\nMorning.`
    )
  })

  it('adds transcript paragraphs after the text', () => {
    expect(appendToBody(`${vid('a.mp4')}\n\nMorning.`, { paragraphs: ['I ran.', 'I slept.'] })).toBe(
      `${vid('a.mp4')}\n\nMorning.\n\nI ran.\n\nI slept.`
    )
  })

  it('fills an empty body', () => {
    expect(appendToBody('', { paragraphs: ['I ran.'] })).toBe('I ran.')
  })

  it('keeps spoken text as plain text, not Markdown', () => {
    expect(appendToBody('', { paragraphs: ['1. is the *first* number'] })).toBe('1\\. is the \\*first\\* number')
  })
})
