// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { contentExtensions } from './schema'
import { parseMarkdown, serializeMarkdown } from './markdown'
import { joinBody, moveMedia, splitBody } from './strip'

// The real TipTap editor, in a DOM: loading Markdown into it and reading it
// back changes nothing, and the Markdown input rules make the right nodes.

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

function load(markdown: string): Editor {
  editor = new Editor({ extensions: contentExtensions() })
  editor.commands.setContent(parseMarkdown(markdown, editor.schema).toJSON())
  return editor
}

/** Types text the way a keyboard does, so input rules run. */
function type(ed: Editor, text: string): void {
  for (const char of text) {
    const { from, to } = ed.state.selection
    const handled = ed.view.someProp('handleTextInput', (f) =>
      f(ed.view, from, to, char, () => ed.state.tr.insertText(char, from, to))
    )
    if (!handled) ed.view.dispatch(ed.state.tr.insertText(char, from, to))
  }
}

const BODY = [
  '# Trip',
  '',
  'A **bold *and italic*** start with `code`, ~~a strike~~, and a [link](https://a.com).',
  'A second line https://youtu.be/x?si=a_b',
  '',
  '![Alt](archive-media://a.jpeg)',
  '',
  '<video src="archive-media://b.mp4" title="Pier"></video>',
  '',
  '- [ ] pack',
  '- [x] book',
  '',
  '> Go.',
  '',
  '---',
  '',
  '1. first',
  '2. second',
  '',
  '- loose',
  '',
  '- list',
  '',
  '```js',
  'go()',
  '```'
].join('\n')

describe('Editor round trip', () => {
  it('reads back the Markdown it was given', () => {
    const ed = load(BODY)
    expect(serializeMarkdown(ed.state.doc)).toBe(BODY)
  })

  it('reads back an empty body as empty', () => {
    expect(serializeMarkdown(load('').state.doc)).toBe('')
  })
})

describe('Media strip load', () => {
  // The save hook compares the body it would write with the body as loaded
  // (strip block + the editor's text). Loading must not change the text, so
  // an unedited entry writes nothing, even with media below the top.
  it('reads back the text part unchanged, so an unedited entry writes nothing', () => {
    const body = ['Video below.', '', '<video src="archive-media://v.mp4"></video>', '', BODY].join('\n')
    const { media, text } = splitBody(body)
    const ed = load(text)

    const loaded = joinBody(media, serializeMarkdown(ed.state.doc))

    expect(serializeMarkdown(ed.state.doc)).toBe(text)
    expect(loaded).toBe(joinBody(media, text))
    // A strip edit changes the body to write.
    expect(joinBody(moveMedia(media, 2, 0), serializeMarkdown(ed.state.doc))).not.toBe(loaded)
  })
})

describe('Markdown input rules', () => {
  it('makes a heading from "# "', () => {
    const ed = load('')
    type(ed, '# Hi')
    expect(serializeMarkdown(ed.state.doc)).toBe('# Hi')
  })

  it('makes bold from **text**', () => {
    const ed = load('')
    type(ed, 'a **b** c')
    expect(serializeMarkdown(ed.state.doc)).toBe('a **b** c')
  })

  it('makes a checklist from "- [ ] "', () => {
    const ed = load('')
    type(ed, '- [ ] milk')
    expect(ed.state.doc.firstChild!.type.name).toBe('taskList')
    expect(serializeMarkdown(ed.state.doc)).toBe('- [ ] milk')
  })

  it('makes a checked item from "- [x] "', () => {
    const ed = load('')
    type(ed, '- [x] done')
    expect(serializeMarkdown(ed.state.doc)).toBe('- [x] done')
  })

  it('makes a checklist from "[ ] " outside a list', () => {
    const ed = load('')
    type(ed, '[ ] eggs')
    expect(serializeMarkdown(ed.state.doc)).toBe('- [ ] eggs')
  })
})

describe('Checklist rule inside a list', () => {
  it('turns only the item being typed into a checklist item', () => {
    const ed = load('- one\n- two')
    // The cursor goes to the end of "two"; a new item follows.
    let end = 0
    ed.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'two') end = pos + 3
    })
    ed.commands.setTextSelection(end)
    ed.commands.splitListItem('listItem')
    type(ed, '[ ] three')
    expect(serializeMarkdown(ed.state.doc)).toBe('- one\n- two\n\n* [ ] three')
  })
})
