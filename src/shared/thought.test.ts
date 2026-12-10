import { describe, expect, it } from 'vitest'
import { splitThought } from './thought'

// How a promoted thought becomes an entry's title and body.

describe('splitThought', () => {
  it('takes the first line as the title and the rest as the body', () => {
    expect(splitThought('A walk at dusk\nThe light on the water.\nAnd the birds.')).toEqual({
      title: 'A walk at dusk',
      body: 'The light on the water.\nAnd the birds.'
    })
  })

  it('trims the title', () => {
    expect(splitThought('   Spaced title   \nBody')).toEqual({ title: 'Spaced title', body: 'Body' })
  })

  it('drops the blank lines between the title and the body', () => {
    expect(splitThought('Title\n\n  \nFirst paragraph.\n\nSecond.')).toEqual({
      title: 'Title',
      body: 'First paragraph.\n\nSecond.'
    })
  })

  it('gives a single-line thought an empty body', () => {
    expect(splitThought('Just one line')).toEqual({ title: 'Just one line', body: '' })
  })

  it('skips leading blank lines and trailing whitespace', () => {
    expect(splitThought('\n\n  Title\nBody  \n\n')).toEqual({ title: 'Title', body: 'Body' })
  })

  it('reads Windows line endings', () => {
    expect(splitThought('Title\r\n\r\nBody\r\nMore')).toEqual({ title: 'Title', body: 'Body\nMore' })
  })
})
