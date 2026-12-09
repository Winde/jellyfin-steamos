import { createReadStream, promises as fs } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
}

export interface RendererServer {
  /** `http://127.0.0.1:<port>`, without a trailing slash. */
  url: string
  close(): Promise<void>
}

/**
 * Serves the built renderer over a loopback HTTP origin. A `file://` page has
 * no origin, so an embedded YouTube player receives no `Referer` and fails with
 * error 153; an `http://127.0.0.1` origin gives the frame the referrer it needs.
 *
 * The server binds to the loopback interface on an ephemeral port and only
 * answers GET and HEAD for files inside `root`; it is not a general file server.
 */
export async function startRendererServer(root: string): Promise<RendererServer> {
  const base = resolve(root)
  const server = createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      response.end()
      return
    }
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
    } catch {
      response.writeHead(400)
      response.end()
      return
    }
    if (pathname === '/' || pathname.endsWith('/')) pathname += 'index.html'
    const file = resolve(base, `.${pathname}`)
    if (file !== base && !file.startsWith(`${base}${sep}`)) {
      response.writeHead(403)
      response.end()
      return
    }
    void fs
      .stat(file)
      .then((stat) => {
        if (!stat.isFile()) throw new Error('Not a file')
        response.writeHead(200, {
          'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': pathname.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        })
        if (request.method === 'HEAD') {
          response.end()
          return
        }
        const stream = createReadStream(file)
        stream.on('error', () => response.destroy())
        stream.pipe(response)
      })
      .catch(() => {
        if (response.headersSent) {
          response.destroy()
          return
        }
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('Not found')
      })
  })

  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolveListen()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('The renderer server did not get a loopback port.')
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.closeAllConnections()
        server.close(() => resolveClose())
      })
  }
}
