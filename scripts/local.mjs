import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

const root = await realpath(new URL('../public/', import.meta.url))
const port = Number(process.env.PORT || 4188)
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp',
  '.avif': 'image/avif', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm'
}

async function staticFile(req, res, name) {
  if (name === '/' || name === '/bestellen') name = '/index.html'
  if (name === '/studio' || name === '/studio/') name = '/studio/index.html'
  if (name === '/bestellen/') {
    res.writeHead(302, { Location: '/bestellen' })
    return res.end()
  }
  const type = types[extname(name).toLowerCase()]
  if (!type || !/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) {
    res.writeHead(404)
    return res.end()
  }
  const file = await realpath(join(root, name))
  if (!file.startsWith(root + sep)) {
    res.writeHead(404)
    return res.end()
  }
  const info = await stat(file)
  if (!info.isFile()) {
    res.writeHead(404)
    return res.end()
  }
  const { size } = info
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
  let start = 0
  let end = size - 1
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (range?.[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(end, Number(range[2]))
    } else if (range?.[2]) start = Math.max(0, size - Number(range[2]))
    else start = size
    if (start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      return res.end()
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
  }
  headers['Content-Length'] = end - start + 1
  res.writeHead(req.headers.range ? 206 : 200, headers)
  if (req.method === 'HEAD' || !size) return res.end()
  await pipeline(createReadStream(file, { start, end }), res)
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  try {
    const { pathname } = new URL(req.url, 'http://127.0.0.1')
    if (['request','pay'].includes(process.env.ROOK_CHECKOUT)) {
      if (pathname === '/checkout-mode.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
        return res.end("window.rookCheckoutMode = '"+process.env.ROOK_CHECKOUT+"'")
      }
      if (pathname === '/api/ideal-ready' && process.env.ROOK_LOCAL_PANEL === '1' &&
          process.env.ROOK_PAY_MODE === 'mollie-test' && req.method === 'GET') {
        let ready = false
        try {
          const response = await fetch('http://127.0.0.1:4497/ready', {
            redirect:'error', signal:AbortSignal.timeout(7000)
          })
          ready = response.ok && (await response.json()).ready === true
        } catch { /* Paneel of tunnel is nog niet bereikbaar. */ }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ready}))
      }
      if (pathname === '/api/commerce') {
        const { default: commerce } = await import('../api/commerce.mjs')
        return await commerce(req, res)
      }
    }
    // Strictly offline preview. Never import the real studio handler here.
    if (pathname === '/api/studio') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ configured: false, loggedIn: false }))
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' })
      return res.end()
    }
    await staticFile(req, res, pathname)
  } catch (error) {
    if (res.headersSent) return res.destroy()
    res.writeHead(error.code === 'ENOENT' ? 404 : 400)
    res.end()
  }
})
server.listen(port, '127.0.0.1', () => {
  console.log('rookgoed. op http://127.0.0.1:' + server.address().port)
})
