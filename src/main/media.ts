import { randomUUID } from 'crypto'
import { execFile, execFileSync } from 'child_process'
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { extname, join, resolve, sep } from 'path'
import type Database from 'better-sqlite3'
import type { ImportedMedia, MediaType } from '../shared/types'

export interface MediaLibrary {
  /** Copies a file into the media folder under a new name. */
  import(sourcePath: string): ImportedMedia
  /**
   * Answers a request for `media://<file name>` from the media folder. The
   * media server forwards each loopback HTTP request here.
   */
  serve(request: Request): Response
  /**
   * Deletes media files that nothing refers to. Call it only outside a
   * database transaction: a file delete cannot be rolled back.
   */
  sweep(): void
  /**
   * The strip thumbnail of a media file: a JPEG 256px on the long side (a
   * frame at about 1s for a video), and a video's length in seconds. Made
   * with ffmpeg on the first call and cached in `.thumbs/`; null when there
   * is no such media file, no ffmpeg, or ffmpeg cannot read it.
   */
  thumbnail(fileName: string): Promise<MediaThumbnail | null>
  /**
   * Answers a request for a thumbnail. Without one, an image is served
   * whole (the strip scales it) and a video is a 404.
   */
  serveThumbnail(fileName: string): Promise<Response>
  /** The path of a media file in the folder, or null when there is none. */
  filePath(fileName: string): string | null
}

export interface MediaThumbnail {
  /** The cached JPEG. */
  path: string
  /** A video's length in seconds; null for an image, or when unknown. */
  duration: number | null
}

const MEDIA_TYPES: Record<string, { type: MediaType; mime: string }> = {
  '.jpg': { type: 'image', mime: 'image/jpeg' },
  '.jpeg': { type: 'image', mime: 'image/jpeg' },
  '.png': { type: 'image', mime: 'image/png' },
  '.gif': { type: 'image', mime: 'image/gif' },
  '.webp': { type: 'image', mime: 'image/webp' },
  '.heic': { type: 'image', mime: 'image/heic' },
  '.avif': { type: 'image', mime: 'image/avif' },
  '.mp4': { type: 'video', mime: 'video/mp4' },
  '.mov': { type: 'video', mime: 'video/quicktime' },
  '.webm': { type: 'video', mime: 'video/webm' },
  '.m4v': { type: 'video', mime: 'video/x-m4v' }
}

// Cap how much of a file we read per request, so a large video never sits in
// memory whole. Over HTTP, Chromium asks for the next range when a capped 206
// body ends (see media-server.ts for why media is not served over a custom
// scheme). Reads are bounded and synchronous: no live stream to cancel.
const MEDIA_CHUNK_SIZE = 8 * 1024 * 1024

// The thumbnail cache: `.thumbs/<file>.jpg`, and `.thumbs/<file>.json` with a
// video's length. A dot folder, so the sweep and the server never take it
// for media. It is derived: delete it any time and it is made again.
const THUMBS_DIR = '.thumbs'
const THUMB_SIZE = 256
// ffmpeg runs at most this many at once, so a strip of 21 photos does not
// start 21 processes.
const THUMB_JOBS = 3

/** `Duration: 00:01:02.50` in ffmpeg's log, in seconds. */
function parseDuration(log: string): number | null {
  const match = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(log)
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null
}

/** Runs ffmpeg and resolves to its log (stderr); rejects when it fails. */
function runFfmpeg(ffmpegPath: string, args: string[]): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(ffmpegPath, args, { maxBuffer: 4 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) reject(Object.assign(error, { log: stderr }))
      else resolvePromise(stderr)
    })
  })
}

export function createMediaLibrary(
  db: Database.Database,
  mediaDir: string,
  ffmpegPath: string | null
): MediaLibrary {
  // Electron's custom protocol handler (media://) can't satisfy the extra
  // range request Chromium's video pipeline needs to locate a moov atom that
  // trails the file — see electron/electron#38749. Cameras and screen
  // recorders commonly write the moov atom at the end, so remux with
  // +faststart (a fast, lossless container rewrite, no re-encoding) to move
  // it to the front. Falls back to a plain copy if ffmpeg isn't available.
  function importVideo(sourcePath: string, destPath: string): void {
    if (!ffmpegPath) {
      copyFileSync(sourcePath, destPath)
      return
    }

    const tempPath = `${destPath}.faststart-tmp${extname(destPath)}`
    try {
      execFileSync(
        ffmpegPath,
        ['-y', '-i', sourcePath, '-c', 'copy', '-movflags', '+faststart', tempPath],
        { stdio: 'ignore' }
      )
      renameSync(tempPath, destPath)
    } catch {
      rmSync(tempPath, { force: true })
      copyFileSync(sourcePath, destPath)
    }
  }

  function importMedia(sourcePath: string): ImportedMedia {
    const ext = extname(sourcePath)
    const type = MEDIA_TYPES[ext.toLowerCase()]?.type
    if (!type) {
      throw new Error(`Unsupported file type: ${ext || '(no extension)'}`)
    }

    const fileName = `${randomUUID()}${ext.toLowerCase()}`
    const destPath = join(mediaDir, fileName)

    if (type === 'video') {
      importVideo(sourcePath, destPath)
    } else {
      copyFileSync(sourcePath, destPath)
    }

    return { fileName, type }
  }

  function serve(request: Request): Response {
    const url = new URL(request.url)
    const fileName = decodeURIComponent(url.hostname)
    const root = resolve(mediaDir)
    const filePath = resolve(root, fileName)

    if (filePath !== root && !filePath.startsWith(root + sep)) {
      return new Response('Forbidden', { status: 403 })
    }
    // Dotfiles and folders (such as the thumbnail cache) are not media.
    if (!mediaPath(fileName)) return new Response('Not found', { status: 404 })

    let stat: ReturnType<typeof statSync>
    try {
      stat = statSync(filePath)
    } catch {
      return new Response('Not found', { status: 404 })
    }

    const contentType =
      MEDIA_TYPES[extname(filePath).toLowerCase()]?.mime ?? 'application/octet-stream'
    const range = request.headers.get('range')

    let start = 0
    let end = stat.size - 1
    let partial = false

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!match || (!match[1] && !match[2])) {
        return new Response('Invalid range', { status: 416 })
      }
      // A suffix longer than the file means the whole file (RFC 9110 §14.1.2).
      start = match[1] ? parseInt(match[1], 10) : Math.max(0, stat.size - parseInt(match[2], 10))
      end = match[2] && match[1] ? parseInt(match[2], 10) : stat.size - 1
      if (start >= stat.size || end >= stat.size || start > end) {
        return new Response('Range not satisfiable', {
          status: 416,
          headers: { 'Content-Range': `bytes */${stat.size}` }
        })
      }
      partial = true
    }

    if (end - start + 1 > MEDIA_CHUNK_SIZE) {
      end = start + MEDIA_CHUNK_SIZE - 1
      partial = true
    }

    const length = end - start + 1
    const buffer = Buffer.alloc(length)
    const fd = openSync(filePath, 'r')
    try {
      readSync(fd, buffer, 0, length, start)
    } finally {
      closeSync(fd)
    }

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Length': String(length),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    }
    if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`

    return new Response(buffer, { status: partial ? 206 : 200, headers })
  }

  /** The path of a media file directly in the folder, or null. */
  function mediaPath(fileName: string): string | null {
    if (!fileName || fileName.startsWith('.') || /[/\\]/.test(fileName)) return null
    if (!MEDIA_TYPES[extname(fileName).toLowerCase()]) return null
    const path = join(mediaDir, fileName)
    try {
      return statSync(path).isFile() ? path : null
    } catch {
      return null
    }
  }

  const thumbsDir = join(mediaDir, THUMBS_DIR)
  const pending = new Map<string, Promise<MediaThumbnail | null>>()
  let running = 0
  const queue: Array<() => void> = []

  async function limited<T>(job: () => Promise<T>): Promise<T> {
    if (running >= THUMB_JOBS) await new Promise<void>((go) => queue.push(go))
    running++
    try {
      return await job()
    } finally {
      running--
      queue.shift()?.()
    }
  }

  function cachedThumbnail(fileName: string, type: MediaType): MediaThumbnail | null {
    const path = join(thumbsDir, `${fileName}.jpg`)
    if (!existsSync(path)) return null
    if (type === 'image') return { path, duration: null }
    try {
      const { duration } = JSON.parse(readFileSync(join(thumbsDir, `${fileName}.json`), 'utf8'))
      return { path, duration: typeof duration === 'number' ? duration : null }
    } catch {
      return null
    }
  }

  async function makeThumbnail(fileName: string, source: string, type: MediaType): Promise<MediaThumbnail | null> {
    mkdirSync(thumbsDir, { recursive: true })
    const path = join(thumbsDir, `${fileName}.jpg`)
    const temp = join(thumbsDir, `${fileName}.jpg.tmp.jpg`)
    // Fit in 256×256, never larger than the original.
    const scale = `scale='min(${THUMB_SIZE},iw)':'min(${THUMB_SIZE},ih)':force_original_aspect_ratio=decrease`
    const still = (seek: string[]): Promise<string> =>
      runFfmpeg(ffmpegPath!, ['-hide_banner', '-y', ...seek, '-i', source, '-frames:v', '1', '-vf', scale, '-q:v', '4', temp])
    try {
      let duration: number | null = null
      if (type === 'video') {
        // A frame at 1s; a shorter video has none there, so take the first.
        let log: string
        try {
          log = await still(['-ss', '1'])
        } catch (error) {
          log = (error as { log?: string }).log ?? ''
        }
        duration = parseDuration(log)
        if (!existsSync(temp) || statSync(temp).size === 0) await still([])
        writeFileSync(join(thumbsDir, `${fileName}.json`), JSON.stringify({ duration }))
      } else {
        await still([])
      }
      if (!existsSync(temp) || statSync(temp).size === 0) throw new Error('ffmpeg wrote no frame')
      renameSync(temp, path)
      return { path, duration }
    } catch (error) {
      rmSync(temp, { force: true })
      console.error(`[media] no thumbnail for ${fileName}:`, (error as Error).message.split('\n')[0])
      return null
    }
  }

  function thumbnail(fileName: string): Promise<MediaThumbnail | null> {
    const source = mediaPath(fileName)
    if (!source || !ffmpegPath) return Promise.resolve(null)
    const type = MEDIA_TYPES[extname(fileName).toLowerCase()].type
    const cached = cachedThumbnail(fileName, type)
    if (cached) return Promise.resolve(cached)
    let job = pending.get(fileName)
    if (!job) {
      job = limited(() => makeThumbnail(fileName, source, type)).finally(() => pending.delete(fileName))
      pending.set(fileName, job)
    }
    return job
  }

  async function serveThumbnail(fileName: string): Promise<Response> {
    const thumb = await thumbnail(fileName)
    if (!thumb) {
      const type = MEDIA_TYPES[extname(fileName).toLowerCase()]?.type
      if (type === 'image') return serve(new Request(`media://${encodeURIComponent(fileName)}`))
      return new Response('Not found', { status: 404 })
    }
    const body = readFileSync(thumb.path)
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(body.length),
        // The name of a media file never changes what it holds.
        'Cache-Control': 'private, max-age=31536000, immutable'
      }
    })
  }

  // A file is referenced when an entry body (trashed entries too), a revision
  // body, or a thought names it. The test is a plain substring match on the
  // file name, so a file is kept whatever syntax names it.
  function referenceText(): string {
    const texts = db
      .prepare(
        `SELECT body FROM entry
         UNION ALL SELECT body FROM revision
         UNION ALL SELECT text FROM thought`
      )
      .pluck()
      .all() as string[]
    return texts.join('\n')
  }

  // Deletes only regular, non-dot files with a supported extension that no
  // reference names. Subdirectories, dotfiles, and other files stay.
  function sweep(): void {
    const referenced = referenceText()
    for (const dirent of readdirSync(mediaDir, { withFileTypes: true })) {
      const name = dirent.name
      if (!dirent.isFile() || name.startsWith('.')) continue
      if (!MEDIA_TYPES[extname(name).toLowerCase()]) continue
      if (referenced.includes(name)) continue
      rmSync(join(mediaDir, name), { force: true })
    }
    sweepThumbnails()
  }

  // A cached file goes when its source is gone: `<file>.jpg`, `<file>.json`,
  // and a half-written `<file>.jpg.tmp.jpg`. A thumbnail being made now is
  // left alone.
  function sweepThumbnails(): void {
    if (!existsSync(thumbsDir)) return
    for (const dirent of readdirSync(thumbsDir, { withFileTypes: true })) {
      if (!dirent.isFile()) continue
      const source = dirent.name.replace(/(\.jpg\.tmp)?\.(jpg|json)$/, '')
      if (source === dirent.name || pending.has(source)) continue
      if (existsSync(join(mediaDir, source))) continue
      rmSync(join(thumbsDir, dirent.name), { force: true })
    }
  }

  return { import: importMedia, serve, sweep, thumbnail, serveThumbnail, filePath: mediaPath }
}
