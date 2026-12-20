import { EditorContent, useEditor } from '@tiptap/react'
import type { RevisionDetail } from '../../../shared/types'
import { contentExtensions } from '@renderer/editor/schema'
import { markdownSchema, parseMarkdown } from '@renderer/editor/markdown'
import { ImageView, VideoView } from '@renderer/editor/media-views'
import { splitBody } from '@renderer/editor/strip'
import { MediaStrip } from '@renderer/components/MediaStrip'
import { useState } from 'react'

// A snapshot or checkpoint, read-only: its title and body rendered with the
// editor's own schema and media views, so it looks the way it will after a
// restore: a read-only media strip, then the text. The parent keys this by
// revision id.
export function RevisionPreview({ revision }: { revision: RevisionDetail }): JSX.Element {
  const [{ media, text }] = useState(() => splitBody(revision.body))
  const editor = useEditor({
    extensions: contentExtensions({ image: ImageView, video: VideoView }),
    content: parseMarkdown(text, markdownSchema).toJSON(),
    editable: false,
    editorProps: {
      attributes: { class: 'entry-body entry-text', 'aria-label': 'Snapshot body', 'aria-readonly': 'true' }
    }
  })

  return (
    <>
      <h1 className="entry-title entry-text selectable text-label">
        {revision.title || <span className="text-label-3">Untitled</span>}
      </h1>
      <MediaStrip items={media} editable={false} />
      <EditorContent editor={editor} className="selectable mt-3" />
    </>
  )
}
