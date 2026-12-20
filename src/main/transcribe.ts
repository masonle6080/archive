import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import { existsSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { TranscriptResult } from '../shared/types'

// Turns the speech in a video into text with whisper.cpp, on this Mac: no
// audio leaves it. It needs ffmpeg and whisper-cli (both from Homebrew) and
// the model file in the data folder.

export const WHISPER_MODEL = 'ggml-large-v3-turbo-q5_0.bin'

// GUI apps do not get the shell's PATH, so look in Homebrew's folders.
const WHISPER_PATHS = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli']

const SENTENCES_PER_PARAGRAPH = 4

// A segment that is only a sound label: [BLANK_AUDIO], (music), *sighs*, ♪.
const SOUND_LABEL = /^(\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫\s]+)$/

/** whisper-cli's text output (a speech segment per line) as paragraphs. */
export function transcriptParagraphs(output: string): string[] {
  const speech = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !SOUND_LABEL.test(line))
    .join(' ')
  if (!speech) return []
  const sentences = speech.split(/(?<=[.!?…])\s+/)
  const paragraphs: string[] = []
  for (let i = 0; i < sentences.length; i += SENTENCES_PER_PARAGRAPH) {
    paragraphs.push(sentences.slice(i, i + SENTENCES_PER_PARAGRAPH).join(' '))
  }
  return paragraphs
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${error.message}\n${stderr}`))
      else resolve(stdout)
    })
  })
}

/** Transcribes a video file. A failure comes back as a message to show. */
export async function transcribe(
  videoPath: string,
  ffmpegPath: string | null,
  modelsDir: string
): Promise<TranscriptResult> {
  const whisperPath = WHISPER_PATHS.find((path) => existsSync(path))
  const modelPath = join(modelsDir, WHISPER_MODEL)
  if (!ffmpegPath) return { error: 'Transcription needs ffmpeg. Run: brew install ffmpeg' }
  if (!whisperPath) return { error: 'Transcription needs whisper.cpp. Run: brew install whisper-cpp' }
  if (!existsSync(modelPath)) return { error: `The speech model is missing: ${modelPath}` }

  const wav = join(tmpdir(), `archive-speech-${randomUUID()}.wav`)
  try {
    // Whisper reads 16 kHz mono.
    await run(ffmpegPath, ['-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', wav])
    const output = await run(whisperPath, ['-m', modelPath, '-f', wav, '-l', 'auto', '-nt', '-np'])
    const paragraphs = transcriptParagraphs(output)
    return paragraphs.length ? { paragraphs } : { error: 'No speech was found in the video.' }
  } catch (error) {
    console.error('[transcribe] failed:', error)
    return { error: 'The video could not be transcribed.' }
  } finally {
    rmSync(wav, { force: true })
  }
}
