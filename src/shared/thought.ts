/** A promoted thought's parts: the entry's title and Markdown body. */
export interface ThoughtParts {
  title: string
  body: string
}

/**
 * Splits a thought for promotion. The first line that is not blank becomes
 * the title, trimmed. The rest becomes the body, without the blank lines
 * before it or the whitespace at its end. A one-line thought gives an empty
 * body. The body is the thought's plain text as is: it is not escaped, so
 * Markdown typed in a thought (and media references) carries over.
 */
export function splitThought(text: string): ThoughtParts {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first === -1) return { title: '', body: '' }
  const rest = lines.slice(first + 1)
  while (rest.length > 0 && rest[0].trim() === '') rest.shift()
  return { title: lines[first].trim(), body: rest.join('\n').trimEnd() }
}
