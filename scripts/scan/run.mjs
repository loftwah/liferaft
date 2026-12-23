// Synthetic benchmark only. Never accept an archive path.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
import {
  fictionalInvoiceMbox,
  fictionalInvoicePdf
} from '../../tests/fixtures/invoice.ts'
import { CatalogStore } from '../../src/main/catalog.ts'
import { ArchiveDatabasePool } from '../../src/main/archive-db.ts'
import { ExportService } from '../../src/main/exporter.ts'
import { getArchiveRecoveryIdentity } from '../../src/shared/recovery-files.ts'
import Database from '../../src/shared/sqlite-runtime.ts'

const helper = process.argv[2]
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const invoice = fictionalInvoiceMbox()
const first = invoice.subarray(invoice.indexOf(10) + 1)
const prefix = Buffer.from(
  'From demo@example.test Sat Jan 03 00:00:00 2026\r\n'
)
const second = Buffer.from(
  'Subject: café 海\r\n\r\n>From escaped\r\n' + 'a'.repeat(130987) + '\r\n'
)
const bodies = [
  first,
  second,
  Buffer.from('bad header\n\nmissing colon\n'),
  ...Array.from({ length: 200 }, (_, i) =>
    Buffer.from(
      'Subject: Example ' +
        i +
        '\n\n' +
        'line '.repeat(16).concat('\n').repeat(256)
    )
  )
]
const bytes = Buffer.concat(bodies.flatMap((b) => [prefix, b]))
let offset = 0
const truth = bodies.map((b) => {
  offset += prefix.length
  const range = [offset, b.length]
  offset += b.length
  return range
})
const digest = hash(bytes)
const time = () => performance.now()
fs.mkdirSync('out', { recursive: true })
const dir = fs.mkdtempSync('out/scan-')
const sourcePath = dir + '/fixture.mbox'
const catalog = new CatalogStore({ baseDir: dir })
const pool = new ArchiveDatabasePool()
try {
  fs.writeFileSync(sourcePath, bytes, { mode: 0o400 })
  // Expose the internal scanner in a disposable module. Leave production untouched.
  const code = fs.readFileSync('src/utility/mbox-stream.ts', 'utf8')
  assert.equal(code.split('        streamMbox(').length, 2)
  const modulePath = dir + '/instrument.mts'
  fs.writeFileSync(
    modulePath,
    code.replace('        streamMbox(', '        (job.scan ?? streamMbox)(') +
      '\nexport {streamMbox}\n'
  )
  const {
    streamMbox,
    importMboxFile,
    MAX_INDEXED_MESSAGE_BYTES: limit
  } = await import(pathToFileURL(modulePath))
  const results = []
  function scanWith(exe, expectFailure = false) {
    return async (stream, emit, progress) => {
      const input = await stream.toArray()
      const data = Buffer.concat(input)
      const native = spawnSync(exe, [], {
        input: data,
        encoding: 'utf8',
        timeout: 5000
      })
      if (native.error || native.status !== 0) {
        if (!expectFailure) throw native.error ?? new Error('scan failed')
        return streamMbox(Readable.from(input), emit, progress)
      }
      assert.ok(!expectFailure)
      const [version, ...rows] = native.stdout.trim().split('\n')
      assert.equal(version, 'mbox/1')
      const ranges = rows.map((line) => line.split(' ').map(Number))
      if (data.length > limit)
        assert.ok(
          ranges.every(([, size]) => size <= limit),
          'oversize'
        )
      assert.deepEqual(ranges, truth)
      for (const [startOffset, size] of ranges) {
        const endOffset = startOffset + size
        await emit({
          startOffset,
          endOffset,
          buffer: data.subarray(startOffset, endOffset)
        })
        progress(endOffset)
      }
    }
  }
  if (helper) {
    const split = Buffer.from('a'.repeat(65533) + '\nFrom user\nbody')
    const probe = spawnSync(helper, [], {
      input: split,
      encoding: 'utf8',
      timeout: 5000
    })
    assert.equal(probe.stdout, 'mbox/1\n0 65534\n65544 4\n')
    assert.equal(probe.status, 0)
  }
  const modes = [['node', streamMbox]]
  if (helper) modes.push(['blood', scanWith(helper)])
  const job = (id, scan) => ({
    archiveId: id,
    archiveName: 'demo',
    sourcePath,
    dbPath: catalog.getArchiveDbPath(id),
    scan
  })
  const empty = () => {}
  for (const [name, scan] of modes) {
    const cancelled = job('cancel-' + name, scan)
    let checks = 0
    await assert.rejects(
      importMboxFile(cancelled, empty, () => ++checks > 4),
      /cancelled/
    )
    const db = new Database(cancelled.dbPath)
    try {
      assert.throws(() => getArchiveRecoveryIdentity(db), /rebuilt/)
    } finally {
      db.close()
    }
  }
  async function trial([name, scan], id) {
    const ranges = []
    const start = time()
    await scan(
      fs.createReadStream(sourcePath),
      async (m) => ranges.push([m.startOffset, m.endOffset - m.startOffset]),
      empty
    )
    const scanMs = time() - start
    assert.deepEqual(ranges, truth)
    const input = job(id, scan)
    const before = time()
    const summary = await importMboxFile(input, empty, () => false)
    const totalMs = time() - before
    assert.deepEqual(summary, {
      messageCount: bodies.length,
      attachmentCount: 1
    })
    const stamp = new Date().toISOString()
    catalog.upsertArchive({
      id,
      name: 'demo',
      sourcePath,
      dbPath: input.dbPath,
      importedAt: stamp,
      lastIndexedAt: stamp,
      status: 'ready',
      ...summary
    })
    const service = new ExportService(catalog, pool)
    const output = dir + '/' + id
    await service.exportMessageTo(id, 1, output + '.eml')
    await service.exportAttachmentTo(id, 1, output + '.pdf')
    assert.equal(hash(fs.readFileSync(output + '.eml')), hash(first))
    assert.equal(
      hash(fs.readFileSync(output + '.pdf')),
      hash(fictionalInvoicePdf())
    )
    await service.exportMessageTo(id, 2, output + '2.eml')
    assert.equal(
      hash(fs.readFileSync(output + '2.eml')),
      hash(Buffer.from(second.toString().replace('>From', 'From')))
    )
    assert.equal(hash(fs.readFileSync(sourcePath)), digest)
    results.push({ name, scanMs, totalMs })
  }
  for (let i = 0; i < 6; i++)
    for (const mode of i % 2 ? modes.toReversed() : modes)
      await trial(mode, mode[0] + i)
  for (const path of [dir + '/missing', '/usr/bin/false'])
    await trial(['fallback', scanWith(path, true)], 'fallback' + results.length)
  const maxRSSKiB = process.resourceUsage().maxRSS
  const startupMs = []
  if (helper)
    for (let i = 0; i < 10; i++) {
      const before = time()
      const run = spawnSync(helper, [], {
        input: '',
        encoding: 'utf8',
        timeout: 5000
      })
      startupMs.push(time() - before)
      assert.equal(run.stdout, 'mbox/1\n')
      assert.equal(run.status, 0)
    }
  for (const [, scan] of modes) {
    const huge = Buffer.alloc(limit + 1, 65)
    await assert.rejects(
      scan(Readable.from([huge]), async () => assert.fail(), empty),
      /oversize|64 MiB/
    )
  }
  console.log(
    JSON.stringify({
      startupMs,
      maxRSSKiB,
      bytes: bytes.length,
      records: bodies.length,
      digest,
      eml: hash(first),
      pdf: hash(fictionalInvoicePdf()),
      results
    })
  )
} finally {
  pool.closeAll()
  catalog.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
