import type { ImportedMedia } from '../../../shared/types'
import { InlineImage, Video } from './schema'
import { mediaUrl } from '../lib/media'
import type { StripItem } from './strip'

// Display for media nodes. The document keeps `archive-media://<file>`; only
// the node views on screen use the loopback media server URL, so copy, paste,
// and the stored Markdown never see a server URL.

const SCHEME = 'archive-media://'

/** The URL to show a media `src` with: archive-media:// maps to the media server. */
export function displaySrc(src: string | null): string {
  if (!src) return ''
  return src.startsWith(SCHEME) ? mediaUrl(decodeURIComponent(src.slice(SCHEME.length))) : src
}

/** The image node, shown through the media server. */
export const ImageView = InlineImage.extend({
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement('img')
      img.className = 'entry-image'
      img.draggable = true
      const apply = (attrs: Record<string, string | null>): void => {
        img.src = displaySrc(attrs.src)
        img.alt = attrs.alt ?? ''
        if (attrs.title) img.title = attrs.title
        else img.removeAttribute('title')
      }
      apply(node.attrs)
      return {
        dom: img,
        update: (next) => {
          if (next.type.name !== 'image') return false
          apply(next.attrs)
          return true
        }
      }
    }
  }
})

/** The video node: a player that plays and seeks over the media server. */
export const VideoView = Video.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div')
      dom.className = 'entry-video'
      dom.contentEditable = 'false'
      const video = document.createElement('video')
      video.controls = true
      video.preload = 'metadata'
      video.playsInline = true
      dom.appendChild(video)
      const apply = (attrs: Record<string, string | null>): void => {
        const src = displaySrc(attrs.src)
        if (video.getAttribute('src') !== src) video.src = src
        if (attrs.title) video.title = attrs.title
        else video.removeAttribute('title')
      }
      apply(node.attrs)
      return {
        dom,
        update: (next) => {
          if (next.type.name !== 'video') return false
          apply(next.attrs)
          return true
        },
        // Clicks on the player's controls belong to the player, not to the
        // editor's selection. Dragging still moves the node.
        stopEvent: (event) => event.target === video && event.type !== 'dragstart',
        ignoreMutation: () => true,
        selectNode: () => dom.classList.add('is-selected'),
        deselectNode: () => dom.classList.remove('is-selected')
      }
    }
  }
})

/** The strip item for an imported media file. */
export function stripItemFor(media: ImportedMedia): StripItem {
  return { kind: media.type, src: SCHEME + media.fileName, alt: null, title: null }
}

const MEDIA_EXTENSIONS = /\.(jpe?g|png|gif|webp|heic|avif|mp4|mov|webm|m4v)$/i
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v'
}

/** The image and video files in a drop or paste. */
export function mediaFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => MEDIA_EXTENSIONS.test(f.name) || f.type in MIME_EXTENSIONS)
}

/**
 * Imports one file through the media library (remux, UUID name). A file with
 * a path on disk imports from there; pasted data goes through a temp file.
 */
export async function importFile(file: File): Promise<ImportedMedia> {
  const path = window.api.media.getPathForFile(file)
  if (path) return window.api.media.import(path)
  const name = MEDIA_EXTENSIONS.test(file.name) ? file.name : `pasted${MIME_EXTENSIONS[file.type] ?? ''}`
  return window.api.media.importData(name, new Uint8Array(await file.arrayBuffer()))
}

/** Imports the files in order, skipping any that fail; resolves to their strip items. */
export async function importFiles(files: File[]): Promise<StripItem[]> {
  const items: StripItem[] = []
  for (const file of files) {
    try {
      items.push(stripItemFor(await importFile(file)))
    } catch (error) {
      console.error('[media] import failed', file.name, error)
    }
  }
  return items
}

/** Imports files chosen in the Open panel; resolves to their strip items. */
export async function importPaths(paths: string[]): Promise<StripItem[]> {
  const items: StripItem[] = []
  for (const path of paths) {
    try {
      items.push(stripItemFor(await window.api.media.import(path)))
    } catch (error) {
      console.error('[media] import failed', path, error)
    }
  }
  return items
}
