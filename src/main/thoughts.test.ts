import { describe, expect, it } from 'vitest'
import { existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { entryInput, imageMarkdown, useArchiveFixture } from './archive-fixture'

// Thoughts: the quick-capture inbox. Capture, edit, delete, and promote to
// an entry. Driven only through the archive seam.

const fx = useArchiveFixture()

describe('thought capture and edit', () => {
  it('creates a thought with its text trimmed', () => {
    const thought = fx.archive.entries.createThought('  An idea\nwith a second line  \n')

    expect(thought).toMatchObject({ text: 'An idea\nwith a second line' })
    expect(fx.archive.entries.listThoughts()).toEqual([thought])
    expect(fx.archive.entries.countThoughts()).toBe(1)
  })

  it('refuses an empty or blank thought', () => {
    expect(() => fx.archive.entries.createThought('')).toThrow()
    expect(() => fx.archive.entries.createThought(' \n\t ')).toThrow()

    expect(fx.archive.entries.countThoughts()).toBe(0)
  })

  it('edits a thought and keeps its date', () => {
    const thought = fx.archive.entries.createThought('first take')

    const edited = fx.archive.entries.updateThought(thought.id, '  second take \n')

    expect(edited).toEqual({ ...thought, text: 'second take' })
    expect(fx.archive.entries.listThoughts()).toEqual([edited])
  })

  it('refuses to blank a thought, and keeps its text', () => {
    const thought = fx.archive.entries.createThought('keep me')

    expect(() => fx.archive.entries.updateThought(thought.id, '   ')).toThrow()

    expect(fx.archive.entries.listThoughts()).toEqual([thought])
  })

  it('refuses to edit a missing thought', () => {
    expect(() => fx.archive.entries.updateThought(999, 'text')).toThrow()
    expect(fx.archive.entries.countThoughts()).toBe(0)
  })
})

describe('thought delete', () => {
  it('deletes a thought and leaves the others', () => {
    const gone = fx.archive.entries.createThought('gone')
    const kept = fx.archive.entries.createThought('kept')

    fx.archive.entries.deleteThoughts([gone.id])

    expect(fx.archive.entries.listThoughts()).toEqual([kept])
  })

  it('deletes several thoughts together', () => {
    const a = fx.archive.entries.createThought('a')
    const b = fx.archive.entries.createThought('b')
    const c = fx.archive.entries.createThought('c')

    fx.archive.entries.deleteThoughts([a.id, c.id])

    expect(fx.archive.entries.listThoughts().map((t) => t.id)).toEqual([b.id])
  })

  it('frees media that only the deleted thought named', () => {
    const source = join(fx.workDir, 'photo.jpg')
    writeFileSync(source, 'image')
    const photo = fx.archive.media.import(source).fileName
    const thought = fx.archive.entries.createThought(`Later: ${imageMarkdown(photo)}`)

    fx.archive.entries.deleteThoughts([thought.id])

    expect(existsSync(join(fx.mediaDir, photo))).toBe(false)
  })
})

describe('thought promote', () => {
  it('creates an entry in the chosen folder and removes the thought', () => {
    const folder = fx.archive.entries.createFolder('Essays')
    const other = fx.archive.entries.createThought('stays')
    const thought = fx.archive.entries.createThought('On walking\n\nThe light on the water.\nAnd the birds.')

    const entry = fx.archive.entries.promoteThought(thought.id, folder.id)

    expect(entry).toMatchObject({
      title: 'On walking',
      body: 'The light on the water.\nAnd the birds.',
      brainstorm: null,
      folderId: folder.id,
      deletedAt: null,
      journalDate: null
    })
    expect(fx.archive.entries.get(entry.id)).toEqual(entry)
    expect(fx.archive.entries.list(folder.id).map((e) => e.id)).toEqual([entry.id])
    expect(fx.archive.entries.listThoughts()).toEqual([other])
  })

  it('creates an entry with no folder', () => {
    const thought = fx.archive.entries.createThought('One line only')

    const entry = fx.archive.entries.promoteThought(thought.id, null)

    expect(entry).toMatchObject({ title: 'One line only', body: '', folderId: null })
    expect(fx.archive.entries.list(null).map((e) => e.id)).toEqual([entry.id])
    expect(fx.archive.entries.countThoughts()).toBe(0)
  })

  it('changes nothing when the thought is missing', () => {
    fx.archive.entries.create(entryInput())
    const thought = fx.archive.entries.createThought('kept')

    expect(() => fx.archive.entries.promoteThought(thought.id + 1, null)).toThrow()

    expect(fx.archive.entries.list(null)).toHaveLength(1)
    expect(fx.archive.entries.listThoughts()).toEqual([thought])
  })

  it('rolls back when the entry cannot be created: no entry, thought kept', () => {
    const thought = fx.archive.entries.createThought('Title\nBody')

    // No folder has this id, so the entry insert fails its foreign key.
    expect(() => fx.archive.entries.promoteThought(thought.id, 9999)).toThrow()

    expect(fx.archive.entries.list(null)).toEqual([])
    expect(fx.archive.entries.listThoughts()).toEqual([thought])
  })

  it('keeps the media the thought named: the text moves into the body', () => {
    const source = join(fx.workDir, 'photo.jpg')
    writeFileSync(source, 'image')
    const photo = fx.archive.media.import(source).fileName
    const thought = fx.archive.entries.createThought(`Photo idea\n${imageMarkdown(photo)}`)

    const entry = fx.archive.entries.promoteThought(thought.id, null)
    fx.archive.media.sweep()

    expect(entry.body).toBe(imageMarkdown(photo))
    expect(existsSync(join(fx.mediaDir, photo))).toBe(true)
  })
})
