import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { mediaUrl } from './media'

// Bodies name media as `archive-media://<file>`. Map each one to the loopback
// media server URL before sanitizing, and give videos their controls.
function withMediaUrls(html: string): string {
  return html
    .replace(/archive-media:\/\/([^\s"'()<>]+)/g, (_match, name: string) => mediaUrl(name))
    .replace(/<video(?![^>]*\bcontrols\b)/g, '<video controls preload="metadata"')
}

export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false }) as string
  return DOMPurify.sanitize(withMediaUrls(html))
}
