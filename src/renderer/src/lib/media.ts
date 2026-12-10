export function mediaUrl(fileName: string): string {
  return window.api.media.baseUrl + encodeURIComponent(fileName)
}

/** The Markdown an entry body stores for an imported media file. */
export function mediaMarkdown(type: 'image' | 'video', fileName: string): string {
  return type === 'video'
    ? `<video src="archive-media://${fileName}"></video>`
    : `![](archive-media://${fileName})`
}
