import { createServer } from 'http'
import { randomUUID } from 'crypto'
import type { AddressInfo } from 'net'
import type { MediaLibrary } from './media'

// Serves the media library over loopback HTTP. Chromium's media player cannot
// stream or seek over a custom scheme (electron/electron#38749): it treats the
// end of each capped 206 body as the end of the file, and rejects the response
// to a seek's range request. Over http:// the same responses play and seek.
//
// The server listens on 127.0.0.1 only, and every URL starts with a secret
// path that changes each launch, so other local programs cannot guess URLs.
//
//   /<secret>/<file>          the media file, with Range support
//   /<secret>/thumbs/<file>   its strip thumbnail (made on first request)

export interface MediaServer {
  /**
   * `http://127.0.0.1:<port>/<secret>/`; append an encoded file name, or
   * `thumbs/` and an encoded file name for its thumbnail.
   */
  readonly baseUrl: string
  close(): Promise<void>
}

export async function startMediaServer(
  library: Pick<MediaLibrary, 'serve' | 'serveThumbnail'>
): Promise<MediaServer> {
  const secret = randomUUID()

  const server = createServer(async (req, res) => {
    const [, prefix, ...path] = (req.url ?? '').split('/')
    const isThumb = path.length === 2 && path[0] === 'thumbs'
    if (prefix !== secret || !(path.length === 1 || isThumb) || !path[path.length - 1]) {
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }

    let response: Response
    if (isThumb) {
      let name: string
      try {
        name = decodeURIComponent(path[1])
      } catch {
        res.writeHead(404).end()
        return
      }
      response = await library.serveThumbnail(name)
    } else {
      const range = req.headers.range
      response = library.serve(new Request(`media://${path[0]}`, { headers: range ? { range } : {} }))
    }
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    res.end(Buffer.from(await response.arrayBuffer()))
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo

  return {
    baseUrl: `http://127.0.0.1:${port}/${secret}/`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
