export function mediaUrl(fileName: string): string {
  return window.api.media.baseUrl + encodeURIComponent(fileName)
}

/** The strip thumbnail of a media file (made on the first request). */
export function thumbnailUrl(fileName: string): string {
  return window.api.media.baseUrl + 'thumbs/' + encodeURIComponent(fileName)
}
