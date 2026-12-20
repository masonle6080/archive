import { execFile } from 'child_process'

// A Mac's microphone can record speech far below the level of other video.
// This raises a recording to a normal level; the picture is copied as it is.

/** The usual loudness of speech in online video and podcasts. */
const TARGET_LUFS = -16
/** The meter reads -70 for silence: there is nothing to raise. */
const SILENCE_LUFS = -69
// Rumble under the voice would be raised too, so it goes first.
const RUMBLE_FILTER = 'highpass=f=80'

function ffmpegLog(ffmpegPath: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-hide_banner', '-nostats', ...args], { maxBuffer: 64 * 1024 * 1024 }, (error, _out, log) => {
      if (error) reject(error)
      else resolve(log)
    })
  })
}

/**
 * Writes a louder copy of a quiet recording to `output`. Resolves to false,
 * with no copy, when the recording is loud enough or silent.
 */
export async function raiseLoudness(ffmpegPath: string, input: string, output: string): Promise<boolean> {
  const log = await ffmpegLog(ffmpegPath, [
    '-i', input, '-vn', '-af', `${RUMBLE_FILTER},ebur128=framelog=quiet`, '-f', 'null', '-'
  ])
  const measured = /I:\s+(-?[\d.]+) LUFS/.exec(log.slice(log.lastIndexOf('Summary:')))
  const loudness = measured ? Number(measured[1]) : -Infinity
  const gain = TARGET_LUFS - loudness
  if (loudness <= SILENCE_LUFS || gain < 1) return false
  // The limiter holds the loudest moments at -1.5 dB, so they do not clip.
  const filter = `${RUMBLE_FILTER},volume=${gain.toFixed(1)}dB,alimiter=limit=0.84:level=disabled`
  await ffmpegLog(ffmpegPath, [
    '-y', '-i', input, '-c:v', 'copy', '-af', filter, '-c:a', 'aac', '-b:a', '160k', output
  ])
  return true
}
