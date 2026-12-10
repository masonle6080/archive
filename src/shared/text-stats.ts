export interface TextStats {
  words: number
  characters: number
}

// Placeholders for escaped Markdown characters while the syntax is removed.
// Private-use code points never appear in typed text.
const ESCAPE_BASE = 0xe000
const ESCAPABLE = '\\`*_{}[]()#+-.!|~<>'

function protectEscapes(line: string): string {
  return line.replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, (_, ch: string) =>
    String.fromCharCode(ESCAPE_BASE + ESCAPABLE.indexOf(ch))
  )
}

function restoreEscapes(text: string): string {
  return text.replace(/[-]/g, (ch) => ESCAPABLE[ch.charCodeAt(0) - ESCAPE_BASE])
}

// One Markdown line as the text a reader sees: no media, URLs, tags, or marks.
function visibleText(line: string): string {
  return restoreEscapes(
    protectEscapes(line)
      // Images: ![alt](url). Media also appear as these.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      // Links: [text](url) keeps the text; <url> keeps the URL, which shows.
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
      // HTML tags, including <video …></video>.
      .replace(/<[^>]*>/g, ' ')
      // Block markers: heading, quote, list item, checkbox.
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*(>\s*)+/, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
      .replace(/^\s*\[[ xX]\]\s+/, '')
      // Emphasis, strike, and code marks. An underscore inside a word is text.
      .replace(/(\*\*|~~|\*|`)/g, '')
      .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/**
 * The word and character counts of a Markdown body, as the reader sees it:
 * Markdown syntax, media, and link URLs do not count. Characters include the
 * spaces inside a line but not line breaks. A word holds a letter or digit.
 */
export function textStats(body: string): TextStats {
  let words = 0
  let characters = 0
  let inFence = false
  for (const line of body.split('\n')) {
    const trimmed = line.trim()
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    let text: string
    if (inFence) {
      text = line.replace(/\s+/g, ' ').trim()
    } else {
      // Dividers: ---, ***, ___.
      if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) continue
      text = visibleText(line)
    }
    if (!text) continue
    characters += [...text].length
    words += text.split(' ').filter((token) => /[\p{L}\p{N}]/u.test(token)).length
  }
  return { words, characters }
}
