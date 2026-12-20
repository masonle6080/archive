import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'child_process'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { entryInput, imageMarkdown, useArchiveFixture } from './archive-fixture'
import { findFfmpeg } from './ffmpeg'
import { startMediaServer, type MediaServer } from './media-server'

// Thumbnails for the media strip: 256px on the long side, made with ffmpeg
// (a frame at about 1s for a video), cached in <media>/.thumbs/. The cache is
// derived: the sweep removes a thumbnail with its file.

const ffmpegPath = findFfmpeg()
const fx = useArchiveFixture()
let server: MediaServer | null = null

afterEach(async () => {
  await server?.close()
  server = null
})

/** Width and height of an image or video file, read through ffmpeg. */
function frameSize(path: string): [number, number] {
  const { stderr } = spawnSync(ffmpegPath!, ['-hide_banner', '-i', path], { encoding: 'utf8' })
  const match = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(stderr)
  if (!match) throw new Error(`No frame size in: ${stderr}`)
  return [Number(match[1]), Number(match[2])]
}

function lavfi(name: string, source: string, extra: string[]): string {
  const path = join(fx.workDir, name)
  execFileSync(ffmpegPath!, ['-y', '-f', 'lavfi', '-i', source, ...extra, path], { stdio: 'ignore' })
  return path
}

function importPhoto(size = '640x480'): string {
  return fx.archive.media.import(lavfi('photo.jpg', `testsrc=size=${size}`, ['-frames:v', '1'])).fileName
}

function importClip(seconds = 2): string {
  const source = lavfi('clip.mp4', `testsrc=duration=${seconds}:size=320x240:rate=10`, ['-pix_fmt', 'yuv420p'])
  return fx.archive.media.import(source).fileName
}

const thumbsDir = (): string => join(fx.mediaDir, '.thumbs')

describe.skipIf(!ffmpegPath)('thumbnail', () => {
  it('makes a 256px JPEG of an image, cached in .thumbs', async () => {
    fx.reopen({ ffmpegPath })
    const photo = importPhoto()

    const thumb = await fx.archive.media.thumbnail(photo)

    expect(thumb).toEqual({ path: join(thumbsDir(), `${photo}.jpg`), duration: null })
    expect(frameSize(thumb!.path)).toEqual([256, 192])
  })

  it('does not enlarge a small image', async () => {
    fx.reopen({ ffmpegPath })
    const photo = importPhoto('120x200')

    const thumb = await fx.archive.media.thumbnail(photo)

    expect(frameSize(thumb!.path)).toEqual([120, 200])
  })

  it('makes a still frame of a video and reads its length', async () => {
    fx.reopen({ ffmpegPath })
    const clip = importClip(2)

    const thumb = await fx.archive.media.thumbnail(clip)

    expect(thumb!.path).toBe(join(thumbsDir(), `${clip}.jpg`))
    expect(thumb!.duration).toBeCloseTo(2, 1)
    expect(frameSize(thumb!.path)).toEqual([256, 192])
  })

  it('makes a frame of a video shorter than 1s', async () => {
    fx.reopen({ ffmpegPath })
    const clip = importClip(0.5)

    const thumb = await fx.archive.media.thumbnail(clip)

    expect(existsSync(thumb!.path)).toBe(true)
    expect(thumb!.duration).toBeCloseTo(0.5, 1)
  })

  it('reuses the cached thumbnail and length, even after a reopen', async () => {
    const db = join(fx.workDir, 'archive.db')
    fx.reopen({ db, ffmpegPath })
    const clip = importClip()
    fx.archive.entries.create(entryInput({ body: `<video src="archive-media://${clip}"></video>` }))
    const first = await fx.archive.media.thumbnail(clip)
    const made = statSync(first!.path).mtimeMs

    fx.reopen({ db, ffmpegPath })
    const second = await fx.archive.media.thumbnail(clip)

    expect(second).toEqual(first)
    expect(statSync(second!.path).mtimeMs).toBe(made)
  })

  it('makes one thumbnail for requests that arrive together', async () => {
    fx.reopen({ ffmpegPath })
    const photo = importPhoto()

    const [a, b] = await Promise.all([fx.archive.media.thumbnail(photo), fx.archive.media.thumbnail(photo)])

    expect(a).toEqual(b)
  })
})

describe('thumbnail refusals', () => {
  it('returns null for a missing file, a non-media file, a dotfile, and a path outside the folder', async () => {
    fx.reopen({ ffmpegPath })
    writeFileSync(join(fx.mediaDir, 'notes.txt'), 'notes')
    writeFileSync(join(fx.workDir, 'outside.jpg'), 'outside')

    for (const name of ['missing.jpg', 'notes.txt', '.thumbs', '../outside.jpg', '.thumbs/x.jpg.jpg']) {
      expect(await fx.archive.media.thumbnail(name)).toBeNull()
    }
  })

  it('returns null without ffmpeg, or when ffmpeg cannot read the file', async () => {
    const source = join(fx.workDir, 'broken.jpg')
    writeFileSync(source, 'not an image')
    const broken = fx.archive.media.import(source).fileName

    expect(await fx.archive.media.thumbnail(broken)).toBeNull()
    fx.reopen({ ffmpegPath })
    fx.archive.entries.create(entryInput({ body: imageMarkdown(broken) }))
    expect(await fx.archive.media.thumbnail(broken)).toBeNull()
    expect(existsSync(join(thumbsDir(), `${broken}.jpg`))).toBe(false)
  })
})

describe('sweep and thumbnails', () => {
  it.skipIf(!ffmpegPath)('removes a thumbnail with its file, and keeps the thumbnail of a named file', async () => {
    fx.reopen({ ffmpegPath })
    const kept = importPhoto()
    fx.archive.entries.create(entryInput({ body: imageMarkdown(kept) }))
    const freed = importClip()
    await fx.archive.media.thumbnail(kept)
    await fx.archive.media.thumbnail(freed)
    expect(existsSync(join(thumbsDir(), `${freed}.jpg`))).toBe(true)

    fx.archive.media.sweep()

    expect(existsSync(join(fx.mediaDir, freed))).toBe(false)
    expect(existsSync(join(thumbsDir(), `${freed}.jpg`))).toBe(false)
    expect(existsSync(join(thumbsDir(), `${freed}.json`))).toBe(false)
    expect(existsSync(join(fx.mediaDir, kept))).toBe(true)
    expect(existsSync(join(thumbsDir(), `${kept}.jpg`))).toBe(true)
  })

  it('removes cached files whose source is gone, and never treats .thumbs as media', () => {
    mkdirSync(thumbsDir(), { recursive: true })
    writeFileSync(join(thumbsDir(), 'gone.jpg.jpg'), 'thumb')
    writeFileSync(join(thumbsDir(), 'gone.mp4.json'), '{"duration":2}')
    writeFileSync(join(thumbsDir(), 'gone.mp4.jpg.tmp.jpg'), 'half-written')
    writeFileSync(join(fx.mediaDir, 'here.jpg'), 'image')
    fx.archive.entries.create(entryInput({ body: imageMarkdown('here.jpg') }))
    writeFileSync(join(thumbsDir(), 'here.jpg.jpg'), 'thumb')

    fx.archive.media.sweep()

    expect(existsSync(thumbsDir())).toBe(true)
    expect(existsSync(join(thumbsDir(), 'here.jpg.jpg'))).toBe(true)
    expect(existsSync(join(thumbsDir(), 'gone.jpg.jpg'))).toBe(false)
    expect(existsSync(join(thumbsDir(), 'gone.mp4.json'))).toBe(false)
    expect(existsSync(join(thumbsDir(), 'gone.mp4.jpg.tmp.jpg'))).toBe(false)
  })
})

describe('serving thumbnails', () => {
  it.skipIf(!ffmpegPath)('serves a thumbnail under thumbs/, made on the first request', async () => {
    fx.reopen({ ffmpegPath })
    const photo = importPhoto()
    server = await startMediaServer(fx.archive.media)

    const res = await fetch(`${server.baseUrl}thumbs/${encodeURIComponent(photo)}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(existsSync(join(thumbsDir(), `${photo}.jpg`))).toBe(true)
  })

  it('serves the image itself when no thumbnail can be made, and 404 for a video', async () => {
    const image = fx.archive.media.import(writePng()).fileName
    const clipSource = join(fx.workDir, 'clip.mp4')
    writeFileSync(clipSource, 'not really a movie')
    const clip = fx.archive.media.import(clipSource).fileName
    server = await startMediaServer(fx.archive.media)

    const res = await fetch(`${server.baseUrl}thumbs/${encodeURIComponent(image)}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(await res.text()).toBe('png bytes')
    expect((await fetch(`${server.baseUrl}thumbs/${encodeURIComponent(clip)}`)).status).toBe(404)
  })

  it('does not serve the .thumbs folder or its files as media', async () => {
    mkdirSync(thumbsDir(), { recursive: true })
    writeFileSync(join(thumbsDir(), 'x.jpg.jpg'), 'thumb')
    writeFileSync(join(fx.mediaDir, '.hidden.jpg'), 'hidden')
    server = await startMediaServer(fx.archive.media)

    for (const path of ['.thumbs', '.thumbs%2Fx.jpg.jpg', '.thumbs/x.jpg.jpg', '.hidden.jpg', 'thumbs/.thumbs']) {
      expect((await fetch(server.baseUrl + path)).status).toBe(404)
    }
  })
})

function writePng(): string {
  const path = join(fx.workDir, 'p.png')
  writeFileSync(path, 'png bytes')
  return path
}
