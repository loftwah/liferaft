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
