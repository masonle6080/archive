import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { moveDataFolder } from './data-folder'

let root = ''
let oldDir = ''
let newDir = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'archive-data-folder-'))
  oldDir = join(root, 'old')
  newDir = join(root, 'Archive')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function fill(dir: string, file: string, text: string): void {
  mkdirSync(join(dir, 'media'), { recursive: true })
  writeFileSync(join(dir, file), text)
  writeFileSync(join(dir, 'media', 'a.jpg'), 'jpg-bytes')
}

describe('moveDataFolder', () => {
  it('moves the old folder when only the old folder exists', () => {
    fill(oldDir, 'blog.db', 'old-db')

    expect(moveDataFolder(oldDir, newDir)).toBe('moved')

    expect(existsSync(oldDir)).toBe(false)
    expect(readFileSync(join(newDir, 'blog.db'), 'utf-8')).toBe('old-db')
    expect(readFileSync(join(newDir, 'media', 'a.jpg'), 'utf-8')).toBe('jpg-bytes')
  })

  it('moves the old folder into an empty new folder, as Electron creates one at startup', () => {
    fill(oldDir, 'blog.db', 'old-db')
    mkdirSync(newDir)

    expect(moveDataFolder(oldDir, newDir)).toBe('moved')

    expect(existsSync(oldDir)).toBe(false)
    expect(readFileSync(join(newDir, 'blog.db'), 'utf-8')).toBe('old-db')
  })

  it('leaves the new folder untouched when only the new folder exists', () => {
    fill(newDir, 'blog.db', 'new-db')

    expect(moveDataFolder(oldDir, newDir)).toBe('new-only')

    expect(existsSync(oldDir)).toBe(false)
    expect(readFileSync(join(newDir, 'blog.db'), 'utf-8')).toBe('new-db')
  })

  it('leaves both folders untouched when both exist', () => {
    fill(oldDir, 'blog.db', 'old-db')
    fill(newDir, 'blog.db', 'new-db')
    writeFileSync(join(oldDir, 'only-old.txt'), 'x')

    expect(moveDataFolder(oldDir, newDir)).toBe('both')

    expect(readFileSync(join(oldDir, 'blog.db'), 'utf-8')).toBe('old-db')
    expect(readFileSync(join(newDir, 'blog.db'), 'utf-8')).toBe('new-db')
    expect(existsSync(join(newDir, 'only-old.txt'))).toBe(false)
  })

  it('does nothing when neither folder exists', () => {
    expect(moveDataFolder(oldDir, newDir)).toBe('neither')

    expect(readdirSync(root)).toEqual([])
  })
})
