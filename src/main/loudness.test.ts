import { execFileSync, spawnSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findFfmpeg } from './ffmpeg'
import { raiseLoudness } from './loudness'

// Recordings from a quiet microphone are raised to the loudness of ordinary
// speech video (-16 LUFS). Measured on real files, with ffmpeg's own meter.

const ffmpeg = findFfmpeg()
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'archive-loudness-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function clip(name: string, audio: string): string {
  const path = join(dir, name)
  execFileSync(ffmpeg!, [
    '-y', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=10:duration=4', '-f', 'lavfi', '-i', audio,
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', path
  ], { stdio: 'ignore' })
  return path
}

function meter(path: string): { loudness: number; peak: number } {
  const log = spawnSync(ffmpeg!, ['-hide_banner', '-nostats', '-i', path, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], {
    encoding: 'utf8'
  }).stderr
  const summary = log.slice(log.lastIndexOf('Summary:'))
  return { loudness: Number(/I:\s+(\S+) LUFS/.exec(summary)![1]), peak: Number(/Peak:\s+(\S+) dBFS/.exec(summary)![1]) }
}

describe.skipIf(!ffmpeg)('raiseLoudness', () => {
  it('raises a very quiet recording to a normal level, without clipping', async () => {
    const source = clip('quiet.mp4', 'anoisesrc=color=pink:duration=4:sample_rate=48000:seed=1,volume=-42dB')
    expect(meter(source).loudness).toBeLessThan(-50)
    const out = join(dir, 'out.mp4')

    expect(await raiseLoudness(ffmpeg!, source, out)).toBe(true)

    const { loudness, peak } = meter(out)
    expect(loudness).toBeGreaterThan(-18)
    expect(loudness).toBeLessThan(-14)
    expect(peak).toBeLessThan(0)
  })

  it('leaves a recording that is loud enough alone', async () => {
    const source = clip('loud.mp4', 'sine=frequency=440:duration=4:sample_rate=48000,volume=10dB')
    expect(meter(source).loudness).toBeGreaterThan(-16)
    expect(await raiseLoudness(ffmpeg!, source, join(dir, 'out.mp4'))).toBe(false)
  })

  it('leaves silence alone', async () => {
    const source = clip('silent.mp4', 'anullsrc=r=48000:cl=mono:d=4')
    expect(await raiseLoudness(ffmpeg!, source, join(dir, 'out.mp4'))).toBe(false)
  })
})
