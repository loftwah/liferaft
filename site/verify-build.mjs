import assert from 'node:assert/strict'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'

const root = '.cloudflare/output/v1/workers/default'
const { manifest, ...config } = JSON.parse(readFileSync(root + '/worker.config.json'))
assert.deepEqual(config, {
  name: 'liferaft-loftwah', compatibilityDate: '2026-11-12',
  domains: ['liferaft.loftwah.com'], workersDev: false, previewUrls: false,
  assets: { runWorkerFirst: true }, env: { ASSETS: { type: 'assets' } }
})
assert.equal(manifest.mainModule, 'worker.js')
const assets = readdirSync('public', { recursive: true }).sort()
assert.deepEqual(readdirSync(root + '/assets', { recursive: true }).sort(), assets)
for (const file of assets) {
  const source = 'public/' + file
  if (lstatSync(source).isDirectory()) continue
  assert(lstatSync(source).isFile(), source)
  assert(readFileSync(source).equals(readFileSync(root + '/assets/' + file)), file)
}
const { default: worker } = await import('./' + root + '/bundle/worker.js')
const host = 'liferaft.loftwah.com'
const request = new Request('https://' + host + '/site.css')
const asset = new Response('asset')
assert.equal(await worker.fetch(request, { ASSETS: { fetch: r => {
  assert.equal(r, request)
  return asset
} } }), asset)
const redirect = await worker.fetch(new Request('http://' + host + '/media/test?size=1'), {})
assert.equal(redirect.status, 308)
assert.equal(redirect.headers.get('location'), 'https://' + host + '/media/test?size=1')
const denied = await worker.fetch(new Request('https://other.example/'), {})
assert.equal(denied.status, 404)
assert.equal(denied.headers.get('x-robots-tag'), 'noindex')
console.log('Site target, asset bytes, HTTPS, redirect and unknown host checks passed.')

const video = '/media/found-it-motion.mp4'
const file = readFileSync('public' + video)
assert(file.length < 2 * 1024 * 1024)
const fake = { ASSETS: { fetch(source) {
  assert.equal(source.headers.has('range'), false)
  assert.equal(source.headers.has('if-range'), false)
  return new Response(source.method === 'HEAD' ? null : file, {
    headers: { ETag: '"current"', 'Content-Type': 'video/mp4', 'Content-Length': String(file.length) }
  })
} } }
for (const [range, start, end] of [
  ['bytes=0-0', 0, 0],
  ['bytes=2048-4096', 2048, 4096],
  ['bytes=128-', 128, file.length - 1],
  ['bytes=-4096', file.length - 4096, file.length - 1],
  ['bytes=200-99999999', 200, file.length - 1]
]) {
  const result = await worker.fetch(new Request('https://' + host + video, {
    headers: { Range: range, 'If-Range': '"current"' }
  }), fake)
  assert.equal(result.status, 206)
  assert.equal(result.headers.get('content-range'), `bytes ${start}-${end}/${file.length}`)
  assert.equal(result.headers.get('accept-ranges'), 'bytes')
  assert.equal(result.headers.get('content-type'), 'video/mp4')
  assert(file.subarray(start, end + 1).equals(new Uint8Array(await result.arrayBuffer())))
}
for (const range of ['bytes=9-2', 'bytes=-0', 'bytes=' + file.length + '-']) {
  const result = await worker.fetch(new Request('https://' + host + video, { headers: { Range: range } }), fake)
  assert.equal(result.status, 416)
  assert.equal(result.headers.get('content-range'), 'bytes */' + file.length)
}
for (const headers of [{}, { Range: 'bytes=0-4,6-7' }, { Range: 'bytes=0-4', 'If-Range': '"old"' }]) {
  const result = await worker.fetch(new Request('https://' + host + video, { headers }), fake)
  assert.equal(result.status, 200)
  assert(file.equals(new Uint8Array(await result.arrayBuffer())))
}
const head = await worker.fetch(new Request('https://' + host + video, { method: 'HEAD' }), fake)
assert.equal(head.headers.get('accept-ranges'), 'bytes')
assert.equal(head.body, null)
console.log('Film seek, suffix, invalid range, HEAD and full file checks passed.')
