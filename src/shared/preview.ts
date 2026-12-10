const MAX_PREVIEW = 200

// Turns one Markdown line into plain text: drops media, HTML tags, and
// Markdown syntax, keeps link text.
function plainText(line: string): string {
  return (
    line
      // Images: ![alt](url). Media also appear as these.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      // Links: [text](url) keeps the text.
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      // HTML tags, including <video …></video>.
      .replace(/<[^>]*>/g, ' ')
      // Block markers: heading, quote, list item, checkbox.
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*(>\s*)+/, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
      .replace(/^\s*\[[ xX]\]\s+/, '')
      // Inline emphasis, strike, and code marks.
      .replace(/(\*\*|__|~~|\*|_|`)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function isSkippedLine(line: string): boolean {
  const trimmed = line.trim()
  // Code fences and dividers (---, ***, ___).
  return /^(```|~~~)/.test(trimmed) || /^([-*_])(\s*\1){2,}$/.test(trimmed)
}

/** The first line of text in a Markdown body, as plain text, for the entry list. */
export function previewLine(body: string): string {
  for (const line of body.split('\n')) {
    if (isSkippedLine(line)) continue
    const text = plainText(line)
    if (text) return text.slice(0, MAX_PREVIEW)
  }
  return ''
}
