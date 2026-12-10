import { beforeEach, describe, expect, it } from 'vitest'
import { entryInput, useArchiveFixture } from './archive-fixture'

// Autosave sessions, checkpoints, pruning, and restore, driven through the
// archive seam with an injected clock.

const fx = useArchiveFixture()

const MINUTE = 60_000

let now = new Date(2026, 6, 31, 12, 0)

/** Moves the injected clock forward. */
function advance(ms: number): void {
  now = new Date(now.getTime() + ms)
}

/** Sets the injected clock to a local date and time. */
function setClock(date: Date): void {
  now = date
}

beforeEach(() => {
  now = new Date(2026, 6, 31, 12, 0)
  fx.reopen({ clock: () => now })
})

function entries() {
  return fx.archive.entries
}

function createEntry(title = 'First light', body = 'The sun came up.') {
  return entries().create(entryInput({ title, body }))
}

describe('saving content', () => {
  it('writes the entry and creates no revision', () => {
    const entry = createEntry()

    const saved = entries().updateContent(entry.id, { title: 'Last light', body: 'Dusk.' })

    expect(saved).toMatchObject({ title: 'Last light', body: 'Dusk.' })
    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('rapid saves in one session create no revision until the session ends', () => {
    const entry = createEntry()

    for (let i = 1; i <= 30; i++) {
      advance(700)
      entries().updateContent(entry.id, { title: 'First light', body: `The sun came up.${' more'.repeat(i)}` })
    }

    expect(entries().listRevisions(entry.id)).toEqual([])
    entries().endSession(entry.id)
    expect(entries().listRevisions(entry.id)).toHaveLength(1)
  })
})

describe('editing sessions', () => {
  it('leaving the entry makes one auto snapshot of the content as it was when the session started', () => {
    const entry = createEntry()
    const started = new Date(now)
    entries().updateContent(entry.id, { title: 'First light', body: 'Draft one.' })
    advance(MINUTE)
    entries().updateContent(entry.id, { title: 'First light', body: 'Draft two.' })

    entries().endSession(entry.id)

    const revisions = entries().listRevisions(entry.id)
    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({ kind: 'auto', name: null, title: 'First light' })
    const detail = entries().getRevision(entry.id, revisions[0].id)
    expect(detail?.body).toBe('The sun came up.')
    // Dated when the session started: the entry looked like this then.
    expect(new Date(detail!.createdAt.replace(' ', 'T') + 'Z').getTime()).toBe(
      Math.floor(started.getTime() / 1000) * 1000
    )
  })

  it('makes no snapshot when the content at the end equals the content at the start', () => {
    const entry = createEntry()
    entries().updateContent(entry.id, { title: 'First light', body: 'Changed.' })
    entries().updateContent(entry.id, { title: entry.title, body: entry.body })

    entries().endSession(entry.id)

    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('makes no snapshot when nothing was saved', () => {
    const entry = createEntry()

    entries().endSession(entry.id)

    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('makes no snapshot of an empty entry', () => {
    const entry = createEntry('', '')
    entries().updateContent(entry.id, { title: 'New', body: 'Words.' })

    entries().endSession(entry.id)

    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('ends a session after 10 minutes with no typing: the next save starts a new one', () => {
    const entry = createEntry()
    entries().updateContent(entry.id, { title: 'First light', body: 'Session one.' })
    advance(10 * MINUTE - 1000)
    entries().updateContent(entry.id, { title: 'First light', body: 'Still session one.' })
    expect(entries().listRevisions(entry.id)).toEqual([])

    advance(10 * MINUTE)
    entries().updateContent(entry.id, { title: 'First light', body: 'Session two.' })

    // The first session ended at the idle limit and was snapshotted.
    const afterFirst = entries().listRevisions(entry.id)
    expect(afterFirst).toHaveLength(1)
    expect(entries().getRevision(entry.id, afterFirst[0].id)?.body).toBe('The sun came up.')

    entries().endSession(entry.id)
    const bodies = entries()
      .listRevisions(entry.id)
      .map((r) => entries().getRevision(entry.id, r.id)?.body)
    expect(bodies).toEqual(['Still session one.', 'The sun came up.'])
  })

  it('endIdleSessions ends only the sessions idle for 10 minutes', () => {
    const idle = createEntry('Idle')
    const busy = createEntry('Busy')
    entries().updateContent(idle.id, { title: 'Idle', body: 'Changed.' })
    advance(5 * MINUTE)
    entries().updateContent(busy.id, { title: 'Busy', body: 'Changed.' })
    advance(5 * MINUTE)

    entries().endIdleSessions()

    expect(entries().listRevisions(idle.id)).toHaveLength(1)
    expect(entries().listRevisions(busy.id)).toEqual([])
  })

  it('endAllSessions ends every open session (at quit, and at launch after a crash)', () => {
    const entry = createEntry()
    entries().updateContent(entry.id, { title: 'First light', body: 'Changed.' })

    entries().endAllSessions()

    expect(entries().listRevisions(entry.id)).toHaveLength(1)
  })

  it('a brainstorm change alone creates no snapshot', () => {
    const entry = createEntry()
    entries().updateBrainstorm(entry.id, 'ideas')
    entries().endSession(entry.id)

    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('deleting the entry removes its open session', () => {
    const entry = createEntry()
    entries().updateContent(entry.id, { title: 'First light', body: 'Changed.' })

    entries().delete(entry.id)

    expect(() => entries().endAllSessions()).not.toThrow()
  })
})

describe('checkpoints', () => {
  it('stores the current content as a named checkpoint', () => {
    const entry = createEntry()
    entries().updateContent(entry.id, { title: 'First light', body: 'Final draft.' })

    const checkpoint = entries().createCheckpoint(entry.id, '  Sent to editor  ')

    expect(checkpoint).toMatchObject({ kind: 'checkpoint', name: 'Sent to editor', title: 'First light' })
    expect(entries().getRevision(entry.id, checkpoint.id)).toMatchObject({
      kind: 'checkpoint',
      name: 'Sent to editor',
      body: 'Final draft.'
    })
    expect(entries().listRevisions(entry.id)).toEqual([checkpoint])
  })

  it('refuses an empty name', () => {
    const entry = createEntry()

    expect(() => entries().createCheckpoint(entry.id, '   ')).toThrow()
    expect(entries().listRevisions(entry.id)).toEqual([])
  })

  it('throws for a missing entry', () => {
    expect(() => entries().createCheckpoint(9999, 'Name')).toThrow('Entry not found')
  })
})

describe('pruning', () => {
  // Makes an auto snapshot dated `at`: a session that starts then.
  function autoSnapshotAt(entryId: number, at: Date, body: string): void {
    setClock(at)
    const current = entries().get(entryId)!
    entries().updateContent(entryId, { title: current.title, body })
    entries().endSession(entryId)
  }

  function checkpointAt(entryId: number, at: Date, name: string): void {
    setClock(at)
    entries().createCheckpoint(entryId, name)
  }

  function bodies(entryId: number): string[] {
    return entries()
      .listRevisions(entryId)
      .map((r) => entries().getRevision(entryId, r.id)!.body)
  }

  // Each snapshot holds the body before its session: autoSnapshotAt(t, 'b')
  // snapshots the previous body. These helpers name a snapshot by that body.
  it('keeps the last auto snapshot per day for snapshots older than 30 days, at the exact boundary', () => {
    const entry = createEntry('E', 'b0')
    const pruneTime = new Date(2026, 6, 31, 12, 0)
    // July 1: 09:00 and 11:00 are older than 30 days; 12:00 is exactly 30 days.
    autoSnapshotAt(entry.id, new Date(2026, 6, 1, 9, 0), 'b1') // snapshot "b0" at 09:00
    autoSnapshotAt(entry.id, new Date(2026, 6, 1, 11, 0), 'b2') // "b1" at 11:00
    autoSnapshotAt(entry.id, new Date(2026, 6, 1, 12, 0), 'b3') // "b2" at 12:00
    autoSnapshotAt(entry.id, new Date(2026, 6, 1, 13, 0), 'b4') // "b3" at 13:00
    // June 30: two snapshots, both old.
    // (Made after July 1 in insertion order, to check that dates decide.)
    autoSnapshotAt(entry.id, new Date(2026, 5, 30, 8, 0), 'b5') // "b4" at June 30 08:00
    autoSnapshotAt(entry.id, new Date(2026, 5, 30, 20, 0), 'b6') // "b5" at June 30 20:00

    setClock(pruneTime)
    entries().pruneSnapshots()

    // July 1: 09:00 goes; 11:00 is the last old one of its day; 12:00 is
    // not older than 30 days. June 30: only 20:00 stays.
    expect(bodies(entry.id)).toEqual(['b3', 'b2', 'b1', 'b5'])

    // One second later, 12:00 is older than 30 days and is the day's last
    // old snapshot, so 11:00 goes.
    setClock(new Date(pruneTime.getTime() + 1000))
    entries().pruneSnapshots()
    expect(bodies(entry.id)).toEqual(['b3', 'b2', 'b5'])
  })

  it('never prunes checkpoints', () => {
    const entry = createEntry('E', 'b0')
    autoSnapshotAt(entry.id, new Date(2026, 3, 1, 8, 0), 'b1')
    checkpointAt(entry.id, new Date(2026, 3, 1, 9, 0), 'April A')
    checkpointAt(entry.id, new Date(2026, 3, 1, 10, 0), 'April B')
    autoSnapshotAt(entry.id, new Date(2026, 3, 1, 11, 0), 'b2')

    setClock(new Date(2026, 6, 31, 12, 0))
    entries().pruneSnapshots()

    const revisions = entries().listRevisions(entry.id)
    // The 08:00 auto snapshot goes; the checkpoints before the day's last stay.
    expect(revisions.map((r) => r.kind)).toEqual(['auto', 'checkpoint', 'checkpoint'])
    expect(revisions.filter((r) => r.kind === 'checkpoint').map((r) => r.name)).toEqual([
      'April B',
      'April A'
    ])
  })

  it('keeps recent auto snapshots and thins each entry on its own', () => {
    const a = createEntry('A', 'a0')
    const b = createEntry('B', 'b0')
    autoSnapshotAt(a.id, new Date(2026, 4, 5, 9, 0), 'a1')
    autoSnapshotAt(b.id, new Date(2026, 4, 5, 10, 0), 'b1')
    autoSnapshotAt(a.id, new Date(2026, 6, 20, 9, 0), 'a2')
    autoSnapshotAt(a.id, new Date(2026, 6, 20, 10, 0), 'a3')

    setClock(new Date(2026, 6, 31, 12, 0))
    entries().pruneSnapshots()

    expect(bodies(a.id)).toEqual(['a2', 'a1', 'a0'])
    expect(bodies(b.id)).toEqual(['b0'])
  })
})

describe('restore', () => {
  it('snapshots the current content first, then writes the snapshot title and body', () => {
    const entry = createEntry('First light', 'Version one.')
    entries().updateContent(entry.id, { title: 'Second light', body: 'Version two.' })
    entries().endSession(entry.id)
    const [old] = entries().listRevisions(entry.id)
    entries().updateBrainstorm(entry.id, 'current ideas')
    advance(MINUTE)

    const restored = entries().revertToRevision(entry.id, old.id)

    expect(restored).toMatchObject({
      title: 'First light',
      body: 'Version one.',
      brainstorm: 'current ideas'
    })
    const revisions = entries().listRevisions(entry.id)
    expect(revisions).toHaveLength(2)
    // The undo snapshot is the newest and holds the content before the restore.
    expect(entries().getRevision(entry.id, revisions[0].id)).toMatchObject({
      kind: 'auto',
      title: 'Second light',
      body: 'Version two.'
    })

    // Restoring the undo snapshot brings the pre-restore content back.
    const undone = entries().revertToRevision(entry.id, revisions[0].id)
    expect(undone).toMatchObject({ title: 'Second light', body: 'Version two.' })
  })

  it('ends an open session first, so its snapshot is kept too', () => {
    const entry = createEntry('First light', 'Version one.')
    entries().createCheckpoint(entry.id, 'Start')
    const [checkpoint] = entries().listRevisions(entry.id)
    entries().updateContent(entry.id, { title: 'First light', body: 'Typing now.' })

    entries().revertToRevision(entry.id, checkpoint.id)

    const bodies = entries()
      .listRevisions(entry.id)
      .map((r) => entries().getRevision(entry.id, r.id)!.body)
    // Undo snapshot, session snapshot, checkpoint.
    expect(bodies.sort()).toEqual(['Typing now.', 'Version one.', 'Version one.'].sort())
    expect(bodies).toHaveLength(3)
    expect(entries().get(entry.id)?.body).toBe('Version one.')
  })

  it('makes no undo snapshot when the content already equals the snapshot', () => {
    const entry = createEntry()
    const checkpoint = entries().createCheckpoint(entry.id, 'Same')

    entries().revertToRevision(entry.id, checkpoint.id)

    expect(entries().listRevisions(entry.id)).toHaveLength(1)
  })

  it('a missing revision changes nothing', () => {
    const entry = createEntry()

    expect(() => entries().revertToRevision(entry.id, 999)).toThrow()
    expect(entries().get(entry.id)).toEqual(entry)
  })
})
