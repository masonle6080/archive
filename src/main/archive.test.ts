import { describe, expect, it } from 'vitest'
import { entryInput, useArchiveFixture } from './archive-fixture'

const fx = useArchiveFixture()

describe('openArchive', () => {
  it('creates an entry in a folder and reads it back by id', () => {
    const travel = fx.archive.entries.createFolder('Travel')
    const created = fx.archive.entries.create(
      entryInput({ brainstorm: 'ideas', folderId: travel.id })
    )

    const entry = fx.archive.entries.get(created.id)

    expect(entry).toMatchObject({
      id: created.id,
      title: 'First light',
      body: 'The sun came up over the ridge.',
      brainstorm: 'ideas',
      folderId: travel.id,
      deletedAt: null
    })
  })
})
