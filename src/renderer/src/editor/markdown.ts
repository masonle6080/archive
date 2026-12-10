import MarkdownIt from 'markdown-it'
import type { StateBlock, StateCore, Token } from 'markdown-it'
import { getSchema } from '@tiptap/core'
import type { Mark, Node as PMNode, Schema } from '@tiptap/pm/model'
import {
  MarkdownParser,
  MarkdownSerializer,
  type MarkdownSerializerState
} from 'prosemirror-markdown'
import { contentExtensions } from './schema'

// The Markdown <-> document conversion for entry bodies. Storage is GFM:
// checklists are `- [ ]`, images are `![alt](archive-media://<file>)`, and a
// video is `<video src="archive-media://<file>"></video>` on its own line.
// The round trip must lose no text: see markdown.test.ts.

/** The body schema without an editor, for tests and conversion. */
export const markdownSchema: Schema = getSchema(contentExtensions())

// ---------------------------------------------------------------- tokenizer

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function encodeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

const VIDEO_LINE = /^<video\b((?:\s+[^>]*?)?)\s*(?:\/>|>\s*<\/video>)\s*$/i
const ATTRIBUTE = /([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

function videoAttributes(source: string): { src: string | null; title: string | null } {
  const attrs: Record<string, string> = {}
  for (const match of source.matchAll(ATTRIBUTE)) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return { src: attrs.src ?? null, title: attrs.title ?? null }
}

/** A `<video …></video>` line becomes one `video` token, even right after text. */
function videoBlock(state: StateBlock, startLine: number, _endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const line = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine])
  const match = VIDEO_LINE.exec(line)
  if (!match) return false
  const { src } = videoAttributes(match[1])
  if (!src) return false
  if (silent) return true
  const token = state.push('video', 'video', 0)
  token.content = match[1]
  token.map = [startLine, startLine + 1]
  state.line = startLine + 1
  return true
}

const TASK_PREFIX = /^\[([ xX])\](?:[ \t]+|$)/

/** Removes `length` characters from the start of an inline token's text. */
function stripInlinePrefix(inline: Token, length: number): void {
  inline.content = inline.content.slice(length)
  let left = length
  for (const child of inline.children ?? []) {
    if (left <= 0) break
    if (child.type !== 'text') break
    const cut = Math.min(left, child.content.length)
    child.content = child.content.slice(cut)
    left -= cut
  }
}

/**
 * GFM task lists: a bullet list whose every item starts with `[ ]` or `[x]`
 * becomes a task list. A list that mixes plain and task items stays a bullet
 * list, with the brackets as text.
 */
function taskLists(state: StateCore): void {
  const tokens = state.tokens
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'bullet_list_open') continue
    const level = tokens[i].level
    let close = i + 1
    while (!(tokens[close].type === 'bullet_list_close' && tokens[close].level === level)) close++

    const items: { open: number; inline: Token; checked: boolean; prefix: number }[] = []
    let allTasks = true
    for (let j = i + 1; j < close; j++) {
      if (tokens[j].type !== 'list_item_open' || tokens[j].level !== level + 1) continue
      const inline = tokens[j + 2]
      const match = tokens[j + 1]?.type === 'paragraph_open' && inline?.type === 'inline'
        ? TASK_PREFIX.exec(inline.content)
        : null
      if (!match) {
        allTasks = false
        break
      }
      items.push({ open: j, inline, checked: match[1] !== ' ', prefix: match[0].length })
    }
    if (!allTasks || items.length === 0) continue

    tokens[i].type = 'task_list_open'
    tokens[close].type = 'task_list_close'
    for (const item of items) {
      tokens[item.open].type = 'task_item_open'
      tokens[item.open].attrSet('checked', String(item.checked))
      let end = item.open + 1
      while (!(tokens[end].type === 'list_item_close' && tokens[end].level === level + 1)) end++
      tokens[end].type = 'task_item_close'
      stripInlinePrefix(item.inline, item.prefix)
    }
  }
}

const tokenizer = new MarkdownIt('default', { html: true, linkify: true, typographer: false })
tokenizer.disable(['table'])
tokenizer.block.ruler.before('html_block', 'video', videoBlock, {
  alt: ['paragraph', 'reference', 'blockquote', 'list']
})
tokenizer.core.ruler.push('task_lists', taskLists)

// ------------------------------------------------------------------- parser

function listIsTight(tokens: Token[], i: number): boolean {
  while (++i < tokens.length) {
    const type = tokens[i].type
    if (type !== 'list_item_open' && type !== 'task_item_open') return tokens[i].hidden
  }
  return false
}

const parsers = new WeakMap<Schema, MarkdownParser>()

function parserFor(schema: Schema): MarkdownParser {
  const cached = parsers.get(schema)
  if (cached) return cached
  const parser = new MarkdownParser(schema, tokenizer, {
    blockquote: { block: 'blockquote' },
    paragraph: { block: 'paragraph' },
    list_item: { block: 'listItem' },
    bullet_list: { block: 'bulletList', getAttrs: (_tok, tokens, i) => ({ tight: listIsTight(tokens, i) }) },
    ordered_list: {
      block: 'orderedList',
      getAttrs: (tok, tokens, i) => ({
        start: Number(tok.attrGet('start')) || 1,
        tight: listIsTight(tokens, i)
      })
    },
    task_list: { block: 'taskList', getAttrs: (_tok, tokens, i) => ({ tight: listIsTight(tokens, i) }) },
    task_item: { block: 'taskItem', getAttrs: (tok) => ({ checked: tok.attrGet('checked') === 'true' }) },
    heading: { block: 'heading', getAttrs: (tok) => ({ level: Number(tok.tag.slice(1)) }) },
    code_block: { block: 'codeBlock', noCloseToken: true },
    fence: {
      block: 'codeBlock',
      getAttrs: (tok) => ({ language: tok.info.trim() || null }),
      noCloseToken: true
    },
    hr: { node: 'horizontalRule' },
    image: {
      node: 'image',
      getAttrs: (tok) => ({
        src: tok.attrGet('src'),
        title: tok.attrGet('title') || null,
        alt: tok.content || null
      })
    },
    video: { node: 'video', getAttrs: (tok) => videoAttributes(tok.content) },
    html_block: { node: 'htmlBlock', getAttrs: (tok) => ({ source: tok.content.replace(/\n+$/, '') }) },
    html_inline: { node: 'htmlInline', getAttrs: (tok) => ({ source: tok.content }) },
    hardbreak: { node: 'hardBreak' },
    em: { mark: 'italic' },
    strong: { mark: 'bold' },
    s: { mark: 'strike' },
    link: {
      mark: 'link',
      getAttrs: (tok) => ({ href: tok.attrGet('href'), title: tok.attrGet('title') || null })
    },
    code_inline: { mark: 'code', noCloseToken: true }
  })
  // A soft line break stays a newline in the text, so it is written back as
  // the same line break.
  // (tokenHandlers is public at runtime but missing from the typings.)
  const handlers = (parser as unknown as { tokenHandlers: Record<string, (state: { addText(text: string): void }) => void> })
    .tokenHandlers
  handlers.softbreak = (state) => state.addText('\n')
  parsers.set(schema, parser)
  return parser
}

/** Markdown to a document in the given schema (the editor's, or markdownSchema). */
export function parseMarkdown(markdown: string, schema: Schema): PMNode {
  return parserFor(schema).parse(markdown)
}

// --------------------------------------------------------------- serializer

function backticksFor(node: PMNode, side: number): string {
  const ticks = /`+/g
  let match: RegExpExecArray | null
  let length = 0
  if (node.isText) while ((match = ticks.exec(node.text!))) length = Math.max(length, match[0].length)
  let result = length > 0 && side > 0 ? ' `' : '`'
  for (let i = 0; i < length; i++) result += '`'
  if (length > 0 && side < 0) result += ' '
  return result
}

/**
 * Adjacent lists of one kind would merge when read back, so the second one
 * uses the other marker (`-` then `*`, `.` then `)`), as CommonMark requires.
 */
function alternate(parent: PMNode, index: number, kinds: string[], markers: [string, string]): string {
  let run = 0
  for (let k = index - 1; k >= 0 && kinds.includes(parent.child(k).type.name); k--) run++
  return markers[run % 2]
}

const BULLET_KINDS = ['bulletList', 'taskList']

/**
 * A link whose text is its own URL is written bare (GFM autolink literal), as
 * long as reading it back finds exactly the same link.
 */
function isBareUrl(mark: Mark, parent: PMNode, index: number): boolean {
  if (mark.attrs.title) return false
  const node = parent.child(index)
  if (!node.isText || node.marks[node.marks.length - 1] !== mark) return false
  if (index + 1 < parent.childCount && mark.isInSet(parent.child(index + 1).marks)) return false
  const text = node.text!
  const next = index + 1 < parent.childCount && parent.child(index + 1).isText ? parent.child(index + 1).text! : ''
  const before = index > 0 && parent.child(index - 1).isText ? parent.child(index - 1).text!.slice(-1) : ''
  if (/\w/.test(before)) return false
  const matches = tokenizer.linkify.match(text + next)
  const first = matches?.[0]
  return !!first && first.index === 0 && first.lastIndex === text.length && tokenizer.normalizeLink(first.url) === mark.attrs.href
}

function linkDestination(href: string): string {
  return /[\s<>]/.test(href) ? `<${href.replace(/[<>]/g, (c) => encodeURIComponent(c))}>` : href.replace(/[()]/g, '\\$&')
}

function escapeTitle(title: string): string {
  return title.replace(/["\\]/g, '\\$&')
}

// The serializer state has these at runtime; the typings leave them out.
type SerializerState = MarkdownSerializerState & { inAutolink?: boolean }

type NodeSerializer = (state: SerializerState, node: PMNode, parent: PMNode, index: number) => void

const nodes: Record<string, NodeSerializer> = {
  paragraph(state, node) {
    state.renderInline(node)
    state.closeBlock(node)
  },
  heading(state, node) {
    state.write(state.repeat('#', node.attrs.level) + ' ')
    state.renderInline(node, false)
    state.closeBlock(node)
  },
  blockquote(state, node) {
    state.wrapBlock('> ', null, node, () => state.renderContent(node))
  },
  codeBlock(state, node) {
    const backticks = node.textContent.match(/`{3,}/gm)
    const fence = backticks ? backticks.sort().slice(-1)[0] + '`' : '```'
    state.write(fence + (node.attrs.language || '') + '\n')
    state.text(node.textContent, false)
    state.write('\n')
    state.write(fence)
    state.closeBlock(node)
  },
  horizontalRule(state, node) {
    state.write('---')
    state.closeBlock(node)
  },
  bulletList(state, node, parent, index) {
    const marker = alternate(parent, index, BULLET_KINDS, ['-', '*'])
    state.renderList(node, '  ', () => marker + ' ')
  },
  taskList(state, node, parent, index) {
    const marker = alternate(parent, index, BULLET_KINDS, ['-', '*'])
    state.renderList(node, '  ', () => marker + ' ')
  },
  orderedList(state, node, parent, index) {
    const delimiter = alternate(parent, index, ['orderedList'], ['.', ')'])
    const start: number = node.attrs.start ?? 1
    const width = String(start + node.childCount - 1).length
    const space = state.repeat(' ', width + 2)
    state.renderList(node, space, (i) => {
      const number = String(start + i)
      return state.repeat(' ', width - number.length) + number + delimiter + ' '
    })
  },
  listItem(state, node) {
    state.renderContent(node)
  },
  taskItem(state, node) {
    state.write(node.attrs.checked ? '[x] ' : '[ ] ')
    state.renderContent(node)
  },
  image(state, node) {
    // The alt text is kept as written; only bare brackets are escaped.
    const alt = String(node.attrs.alt ?? '').replace(/\\.|[[\]]/g, (m) => (m.length === 2 ? m : '\\' + m))
    const title = node.attrs.title ? ` "${escapeTitle(node.attrs.title)}"` : ''
    state.write(`![${alt}](${linkDestination(node.attrs.src ?? '')}${title})`)
  },
  video(state, node) {
    const title = node.attrs.title ? ` title="${encodeAttribute(node.attrs.title)}"` : ''
    state.write(`<video src="${encodeAttribute(node.attrs.src ?? '')}"${title}></video>`)
    state.closeBlock(node)
  },
  htmlBlock(state, node) {
    state.text(node.attrs.source, false)
    state.closeBlock(node)
  },
  htmlInline(state, node) {
    state.text(node.attrs.source, false)
  },
  hardBreak(state, node, parent, index) {
    for (let i = index + 1; i < parent.childCount; i++) {
      if (parent.child(i).type !== node.type) {
        state.write('\\\n')
        return
      }
    }
  },
  text(state, node) {
    if (state.inAutolink) {
      state.text(node.text!, false)
      return
    }
    // A newline in text is a soft line break. Escape what would start a
    // block at the start of the next line, too.
    node.text!.split('\n').forEach((line, i) => {
      if (i === 0) {
        state.text(line)
      } else {
        state.text('\n', false)
        state.text(state.esc(line, true), false)
      }
    })
  }
}

const serializer = new MarkdownSerializer(nodes, {
  italic: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
  bold: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  link: {
    open(state: SerializerState, mark: Mark, parent: PMNode, index: number) {
      state.inAutolink = isBareUrl(mark, parent, index)
      return state.inAutolink ? '' : '['
    },
    close(state: SerializerState, mark: Mark) {
      const bare = state.inAutolink
      state.inAutolink = undefined
      if (bare) return ''
      const title = mark.attrs.title ? ` "${escapeTitle(mark.attrs.title)}"` : ''
      return `](${linkDestination(mark.attrs.href)}${title})`
    },
    mixable: true
  },
  code: {
    open: (_state, _mark, parent, index) => backticksFor(parent.child(index), -1),
    close: (_state, _mark, parent, index) => backticksFor(parent.child(index - 1), 1),
    escape: false
  }
})

/** A document (from the editor or parseMarkdown) as GFM Markdown. */
export function serializeMarkdown(doc: PMNode): string {
  return serializer
    .serialize(doc, {
      tightLists: true,
      hardBreakNodeName: 'hardBreak',
      // `<tag` and `&entity;` in text would read back as HTML.
      escapeExtraCharacters: /<(?=[A-Za-z/!?])|&(?=#?[A-Za-z0-9]+;)/g
    } as { tightLists: boolean })
    .replace(/\s+$/, '')
}

/** Markdown in, Markdown out, through the document model. */
export function normalizeMarkdown(markdown: string): string {
  return serializeMarkdown(parseMarkdown(markdown, markdownSchema))
}
