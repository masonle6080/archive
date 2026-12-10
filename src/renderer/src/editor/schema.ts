import { Extension, InputRule, Node, mergeAttributes, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Strike from '@tiptap/extension-strike'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TextSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'

// The document model of an entry body. Every node and mark here has a
// Markdown form (see markdown.ts), so the body stays GFM on disk. The same
// list builds the editor and the schema the round-trip tests use, so the two
// cannot drift apart. Nothing here touches the DOM at import time.

/**
 * A video: `<video src="archive-media://<file>"></video>` in Markdown. The
 * `src` keeps the archive-media:// form; the editor maps it to the media
 * server only for display (see media-views.ts).
 */
export const Video = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: null },
      title: { default: null }
    }
  },

  parseHTML() {
    return [{ tag: 'video[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes(HTMLAttributes)]
  }
})

/**
 * An HTML block other than a video, kept exactly as written. The editor shows
 * its source; nothing in it is rendered.
 */
export const HtmlBlock = Node.create({
  name: 'htmlBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return { source: { default: '', rendered: false } }
  },

  parseHTML() {
    return [
      {
        tag: 'pre[data-html-block]',
        priority: 60,
        getAttrs: (element) => ({ source: (element as HTMLElement).textContent ?? '' })
      }
    ]
  },

  renderHTML({ node }) {
    return ['pre', { 'data-html-block': '', class: 'html-source' }, node.attrs.source]
  }
})

/** Inline HTML (for example `<kbd>`), kept exactly as written. */
export const HtmlInline = Node.create({
  name: 'htmlInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return { source: { default: '', rendered: false } }
  },

  parseHTML() {
    return [
      {
        tag: 'code[data-html-inline]',
        priority: 60,
        getAttrs: (element) => ({ source: (element as HTMLElement).textContent ?? '' })
      }
    ]
  },

  renderHTML({ node }) {
    return ['code', { 'data-html-inline': '', class: 'html-source' }, node.attrs.source]
  }
})

/**
 * Lists remember whether they were tight (no blank lines between items) in
 * Markdown, so a loose list is written back loose. New lists are tight.
 */
const ListSpacing = Extension.create({
  name: 'listSpacing',
  addGlobalAttributes() {
    return [
      {
        types: ['bulletList', 'orderedList', 'taskList'],
        attributes: { tight: { default: true, rendered: false, keepOnSplit: true } }
      }
    ]
  }
})

/** Strike on Cmd+Shift+X. Cmd+Shift+S belongs to Create Checkpoint. */
const StrikeShortcut = Strike.extend({
  addKeyboardShortcuts() {
    return { 'Mod-Shift-x': () => this.editor.commands.toggleStrike() }
  }
})

/**
 * `- [ ] ` and `- [x] `: typing a checkbox at the start of a bullet item turns
 * the item into a checklist item. (TaskItem's own rule covers `[ ] ` typed
 * outside a list.)
 */
const ChecklistInBulletList = Extension.create({
  name: 'checklistInBulletList',
  priority: 200,
  addInputRules() {
    return [
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.depth < 3 || $from.index(-1) !== 0) return null
          const item = $from.node(-1)
          const list = $from.node(-2)
          if (item.type.name !== 'listItem' || list.type.name !== 'bulletList') return null
          const { schema } = state
          const tr = state.tr
          tr.delete(range.from, range.to)
          // The same item, typed again as a checklist item; the items around
          // it stay in bullet lists before and after.
          const $item = tr.doc.resolve(tr.mapping.map(range.from))
          const listNode = $item.node(-2)
          const index = $item.index(-2)
          const listStart = $item.before(-2)
          const items: PMNode[] = []
          listNode.forEach((child) => items.push(child))
          const before = items.slice(0, index)
          const after = items.slice(index + 1)
          const taskItem = schema.nodes.taskItem.create(
            { checked: match[1].toLowerCase() === 'x' },
            items[index].content
          )
          const replacement: PMNode[] = []
          if (before.length) replacement.push(listNode.type.create(listNode.attrs, before))
          replacement.push(schema.nodes.taskList.create(null, taskItem))
          if (after.length) replacement.push(listNode.type.create(listNode.attrs, after))
          tr.replaceWith(listStart, listStart + listNode.nodeSize, replacement)
          const cursor = listStart + (before.length ? replacement[0].nodeSize : 0) + 3
          tr.setSelection(TextSelection.create(tr.doc, cursor))
          return undefined
        }
      })
    ]
  }
})

/** The image node: inline, so images sit in paragraphs as Markdown has them. */
export const InlineImage = Image.configure({ inline: true, allowBase64: false })

/**
 * The extensions that define the body's schema, input rules, and shortcuts.
 * The editor passes node-view versions of the media nodes (media-views.ts);
 * they must not change the schema.
 */
export function contentExtensions(views: { image?: AnyExtension; video?: AnyExtension } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      // Markdown has no underline.
      underline: false,
      strike: false,
      // All six levels parse, so no heading is lost; the UI offers H1–H3.
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        HTMLAttributes: { target: null, rel: null }
      }
    }),
    StrikeShortcut,
    TaskList,
    TaskItem.configure({ nested: true }),
    ChecklistInBulletList,
    views.image ?? InlineImage,
    views.video ?? Video,
    HtmlBlock,
    HtmlInline,
    ListSpacing
  ]
}
