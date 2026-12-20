import { describe, expect, it } from 'vitest'
import { transcriptParagraphs } from './transcribe'

// whisper-cli prints one speech segment per line; an entry gets paragraphs.

describe('transcriptParagraphs', () => {
  it('joins the segments of a sentence into one paragraph', () => {
    expect(transcriptParagraphs(' Today I fixed the\n search field.\n Then I went home.\n')).toEqual([
      'Today I fixed the search field. Then I went home.'
    ])
  })

  it('starts a new paragraph after every four sentences', () => {
    expect(transcriptParagraphs('One. Two! Three? Four.\n Five. Six.')).toEqual([
      'One. Two! Three? Four.',
      'Five. Six.'
    ])
  })

  it('does not split inside a number or a file name', () => {
    expect(transcriptParagraphs('Version 2.5 of app.ts shipped.')).toEqual(['Version 2.5 of app.ts shipped.'])
  })

  it('drops sound labels, which are not speech', () => {
    expect(transcriptParagraphs(' [BLANK_AUDIO]\n (upbeat music)\n I went for a run.\n *sighs*\n')).toEqual([
      'I went for a run.'
    ])
  })

  it('has no paragraphs when nothing was said', () => {
    expect(transcriptParagraphs(' [BLANK_AUDIO]\n\n')).toEqual([])
  })
})
