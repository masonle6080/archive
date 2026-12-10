// What a search (Cmd+F) looks at: the text a reader sees, not the Markdown
// source. Media file names and link URLs are not visible, so a search for
// "archive-media", a media UUID, or a URL never matches through them.

/** A Markdown body as searchable plain text: media and URLs out, marks out. */
export function searchableText(body: string): string {
  return (
    body
      // Images ![alt](url): the alt text shows (as a caption), the URL does not.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
      // Links [text](url) keep the text.
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      // HTML tags, including <video src="…"></video>, and <url> autolinks.
      .replace(/<[^>\n]*>/g, ' ')
      // Strong, strike, and code marks. Single * and _ are emphasis only at a
      // word edge, so file_name keeps its underscore.
      .replace(/\*\*|__|~~|`/g, '')
      .replace(/(?<![\p{L}\p{N}])[*_]+|[*_]+(?![\p{L}\p{N}])/gu, '')
  )
}

/** Text folded for a case-insensitive compare, in every script. */
export function foldCase(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

/** A LIKE pattern that finds `text` anywhere, with `%`, `_`, and `\` escaped (ESCAPE '\'). */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`
}
