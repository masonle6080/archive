import { describe, expect, it } from 'vitest'
import type { Node as PMNode } from '@tiptap/pm/model'
import { markdownSchema, parseMarkdown, serializeMarkdown } from './markdown'

function roundTrip(markdown: string): string {
  return serializeMarkdown(parseMarkdown(markdown, markdownSchema))
}

/** The node type names in document order, for structure checks. */
function nodeTypes(doc: PMNode): string[] {
  const names: string[] = []
  doc.descendants((node) => {
    if (!node.isText) names.push(node.type.name)
  })
  return names
}

function markNames(doc: PMNode): string[] {
  const names = new Set<string>()
  doc.descendants((node) => {
    for (const mark of node.marks) names.add(mark.type.name)
  })
  return [...names].sort()
}

// Canonical Markdown: each one round-trips to itself exactly.
const canonical: Record<string, string> = {
  'heading 1': '# A title',
  'heading 2': '## A section',
  'heading 3': '### A subsection',
  bold: 'A **bold** word.',
  italic: 'An *italic* word.',
  strikethrough: 'A ~~struck~~ word.',
  'bullet list': '- one\n- two\n- three',
  'numbered list': '1. one\n2. two\n3. three',
  'numbered list from 3': '3. three\n4. four',
  'loose bullet list': '- one\n\n- two',
  'nested list': '- one\n  - two\n    - three\n- four',
  checklist: '- [ ] to do\n- [x] done',
  'nested checklist': '- [ ] parent\n  - [x] child',
  quote: '> A quote\n>\n> in two paragraphs.',
  'inline code': 'Run `npm test` now.',
  'code block with language': '```ts\nconst a = 1\n\nconsole.log(a)\n```',
  'code block without language': '```\nplain text\n```',
  'code block holding a fence': '````\n```\ninner\n```\n````',
  link: 'See [Apple](https://www.apple.com) today.',
  'link with title': 'See [Apple](https://www.apple.com "The site") today.',
  'bare URL': 'https://youtu.be/uyiUAagEt2E?si=Q0blfBc5MTj5YWPI',
  'bare URL with underscores': 'Watch https://example.com/a_b_c?x=1_2 later.',
  divider: 'Above\n\n---\n\nBelow',
  image: '![](archive-media://3eef33b9-61dd-4333-87ac-6293e7b3bc39.jpeg)',
  'image with alt': '![Camden! When I had covid...](archive-media://3eef33b9.jpeg)',
  'image with title': '![Alt](archive-media://a.png "A title")',
  'two images': '![](archive-media://a.jpeg)\n\n![](archive-media://b.jpeg)',
  video: '<video src="archive-media://f69cef69-4cdf-4e00-baac-2265aade474e.mov"></video>',
  'video with title': '<video src="archive-media://v.mp4" title="Goleta &quot;pier&quot;"></video>',
  'video between text':
    'Before.\n\n<video src="archive-media://v.mp4"></video>\n\nhttps://youtu.be/uyiUAagEt2E?si=Q0blfBc5MTj5YWPI',
  'soft line break': 'Diogenes vs alexander\nconforming to society (read other post on it?)',
  'hard line break': 'one\\\ntwo',
  'em dashes': 'which --- according to the calendar --- makes me',
  'escaped characters': 'a \\*not italic\\* and \\_not\\_ and 5 \\* 3 and \\[x\\]',
  'escaped line start': '\\# not a heading\n\n\\- not a list\n\n1\\. not a list',
  'escaped HTML': 'a \\<b> tag and \\&amp; entity, but <3 and & stay',
  combination: [
    '# Trip',
    '',
    'A **bold *and italic*** start with `code` and a [link](https://a.com).',
    '',
    '![](archive-media://a.jpeg)',
    '',
    '<video src="archive-media://b.mp4"></video>',
    '',
    '- [ ] pack',
    '- [x] book ~~train~~ flight',
    '',
    '> Go.',
    '',
    '---',
    '',
    '1. first',
    '2. second',
    '',
    '```js',
    'go()',
    '```'
  ].join('\n')
}

describe('Markdown round trip', () => {
  for (const [name, markdown] of Object.entries(canonical)) {
    it(`keeps ${name} exactly`, () => {
      expect(roundTrip(markdown)).toBe(markdown)
    })
  }

  it('is stable: a second round trip equals the first', () => {
    for (const markdown of Object.values(canonical).concat(Object.values(normalized).map(([from]) => from))) {
      const once = roundTrip(markdown)
      expect(roundTrip(once)).toBe(once)
    }
  })
})

// Input that is not canonical: the round trip normalizes it without changing
// the rendered content, and the result is canonical.
const normalized: Record<string, [string, string]> = {
  'star bullets': ['* one\n* two', '- one\n- two'],
  'underscore emphasis': ['__bold__ and _italic_', '**bold** and *italic*'],
  'setext heading': ['Title\n=====', '# Title'],
  'tilde fence': ['~~~py\nx\n~~~', '```py\nx\n```'],
  'indented code': ['    code', '```\ncode\n```'],
  'star divider': ['a\n\n***\n\nb', 'a\n\n---\n\nb'],
  'two-space hard break': ['one  \ntwo', 'one\\\ntwo'],
  'capital X checkbox': ['- [X] done', '- [x] done'],
  'autolink brackets': ['<https://a.com>', 'https://a.com'],
  'trailing newline': ['text\n', 'text'],
  'list after a paragraph': ['Routine:\n- one\n- two', 'Routine:\n\n- one\n- two'],
  'video after text with no blank line': [
    'Text\n<video src="archive-media://v.mp4"></video>',
    'Text\n\n<video src="archive-media://v.mp4"></video>'
  ],
  'entities in text': ['Fish &amp; chips', 'Fish & chips'],
  'adjacent lists stay apart': ['- a\n\n\n* b', '- a\n\n\n* b']
}

describe('Markdown normalization', () => {
  for (const [name, [from, to]] of Object.entries(normalized)) {
    it(`normalizes ${name}`, () => {
      expect(roundTrip(from)).toBe(to)
      expect(roundTrip(to)).toBe(to)
    })
  }
})

describe('Markdown to document', () => {
  it('reads headings by level', () => {
    const doc = parseMarkdown('# a\n\n## b\n\n### c', markdownSchema)
    const levels: number[] = []
    doc.forEach((node) => levels.push(node.attrs.level))
    expect(levels).toEqual([1, 2, 3])
  })

  it('reads marks', () => {
    const doc = parseMarkdown('**b** *i* ~~s~~ `c` [l](https://x.com)', markdownSchema)
    expect(markNames(doc)).toEqual(['bold', 'code', 'italic', 'link', 'strike'])
  })

  it('reads checklists as task items with their state', () => {
    const doc = parseMarkdown('- [ ] a\n- [x] b', markdownSchema)
    expect(nodeTypes(doc)).toEqual(['taskList', 'taskItem', 'paragraph', 'taskItem', 'paragraph'])
    const checked: boolean[] = []
    doc.firstChild!.forEach((item) => checked.push(item.attrs.checked))
    expect(checked).toEqual([false, true])
    expect(doc.textContent).toBe('ab')
  })

  it('keeps a list with some plain items as a bullet list', () => {
    const doc = parseMarkdown('- [ ] a\n- b', markdownSchema)
    expect(doc.firstChild!.type.name).toBe('bulletList')
    expect(roundTrip('- [ ] a\n- b')).toBe('- \\[ \\] a\n- b')
  })

  it('reads lists, quotes, code, and dividers', () => {
    const doc = parseMarkdown('- a\n\n1. b\n\n> c\n\n```js\nd\n```\n\n---', markdownSchema)
    expect(nodeTypes(doc)).toEqual([
      'bulletList', 'listItem', 'paragraph',
      'orderedList', 'listItem', 'paragraph',
      'blockquote', 'paragraph',
      'codeBlock',
      'horizontalRule'
    ])
    let language: string | null = null
    doc.descendants((node) => {
      if (node.type.name === 'codeBlock') language = node.attrs.language
    })
    expect(language).toBe('js')
  })

  it('reads an image as an inline image with archive-media source', () => {
    const doc = parseMarkdown('![Alt](archive-media://a.png)', markdownSchema)
    const image = doc.firstChild!.firstChild!
    expect(image.type.name).toBe('image')
    expect(image.attrs.src).toBe('archive-media://a.png')
    expect(image.attrs.alt).toBe('Alt')
  })

  it('reads a video tag as a video block, with its title', () => {
    const doc = parseMarkdown('<video src="archive-media://v.mp4" title="A &amp; B"></video>', markdownSchema)
    const video = doc.firstChild!
    expect(video.type.name).toBe('video')
    expect(video.attrs.src).toBe('archive-media://v.mp4')
    expect(video.attrs.title).toBe('A & B')
  })

  it('reads a self-closing video tag', () => {
    expect(roundTrip("<video src='archive-media://v.mp4' />")).toBe(
      '<video src="archive-media://v.mp4"></video>'
    )
  })

  it('reads a bare URL as a link', () => {
    const doc = parseMarkdown('Go to https://a.com now', markdownSchema)
    expect(markNames(doc)).toEqual(['link'])
  })

  it('reads an empty body as one empty paragraph and writes it back empty', () => {
    const doc = parseMarkdown('', markdownSchema)
    expect(nodeTypes(doc)).toEqual(['paragraph'])
    expect(serializeMarkdown(doc)).toBe('')
  })
})

describe('Adjacent lists', () => {
  it('writes two adjacent lists so they read back as two', () => {
    const item = (text: string, type = 'listItem') => ({
      type,
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
    })
    const doc = markdownSchema.nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'bulletList', content: [item('a')] },
        { type: 'taskList', content: [item('b', 'taskItem')] },
        { type: 'bulletList', content: [item('c')] },
        { type: 'orderedList', content: [item('d')] },
        { type: 'orderedList', content: [item('e')] }
      ]
    })
    const markdown = serializeMarkdown(doc)
    const back = parseMarkdown(markdown, markdownSchema)
    expect(back.childCount).toBe(5)
    expect(back.eq(doc)).toBe(true)
  })
})

describe('Other HTML', () => {
  it('keeps an HTML block as written', () => {
    const markdown = 'Before\n\n<div class="x">\n  <p>hi</p>\n</div>\n\nAfter'
    expect(roundTrip(markdown)).toBe(markdown)
    expect(nodeTypes(parseMarkdown(markdown, markdownSchema))).toContain('htmlBlock')
  })

  it('keeps inline HTML as written', () => {
    const markdown = 'Some <kbd>Cmd</kbd> and <br> text'
    expect(roundTrip(markdown)).toBe(markdown)
  })
})
