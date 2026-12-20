import { describe, expect, it } from 'vitest'
import { formatDuration, joinBody, mediaFileName, mediaLabel, moveMedia, removeMedia, splitBody, type StripItem } from './strip'
import { normalizeMarkdown } from './markdown'

// The media strip's storage: a body is a block of media at the top, in strip
// order, then the text. splitBody takes every image and video out of a body
// (wherever it is); joinBody writes the block and the text back.

const img = (file: string, alt = ''): string => `![${alt}](archive-media://${file})`
const vid = (file: string): string => `<video src="archive-media://${file}"></video>`

function image(file: string, alt: string | null = null): StripItem {
  return { kind: 'image', src: `archive-media://${file}`, alt, title: null }
}
function video(file: string): StripItem {
  return { kind: 'video', src: `archive-media://${file}`, alt: null, title: null }
}

describe('splitBody', () => {
  it('takes the top block of media into the strip and leaves the text', () => {
    const body = [img('a.jpeg'), '', img('b.jpeg', 'The pier'), '', vid('c.mp4'), '', 'Went home.'].join('\n')

    const { media, text } = splitBody(body)

    expect(media).toEqual([image('a.jpeg'), image('b.jpeg', 'The pier'), video('c.mp4')])
    expect(text).toBe('Went home.')
  })

  it('returns no media and the text unchanged for a body without media', () => {
    const body = '# Trip\n\nA **bold** start.\n\n- [ ] A task'

    expect(splitBody(body)).toEqual({ media: [], text: body })
  })

  it('handles an empty body and a media-only body', () => {
    expect(splitBody('')).toEqual({ media: [], text: '' })
    expect(splitBody(vid('c.mp4'))).toEqual({ media: [video('c.mp4')], text: '' })
  })

  it('takes media from the middle of a body, in order of appearance', () => {
    const body = ['Video below.', '', vid('v.mp4'), '', 'More text.', '', img('p.jpeg'), '', '> A quote'].join('\n')

    const { media, text } = splitBody(body)

    expect(media).toEqual([video('v.mp4'), image('p.jpeg')])
    expect(text).toBe('Video below.\n\nMore text.\n\n> A quote')
  })

  it('takes an image out of a line of text and keeps the words', () => {
    const { media, text } = splitBody(`We walked past the boats at dusk. ${img('z.jpg', 'a photo')}`)

    expect(media).toEqual([image('z.jpg', 'a photo')])
    expect(text).toBe('We walked past the boats at dusk.')
  })

  it('takes media out of lists and quotes, and drops what is left empty', () => {
    const body = ['- one', `- ${img('a.jpg')}`, '- three', '', `> ${img('b.jpg')}`, '', 'End.'].join('\n')

    const { media, text } = splitBody(body)

    expect(media.map((m) => m.src)).toEqual(['archive-media://a.jpg', 'archive-media://b.jpg'])
    expect(text).toBe('- one\n- three\n\nEnd.')
  })

  it('keeps an image title and alt text with brackets', () => {
    const { media } = splitBody('![A [big] view](archive-media://x.png "Sunset")')

    expect(media).toEqual([{ kind: 'image', src: 'archive-media://x.png', alt: 'A [big] view', title: 'Sunset' }])
  })
})

describe('joinBody', () => {
  it('writes the media block at the top, one item per paragraph, then the text', () => {
    const body = joinBody([image('a.jpeg'), video('c.mp4'), image('b.jpeg', 'The pier')], 'Went home.')

    expect(body).toBe([img('a.jpeg'), '', vid('c.mp4'), '', img('b.jpeg', 'The pier'), '', 'Went home.'].join('\n'))
  })

  it('writes only the text when there is no media, and only the media when there is no text', () => {
    expect(joinBody([], 'Just text.')).toBe('Just text.')
    expect(joinBody([image('a.jpeg')], '')).toBe(img('a.jpeg'))
    expect(joinBody([], '')).toBe('')
  })

  it('is stable: split then join gives back a body whose media are already at the top', () => {
    const bodies = [
      [img('a.jpeg'), '', img('b.jpeg'), '', 'Woke up 8:15 ish, mcdonalds, target.'].join('\n'),
      [vid('c.mov')].join('\n'),
      ['![Camden! When I had covid...](archive-media://d.jpeg)', '', 'On February 3, 2006 --- I entered the world.'].join('\n'),
      [img('a.jpeg'), '', '# Saturday', '', '- [x] Drop off the grill', '- [ ] Call about the car'].join('\n')
    ]
    for (const body of bodies) {
      const { media, text } = splitBody(body)
      expect(joinBody(media, text)).toBe(normalizeMarkdown(body))
      // And again: a second split finds the same parts.
      expect(splitBody(joinBody(media, text))).toEqual({ media, text })
    }
  })

  it('moves media from the middle of a body to the top block', () => {
    const { media, text } = splitBody(['Video below.', '', vid('v.mp4'), '', 'After.'].join('\n'))

    expect(joinBody(media, text)).toBe([vid('v.mp4'), '', 'Video below.', '', 'After.'].join('\n'))
  })
})

describe('reorder and remove', () => {
  const items = [image('a.jpg'), image('b.jpg'), video('c.mp4'), image('d.jpg')]

  it('moves an item before another, and to the end', () => {
    expect(moveMedia(items, 3, 0).map(mediaFileName)).toEqual(['d.jpg', 'a.jpg', 'b.jpg', 'c.mp4'])
    expect(moveMedia(items, 0, 2).map(mediaFileName)).toEqual(['b.jpg', 'a.jpg', 'c.mp4', 'd.jpg'])
    expect(moveMedia(items, 0, 4).map(mediaFileName)).toEqual(['b.jpg', 'c.mp4', 'd.jpg', 'a.jpg'])
    // A drop on itself, or just after itself, changes nothing.
    expect(moveMedia(items, 1, 1)).toBe(items)
    expect(moveMedia(items, 1, 2)).toBe(items)
  })

  it('removes an item', () => {
    expect(removeMedia(items, 2).map(mediaFileName)).toEqual(['a.jpg', 'b.jpg', 'd.jpg'])
  })

  it('writes the expected Markdown after a reorder and a remove', () => {
    const body = [img('a.jpg'), '', img('b.jpg'), '', vid('c.mp4'), '', 'Text.'].join('\n')
    const { media, text } = splitBody(body)

    const reordered = joinBody(moveMedia(media, 1, 0), text)
    expect(reordered).toBe([img('b.jpg'), '', img('a.jpg'), '', vid('c.mp4'), '', 'Text.'].join('\n'))

    const removed = joinBody(removeMedia(media, 0), text)
    expect(removed).toBe([img('b.jpg'), '', vid('c.mp4'), '', 'Text.'].join('\n'))
  })
})

describe('mediaFileName', () => {
  it('reads the file name of an archive-media item, and null for any other source', () => {
    expect(mediaFileName(image('a%20b.jpg'))).toBe('a b.jpg')
    expect(mediaFileName({ kind: 'image', src: 'https://example.com/x.png', alt: null, title: null })).toBeNull()
  })
})

describe('labels', () => {
  it('formats a video length as m:ss, or h:mm:ss', () => {
    expect(formatDuration(0.4)).toBe('0:00')
    expect(formatDuration(12.6)).toBe('0:13')
    expect(formatDuration(62)).toBe('1:02')
    expect(formatDuration(3723)).toBe('1:02:03')
  })

  it('names an item by kind and place, with a video length when known', () => {
    expect(mediaLabel(image('a.jpg'), 2, 21)).toBe('Photo 3 of 21')
    expect(mediaLabel(video('c.mp4'), 0, 1, 12)).toBe('Video 1 of 1, 0:12')
    expect(mediaLabel(video('c.mp4'), 0, 1)).toBe('Video 1 of 1')
  })
})
