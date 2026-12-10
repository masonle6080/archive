import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { markdownSchema, parseMarkdown, serializeMarkdown } from './markdown'

// The media strip's storage. An entry's images and videos show in one row
// above the text; in the body Markdown they are a block at the top, in strip
// order, one per paragraph:
//
//   ![alt](archive-media://<file>)
//
//   <video src="archive-media://<file>"></video>
//
//   The text…
//
// splitBody takes every image and video out of a body, wherever it is, in
// order of appearance; the text editor gets the rest. joinBody writes the
// block and the text back. Media found below the top move to the top block
// when the entry is next saved.

export interface StripItem {
  kind: 'image' | 'video'
  /** As stored: `archive-media://<file>`, or any other URL. */
  src: string
  /** The image's alt text, shown as the caption. */
  alt: string | null
  title: string | null
}

const SCHEME = 'archive-media://'
const MEDIA_NODES = new Set(['image', 'video'])

function stripItem(node: PMNode): StripItem {
  return {
    kind: node.type.name === 'video' ? 'video' : 'image',
    src: node.attrs.src ?? '',
    alt: node.type.name === 'image' ? node.attrs.alt || null : null,
    title: node.attrs.title || null
  }
}

/** Text with only spaces, or nothing at all (hard breaks count as nothing). */
function isBlank(node: PMNode): boolean {
  let blank = true
  node.forEach((child) => {
    if (child.isText ? child.text!.trim() !== '' : child.type.name !== 'hardBreak') blank = false
  })
  return blank
}

/** Trims spaces and line breaks at both ends of an inline run. */
function trimInline(children: PMNode[]): PMNode[] {
  const out = [...children]
  while (out.length && (out[0].type.name === 'hardBreak' || (out[0].isText && !out[0].text!.trim()))) out.shift()
  while (out.length && (out[out.length - 1].type.name === 'hardBreak' || (out[out.length - 1].isText && !out[out.length - 1].text!.trim()))) out.pop()
  if (out.length && out[0].isText) out[0] = out[0].type.schema.text(out[0].text!.replace(/^\s+/, ''), out[0].marks)
  const last = out.length - 1
  if (last >= 0 && out[last].isText) out[last] = out[last].type.schema.text(out[last].text!.replace(/\s+$/, ''), out[last].marks)
  return out
}

/**
 * The node without its media, or null when nothing is left of it. Only nodes
 * that held media change; the rest are kept as they are.
 */
function withoutMedia(node: PMNode, found: StripItem[]): PMNode | null {
  if (MEDIA_NODES.has(node.type.name)) {
    found.push(stripItem(node))
    return null
  }
  if (node.isLeaf || node.isText) return node
  const before = found.length
  const children: PMNode[] = []
  node.forEach((child) => {
    const kept = withoutMedia(child, found)
    if (kept) children.push(kept)
  })
  if (found.length === before) return node

  if (node.isTextblock) {
    const copy = node.copy(Fragment.from(trimInline(children)))
    return isBlank(copy) && node.type.name === 'paragraph' ? null : copy
  }
  if (children.length === 0) return node.type.name === 'doc' ? node.type.createAndFill() : null
  const content = Fragment.from(children)
  if (node.type.validContent(content)) return node.copy(content)
  // A list item must start with a paragraph: give it an empty one.
  const filled = node.type.contentMatch.fillBefore(content)
  return filled ? node.copy(filled.append(content)) : null
}

/** An entry body as its media (in order of appearance) and its text Markdown. */
export function splitBody(body: string): { media: StripItem[]; text: string } {
  const doc = parseMarkdown(body, markdownSchema)
  const media: StripItem[] = []
  const rest = withoutMedia(doc, media)
  if (media.length === 0) return { media, text: serializeMarkdown(doc) }
  // Read the text back once, so it is in the form the editor writes.
  const text = serializeMarkdown(parseMarkdown(serializeMarkdown(rest!), markdownSchema))
  return { media, text }
}

function mediaMarkdown(item: StripItem): string {
  const { image, video, paragraph } = markdownSchema.nodes
  const node =
    item.kind === 'video'
      ? video.create({ src: item.src, title: item.title })
      : paragraph.create(null, image.create({ src: item.src, alt: item.alt, title: item.title }))
  return serializeMarkdown(markdownSchema.nodes.doc.create(null, node))
}

/** The body Markdown: the media block at the top, in strip order, then the text. */
export function joinBody(media: readonly StripItem[], text: string): string {
  return [...media.map(mediaMarkdown), text].filter((part) => part !== '').join('\n\n')
}

/** The list with the item at `from` moved to sit before index `to` (0…length). */
export function moveMedia<T>(items: readonly T[], from: number, to: number): readonly T[] {
  if (to === from || to === from + 1) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to > from ? to - 1 : to, 0, item)
  return next
}

export function removeMedia<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, i) => i !== index)
}

/** The media library file an item shows, or null for any other source. */
export function mediaFileName(item: StripItem): string | null {
  return item.src.startsWith(SCHEME) ? decodeURIComponent(item.src.slice(SCHEME.length)) : null
}

/** A video length as m:ss, or h:mm:ss from an hour. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** "Photo 3 of 21", or "Video 1 of 2, 0:12": the item's accessible name. */
export function mediaLabel(item: StripItem, index: number, count: number, duration?: number | null): string {
  const name = `${item.kind === 'video' ? 'Video' : 'Photo'} ${index + 1} of ${count}`
  return duration != null ? `${name}, ${formatDuration(duration)}` : name
}
