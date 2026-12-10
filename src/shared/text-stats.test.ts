import { describe, expect, it } from 'vitest'
import { textStats } from './text-stats'

describe('textStats', () => {
  it('counts words and characters of plain text', () => {
    expect(textStats('The sun came up.')).toEqual({ words: 4, characters: 16 })
  })

  it('is zero for an empty body', () => {
    expect(textStats('')).toEqual({ words: 0, characters: 0 })
    expect(textStats('\n\n')).toEqual({ words: 0, characters: 0 })
  })

  it('does not count line breaks as characters', () => {
    expect(textStats('One two.\n\nThree.')).toEqual({ words: 3, characters: 14 })
  })

  it('ignores Markdown syntax', () => {
    const body = [
      '# A heading',
      '',
      '**Bold** and *italic* and ~~gone~~ and `code`.',
      '',
      '> A quote',
      '',
      '- one',
      '1. two',
      '- [ ] task',
      '- [x] done',
      '',
      '---'
    ].join('\n')
    expect(textStats(body).words).toBe(15)
    expect(textStats('**Bold** and *italic*').characters).toBe('Bold and italic'.length)
  })

  it('counts link text, not the URL', () => {
    expect(textStats('See [the site](https://example.com/a/long/path) now.')).toEqual({
      words: 4,
      characters: 'See the site now.'.length
    })
  })

  it('ignores images and video', () => {
    const body = [
      '![A caption with words](archive-media://abc.jpg)',
      '',
      '<video controls src="archive-media://clip.mp4"></video>',
      '',
      'Only this.'
    ].join('\n')
    expect(textStats(body)).toEqual({ words: 2, characters: 10 })
  })

  it('reads escaped characters as the characters they show', () => {
    expect(textStats('2 \\* 3 is not \\_emphasis\\_')).toEqual({
      words: 5,
      characters: '2 * 3 is not _emphasis_'.length
    })
  })

  it('keeps underscores inside words', () => {
    expect(textStats('snake_case name')).toEqual({ words: 2, characters: 15 })
  })

  it('counts code block text but not the fences', () => {
    expect(textStats('```js\n# not a heading\nconst a = 1\n```')).toEqual({
      words: 6,
      characters: '# not a heading'.length + 'const a = 1'.length
    })
  })

  it('does not count punctuation alone as a word', () => {
    expect(textStats('Wait — what?').words).toBe(2)
  })

  it('counts characters as the user sees them', () => {
    expect(textStats('café 👋').characters).toBe(6)
  })
})
