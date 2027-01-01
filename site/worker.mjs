const origin = 'https://liferaft.loftwah.com'

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.origin !== origin) {
      if (url.hostname === 'liferaft.loftwah.com' && url.protocol === 'http:') {
        return Response.redirect(origin + url.pathname + url.search, 308)
      }
      return new Response('Not found', {
        status: 404,
        headers: { 'X-Robots-Tag': 'noindex' }
      })
    }
    if (url.pathname === '/media/found-it-motion.mp4' && ['GET', 'HEAD'].includes(request.method)) {
      return film(request, env.ASSETS)
    }
    return env.ASSETS.fetch(request)
  }
}

// Chrome needs a byte range response to seek. Only buffer this small, fixed clip.
async function film(request, assets) {
  const source = new Request(request)
  source.headers.delete('Range')
  source.headers.delete('If-Range')
  const response = await assets.fetch(source)
  if (response.status !== 200) return response
  const headers = new Headers(response.headers)
  headers.set('Accept-Ranges', 'bytes')
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('Range') ?? '')
  const validator = request.headers.get('If-Range')
  if (request.method === 'HEAD' || !range || !(range[1] || range[2]) ||
      (validator && (!validator.startsWith('"') || validator !== headers.get('ETag')))) {
    return new Response(response.body, { headers })
  }

  const bytes = await response.arrayBuffer()
  const size = bytes.byteLength
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  headers.delete('Content-Length')
  headers.delete('Content-Encoding')
  if (start > end) {
    headers.set('Content-Range', 'bytes */' + size)
    return new Response(null, { status: 416, headers })
  }

  headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  return new Response(bytes.slice(start, end + 1), { status: 206, headers })
}
