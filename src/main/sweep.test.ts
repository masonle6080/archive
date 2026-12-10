import { describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { entryInput, imageMarkdown, useArchiveFixture } from './archive-fixture'

// Sweep: the media library frees files that nothing refers to. A file is
// referenced when an entry body (trashed entries too), a revision body, or a
// thought names it. Driven only through the archive seam, with real files in
// a temporary folder.

const fx = useArchiveFixture()

/** Imports a small image and returns its file name in the media folder. */
function importImage(name = 'photo.jpg'): string {
  const source = join(fx.workDir, name)
  writeFileSync(source, `image ${name}`)
  return fx.archive.media.import(source).fileName
}

function onDisk(fileName: string): boolean {
  return existsSync(join(fx.mediaDir, fileName))
}

describe('media library sweep', () => {
  it('frees an imported file that nothing names', () => {
    const fileName = importImage()

    fx.archive.media.sweep()

    expect(onDisk(fileName)).toBe(false)
  })

  it('leaves dotfiles, subdirectories, and unknown extensions in place', () => {
    writeFileSync(join(fx.mediaDir, '.DS_Store'), 'finder')
    writeFileSync(join(fx.mediaDir, '.hidden.jpg'), 'hidden')
    writeFileSync(join(fx.mediaDir, 'notes.txt'), 'notes')
    mkdirSync(join(fx.mediaDir, 'nested.jpg'))
    writeFileSync(join(fx.mediaDir, 'nested.jpg', 'inner.jpg'), 'inner')

    fx.archive.media.sweep()

    expect(onDisk('.DS_Store')).toBe(true)
    expect(onDisk('.hidden.jpg')).toBe(true)
    expect(onDisk('notes.txt')).toBe(true)
    expect(onDisk(join('nested.jpg', 'inner.jpg'))).toBe(true)
  })
})

describe('reference rule', () => {
  it('keeps an image named in an entry body, and frees an unnamed one', () => {
    const named = importImage('named.jpg')
    const unnamed = importImage('unnamed.jpg')

    fx.archive.entries.create(entryInput({ body: `${imageMarkdown(named, 'A ridge')}\n\nText.` }))

    expect(onDisk(named)).toBe(true)
    expect(onDisk(unnamed)).toBe(false)
  })

  it('keeps a video named in an entry body', () => {
    const source = join(fx.workDir, 'clip.mp4')
    writeFileSync(source, 'not really a movie')
    const video = fx.archive.media.import(source).fileName

    fx.archive.entries.create(entryInput({ body: `<video src="archive-media://${video}"></video>` }))

    expect(onDisk(video)).toBe(true)
  })

  it('keeps an image named only in a revision body, and frees it when the entry is deleted', () => {
    const photo = importImage()
    const entry = fx.archive.entries.create(entryInput({ body: imageMarkdown(photo) }))
    fx.archive.entries.createCheckpoint(entry.id, 'With the photo')

    fx.archive.entries.update(entry.id, entryInput({ body: 'The photo is gone from the text.' }))

    expect(onDisk(photo)).toBe(true)
    fx.archive.entries.delete(entry.id)
    expect(onDisk(photo)).toBe(false)
  })

  it('keeps an image named only in a trashed entry, and frees it when the entry is deleted', () => {
    const photo = importImage()
    const entry = fx.archive.entries.create(entryInput({ body: imageMarkdown(photo) }))

    fx.archive.entries.trash(entry.id)
    fx.archive.media.sweep()

    expect(onDisk(photo)).toBe(true)
    fx.archive.entries.delete(entry.id)
    expect(onDisk(photo)).toBe(false)
  })

  it('keeps an image named only in a thought', () => {
    const photo = importImage()

    fx.archive.entries.createThought(`Use this later: ${imageMarkdown(photo)}`)
    fx.archive.media.sweep()

    expect(onDisk(photo)).toBe(true)
  })
})

describe('entry delete files', () => {
  it('frees only the deleted entry files and leaves another entry files in place', () => {
    const firstPhoto = importImage('first-photo.jpg')
    const first = fx.archive.entries.create(entryInput({ body: imageMarkdown(firstPhoto) }))
    const secondPhoto = importImage('second-photo.jpg')
    fx.archive.entries.create(entryInput({ title: 'Last light', body: imageMarkdown(secondPhoto) }))

    fx.archive.entries.delete(first.id)

    expect(onDisk(firstPhoto)).toBe(false)
    expect(onDisk(secondPhoto)).toBe(true)
  })
})

describe('when sweep runs', () => {
  it('runs at archive open and frees imports that no saved entry refers to', () => {
    const abandoned = join(fx.mediaDir, 'abandoned-draft.jpg')
    writeFileSync(abandoned, 'never saved')

    fx.reopen()

    expect(existsSync(abandoned)).toBe(false)
  })

  it('runs after create, update, revert, and delete commit', () => {
    const entry = fx.archive.entries.create(entryInput({ title: 'One' }))
    const revision = fx.archive.entries.createCheckpoint(entry.id, 'One')
    fx.archive.entries.update(entry.id, entryInput({ title: 'Two' }))

    const steps: Array<() => void> = [
      () => fx.archive.entries.create(entryInput({ title: 'Second' })),
      () => fx.archive.entries.update(entry.id, entryInput({ title: 'Three' })),
      () => fx.archive.entries.revertToRevision(entry.id, revision.id),
      () => fx.archive.entries.delete(entry.id)
    ]
    for (const step of steps) {
      const stray = importImage('stray.jpg')
      step()
      expect(onDisk(stray)).toBe(false)
    }
  })

  it('does not run when a save fails, so the draft imports stay', () => {
    const entry = fx.archive.entries.create(entryInput())
    const photo = importImage()

    expect(() =>
      fx.archive.entries.update(entry.id, entryInput({ body: imageMarkdown(photo), folderId: 9999 }))
    ).toThrow()

    expect(onDisk(photo)).toBe(true)
  })

  it('a failed sweep does not fail a committed create, update, revert, or delete', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const entry = fx.archive.entries.create(entryInput({ title: 'One' }))
    const revision = fx.archive.entries.createCheckpoint(entry.id, 'One')
    fx.archive.entries.update(entry.id, entryInput({ title: 'Two' }))
    // With the media folder gone, every sweep fails to read it.
    rmSync(fx.mediaDir, { recursive: true, force: true })

    const created = fx.archive.entries.create(entryInput({ title: 'Second' }))
    const updated = fx.archive.entries.update(entry.id, entryInput({ title: 'Three' }))
    const reverted = fx.archive.entries.revertToRevision(entry.id, revision.id)
    fx.archive.entries.delete(created.id)

    expect(updated.title).toBe('Three')
    expect(reverted.title).toBe('One')
    expect(fx.archive.entries.list(null).map((e) => e.title)).toEqual(['One'])
    expect(logged).toHaveBeenCalledTimes(4)
    logged.mockRestore()
  })
})

describe('purge files', () => {
  const DAY_MS = 24 * 60 * 60 * 1000

  it('keeps media while an entry is trashed, and frees them after the purge', () => {
    let now = new Date(2026, 11, 9, 8, 30)
    fx.reopen({ clock: () => now })
    const photo = importImage()
    const entry = fx.archive.entries.create(entryInput({ body: imageMarkdown(photo) }))
    fx.archive.entries.trash(entry.id)

    now = new Date(now.getTime() + 30 * DAY_MS)
    fx.archive.entries.purgeTrash()
    expect(onDisk(photo)).toBe(true)

    now = new Date(now.getTime() + 1000)
    fx.archive.entries.purgeTrash()
    expect(onDisk(photo)).toBe(false)
  })

  it('a restored entry gets its media back', () => {
    const photo = importImage()
    const entry = fx.archive.entries.create(entryInput({ body: imageMarkdown(photo) }))
    fx.archive.entries.trash(entry.id)
    fx.archive.media.sweep()

    fx.archive.entries.restore(entry.id)

    expect(onDisk(photo)).toBe(true)
  })

  it('a duplicate shares the media file, which stays when the original is deleted', () => {
    const photo = importImage()
    const entry = fx.archive.entries.create(entryInput({ body: imageMarkdown(photo) }))
    const copy = fx.archive.entries.duplicate(entry.id)

    fx.archive.entries.deleteEntries([entry.id])
    expect(onDisk(photo)).toBe(true)

    fx.archive.entries.deleteEntries([copy.id])
    expect(onDisk(photo)).toBe(false)
  })
})
