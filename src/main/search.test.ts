import { describe, expect, it } from 'vitest'
import { entryInput, imageMarkdown, useArchiveFixture } from './archive-fixture'

// Search (Cmd+F): the entry store filters a list by its visible title and
// body text, driven through the archive seam.

const fx = useArchiveFixture()

function titles(query: string, scope: Parameters<typeof fx.archive.entries.search>[1] = { kind: 'all' }): string[] {
  return fx.archive.entries.search(query, scope).map((e) => e.title)
}

describe('entry search', () => {
  it('matches a word in the body text', () => {
    fx.archive.entries.create(entryInput({ title: 'Ridge', body: 'We walked to the lighthouse at dawn.' }))
    fx.archive.entries.create(entryInput({ title: 'Valley', body: 'Rain all day.' }))

    expect(titles('lighthouse')).toEqual(['Ridge'])
  })

  it('matches a word in the title', () => {
    fx.archive.entries.create(entryInput({ title: 'Notes on Kyoto', body: 'Temples.' }))
    fx.archive.entries.create(entryInput({ title: 'Osaka', body: 'Food.' }))

    expect(titles('kyoto')).toEqual(['Notes on Kyoto'])
  })

  it('ignores case, also outside ASCII', () => {
    fx.archive.entries.create(entryInput({ title: 'A', body: 'The LIGHTHOUSE keeper.' }))
    fx.archive.entries.create(entryInput({ title: 'B', body: 'Ein Café in Zürich.' }))

    expect(titles('LightHouse')).toEqual(['A'])
    expect(titles('ZÜRICH')).toEqual(['B'])
    expect(titles('CAFÉ')).toEqual(['B'])
  })

  it('excludes trashed entries', () => {
    const kept = fx.archive.entries.create(entryInput({ title: 'Kept', body: 'lighthouse' }))
    const gone = fx.archive.entries.create(entryInput({ title: 'Gone', body: 'lighthouse' }))
    fx.archive.entries.trash(gone.id)

    expect(fx.archive.entries.search('lighthouse', { kind: 'all' }).map((e) => e.id)).toEqual([kept.id])
  })

  it('searches only the given folder', () => {
    const travel = fx.archive.entries.createFolder('Travel')
    fx.archive.entries.create(entryInput({ title: 'In Travel', body: 'lighthouse', folderId: travel.id }))
    fx.archive.entries.create(entryInput({ title: 'Loose', body: 'lighthouse' }))

    expect(titles('lighthouse', { kind: 'folder', id: travel.id })).toEqual(['In Travel'])
    expect(titles('lighthouse', { kind: 'all' }).sort()).toEqual(['In Travel', 'Loose'])
  })

  it('searches only the journal for Today', () => {
    const today = fx.archive.entries.openToday()
    fx.archive.entries.updateContent(today.id, { title: today.title, body: 'lighthouse' })
    fx.archive.entries.create(entryInput({ title: 'Loose', body: 'lighthouse' }))

    expect(titles('lighthouse', { kind: 'journal' })).toEqual([today.title])
  })

  it('treats % and _ as plain characters', () => {
    fx.archive.entries.create(entryInput({ title: 'Percent', body: 'We are 100% sure.' }))
    fx.archive.entries.create(entryInput({ title: 'Plain', body: 'We are 1000 sure.' }))
    fx.archive.entries.create(entryInput({ title: 'Snake', body: 'Call file_name here.' }))
    fx.archive.entries.create(entryInput({ title: 'Camel', body: 'Call fileXname here.' }))

    expect(titles('100%')).toEqual(['Percent'])
    expect(titles('%')).toEqual(['Percent'])
    expect(titles('file_name')).toEqual(['Snake'])
    expect(titles('_')).toEqual(['Snake'])
    expect(titles('\\')).toEqual([])
  })

  it('matches visible text, not media file names or link URLs', () => {
    const file = '3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.jpg'
    fx.archive.entries.create(
      entryInput({
        title: 'Photos',
        body: `${imageMarkdown(file, 'the harbor')}\n\n<video src="archive-media://clip.mp4" controls></video>\n\nSee [my site](https://example.com/secret-path).`
      })
    )

    expect(titles('archive-media')).toEqual([])
    expect(titles('3f2a9c1e')).toEqual([])
    expect(titles('clip.mp4')).toEqual([])
    expect(titles('secret-path')).toEqual([])
    // The alt text and the link text are visible, so they match.
    expect(titles('harbor')).toEqual(['Photos'])
    expect(titles('my site')).toEqual(['Photos'])
  })

  it('ignores Markdown emphasis marks', () => {
    fx.archive.entries.create(entryInput({ title: 'Marked', body: 'A **very** bold ~~plan~~ move.' }))

    expect(titles('very bold plan')).toEqual(['Marked'])
  })

  it('returns the whole list for a blank query, in the list order', () => {
    fx.archive.entries.create(entryInput({ title: 'Beta' }))
    fx.archive.entries.create(entryInput({ title: 'Alpha' }))

    expect(fx.archive.entries.search('  ', { kind: 'all' }, 'title').map((e) => e.title)).toEqual(['Alpha', 'Beta'])
    expect(fx.archive.entries.search('', { kind: 'all' }, 'title')).toEqual(fx.archive.entries.list(null, 'title'))
  })

  it('sorts matches like the list', () => {
    fx.archive.entries.create(entryInput({ title: 'Beta', body: 'lighthouse' }))
    fx.archive.entries.create(entryInput({ title: 'Alpha', body: 'lighthouse' }))

    expect(titles('lighthouse')).toHaveLength(2)
    expect(fx.archive.entries.search('lighthouse', { kind: 'all' }, 'title').map((e) => e.title)).toEqual([
      'Alpha',
      'Beta'
    ])
  })
})
