import { describe, expect, it } from 'vitest'
import { previewLine } from './preview'

describe('previewLine', () => {
  it('returns the first line of plain text', () => {
    expect(previewLine('Hello there.\nSecond line.')).toBe('Hello there.')
  })

  it('is empty for an empty or media-only body', () => {
    expect(previewLine('')).toBe('')
    expect(previewLine('![a](archive-media://x.jpg)\n\n<video src="archive-media://y.mp4"></video>')).toBe('')
  })

  it('skips images, video, and HTML tags', () => {
    expect(previewLine('![alt text](archive-media://x.jpg) Caption after')).toBe('Caption after')
    expect(previewLine('<video controls src="archive-media://y.mp4"></video>\nText')).toBe('Text')
    expect(previewLine('<p>Inside <em>tags</em></p>')).toBe('Inside tags')
  })

  it('strips headings, emphasis, strike, and inline code', () => {
    expect(previewLine('# Title with **bold**, _it_, ~~gone~~ and `code`')).toBe(
      'Title with bold, it, gone and code'
    )
  })

  it('keeps link text and drops the URL', () => {
    expect(previewLine('See [the docs](https://example.com) now')).toBe('See the docs now')
  })

  it('strips quotes, list markers, and checkboxes', () => {
    expect(previewLine('> quoted')).toBe('quoted')
    expect(previewLine('- [ ] buy milk')).toBe('buy milk')
    expect(previewLine('- [x] done')).toBe('done')
    expect(previewLine('* item')).toBe('item')
    expect(previewLine('12. numbered')).toBe('numbered')
  })

  it('skips code fences, dividers, and blank lines', () => {
    expect(previewLine('```js\n\n---\n\n***\nreal text')).toBe('real text')
  })

  it('collapses whitespace and caps the length', () => {
    expect(previewLine('a   b\tc')).toBe('a b c')
    expect(previewLine('x'.repeat(500))).toHaveLength(200)
  })
})
