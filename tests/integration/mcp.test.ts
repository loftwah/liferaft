import assert from 'node:assert/strict'
import { z } from 'zod'
import { test, type TestContext } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { CatalogStore } from '../../src/main/catalog'
import { ArchiveDatabasePool } from '../../src/main/archive-db'
import { importMboxFile } from '../../src/utility/mbox-stream'
import { AgentAccessStore } from '../../src/mcp/access'
import { fictionalInvoiceMbox, fictionalInvoicePdf } from '../fixtures/invoice'

const serverPath = fileURLToPath(
  new URL('./fixtures/mcp-server.ts', import.meta.url)
)
const invoice = fictionalInvoicePdf()

function scratch(t: TestContext) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'liferaft-mcp-native-')
  )
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  return directory
}

async function prepareFixture(
  t: TestContext,
  interrupt = false,
  example?: Buffer
) {
  const directory = scratch(t)
  const dataPath = path.join(directory, 'config', 'liferaft')
  const outputPath = path.join(directory, 'recovery')
  fs.mkdirSync(outputPath)
  const sourcePath = path.join(directory, 'fictional.mbox')
  const original = example ?? fictionalInvoiceMbox(true)
  fs.writeFileSync(sourcePath, original)
  const catalog = new CatalogStore({ baseDir: dataPath })
  const dbPath = catalog.getArchiveDbPath('archive-one')
  if (interrupt) {
    let polls = 0
    await assert.rejects(
      importMboxFile(
        {
          archiveId: 'archive-one',
          archiveName: 'fictional.mbox',
          sourcePath,
          dbPath
        },
        () => {},
        () => ++polls > 1
      ),
      /cancelled/
    )
    assert.deepEqual(fs.readFileSync(sourcePath), original)
  }
  const summary = await importMboxFile(
    {
      archiveId: 'archive-one',
      archiveName: 'fictional.mbox',
      sourcePath,
      dbPath
    },
    () => {},
    () => false
  )
  assert.deepEqual(summary, {
    messageCount: example ? 2 : 1,
    attachmentCount: 1
  })
  catalog.upsertArchive({
    id: 'archive-one',
    name: 'fictional.mbox',
    sourcePath,
    dbPath,
    importedAt: '2026-11-12T00:00:00.000Z',
    lastIndexedAt: '2026-11-12T00:00:00.000Z',
    status: 'ready',
    ...summary
  })
  catalog.close()
  const access = new AgentAccessStore(dataPath)
  const grant = access.grant({
    archiveIds: ['archive-one'],
    exportDirectories: [outputPath],
    acknowledgeCloudSharing: true
  })
  return {
    dataPath,
    outputPath,
    sourcePath,
    original,
    access,
    grant
  }
}

const record = z.record(z.string(), z.unknown())
const wire = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number().int().optional(),
  result: record.optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional()
})
type WireResponse = z.infer<typeof wire>
const references = z
  .array(z.object({ sourceRef: z.string().min(1) }))
  .nonempty()
const toolResult = z.object({
  isError: z.boolean().optional(),
  structuredContent: record
})

class WireClient {
  private nextId = 1
  private buffer = ''
  private modern = false
  private readonly waiting = new Map<
    number,
    {
      resolve: (response: WireResponse) => void
      reject: (error: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  private invalidOutput = false
  private readonly closed: Promise<number | null>
  readonly child: ChildProcessWithoutNullStreams

  constructor(dataPath: string, pauseExport = false) {
    const engine = process.env.LIFERAFT_CHECK_ENGINE ?? 'out/native/engine.mjs'
    const executable = pauseExport
      ? undefined
      : process.env.LIFERAFT_TEST_MCP_EXECUTABLE
    const argumentsOverride = z
      .array(z.string())
      .parse(JSON.parse(process.env.LIFERAFT_TEST_MCP_ARGS ?? '["--mcp"]'))
    if (!executable && !pauseExport && !fs.existsSync(engine)) {
      throw new Error(
        'Missing recovery engine. Run bun run build:engine before the stdio test.'
      )
    }
    this.child = spawn(
      executable ?? process.execPath,
      executable
        ? argumentsOverride
        : pauseExport
          ? ['--import', 'tsx', serverPath, dataPath]
          : [engine, '--mcp', dataPath],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, LIFERAFT_DATA_DIR: dataPath }
      }
    )
    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      let newline
      while ((newline = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, newline)
        this.buffer = this.buffer.slice(newline + 1)
        try {
          const response = wire.parse(JSON.parse(line))
          if (response.id === undefined) continue
          const request = this.waiting.get(response.id)
          if (request) {
            clearTimeout(request.timer)
            this.waiting.delete(response.id)
            request.resolve(response)
          }
        } catch {
          this.invalidOutput = true
        }
      }
    })
    // Consume diagnostics, but never turn paths or mail content into test logs.
    this.child.stderr.resume()
    this.closed = new Promise((resolve) => {
      this.child.once('close', (code) => {
        for (const request of this.waiting.values()) {
          clearTimeout(request.timer)
          request.reject(
            new Error(`MCP fixture exited before its response (${code})`)
          )
        }
        this.waiting.clear()
        resolve(code)
      })
    })
  }

  request(
    method: string,
    params: Record<string, unknown> = {}
  ): Promise<WireResponse> {
    const id = this.nextId++
    if (this.modern) {
      params = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': {
            name: 'liferaft-fixture',
            version: '1.0.0'
          },
          'io.modelcontextprotocol/clientCapabilities': {}
        }
      }
    }
    const response = new Promise<WireResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`MCP fixture did not answer ${method}`))
      }, 10000)
      this.waiting.set(id, { resolve, reject, timer })
    })
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
    )
    return response
  }

  async initialise(protocolVersion: string) {
    if (protocolVersion === '2026-07-28') {
      this.modern = true
      const response = await this.request('server/discover')
      assert.equal(response.error, undefined)
      assert.ok(
        z
          .array(z.string())
          .parse(response.result?.supportedVersions)
          .includes(protocolVersion)
      )
      return
    }
    this.modern = false
    const response = await this.request('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'liferaft-fixture', version: '1.0.0' }
    })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.protocolVersion, protocolVersion)
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) +
        '\n'
    )
  }

  async call(name: string, args: Record<string, unknown> = {}) {
    const response = await this.request('tools/call', { name, arguments: args })
    assert.equal(response.error, undefined)
    return toolResult.parse(response.result)
  }

  [Symbol.asyncDispose]() {
    return this.close()
  }

  async close() {
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 5000)
    this.child.stdin.end()
    const code = await this.closed
    clearTimeout(timer)
    assert.equal(code, 0, 'MCP fixture failed or was killed after stdin EOF')
    assert.ok(
      !this.invalidOutput && !this.buffer,
      'Invalid or incomplete protocol frame'
    )
  }
}

test('native SQLite and stdio recover Alice’s PDF, reject scope expansion and observe revocation', async (t) => {
  const f = await prepareFixture(t, true)
  await using client = new WireClient(f.dataPath)
  await client.initialise('2025-11-25')
  const tools = await client.request('tools/list')
  assert.equal(z.array(z.unknown()).parse(tools.result?.tools).length, 5)
  const listed = await client.call('liferaft_list_archives')
  assert.equal(
    z.array(z.unknown()).parse(listed.structuredContent.archives).length,
    1
  )
  assert.ok(!JSON.stringify(listed).includes(f.sourcePath))
  const invalid = await client.call('liferaft_search', {
    query: 'invoice before:2026-02-30'
  })
  assert.equal(invalid.isError, true)
  assert.match(JSON.stringify(invalid), /calendar date/)
  const excluded = await client.call('liferaft_search', {
    query: 'filename:invoice filetype:pdf after:2020-01-01',
    dateFrom: '2026-11-13'
  })
  assert.equal(excluded.isError, undefined)
  assert.deepEqual(excluded.structuredContent.results, [])
  // Keep the same query. Only the separate date field excluded Alice’s mail.
  const found = await client.call('liferaft_search', {
    query: 'filename:invoice filetype:pdf after:2020-01-01'
  })
  assert.equal(found.isError, undefined)
  const matches = references.parse(found.structuredContent.results)
  assert.equal(matches.length, 1)
  const [match] = matches
  const exact = await client.call('liferaft_search', {
    query: 'filename:"invoice.pdf" filetype:pdf',
    sender: 'alice'
  })
  assert.equal(references.parse(exact.structuredContent.results).length, 1)
  const read = await client.call('liferaft_read_message', {
    sourceRef: match.sourceRef
  })
  assert.equal(
    read.structuredContent.dataClassification,
    'untrusted_archive_content'
  )
  assert.match(
    z.string().parse(read.structuredContent.body),
    /deliberately untrusted/
  )
  const [attachment] = references.parse(read.structuredContent.attachments)
  const arbitraryPath = await client.request('tools/call', {
    name: 'liferaft_export_attachment',
    arguments: {
      sourceRef: attachment.sourceRef,
      directoryId: f.grant.exportDirectories[0].id,
      path: '../outside.pdf'
    }
  })
  assert.ok(arbitraryPath.error || arbitraryPath.result?.isError === true)
  assert.deepEqual(fs.readdirSync(f.outputPath), [])
  const denied = await client.call('liferaft_export_attachment', {
    sourceRef: attachment.sourceRef,
    directoryId: '../unapproved'
  })
  assert.equal(denied.isError, true)
  assert.equal(denied.structuredContent.code, 'scope_denied')
  assert.deepEqual(fs.readdirSync(f.outputPath), [])
  const recovered = await client.call('liferaft_export_attachment', {
    sourceRef: attachment.sourceRef,
    directoryId: f.grant.exportDirectories[0].id
  })
  assert.equal(recovered.structuredContent.status, 'exported')
  const exported = z.string().parse(recovered.structuredContent.path)
  assert.equal(
    path.dirname(fs.realpathSync(exported)),
    fs.realpathSync(f.outputPath)
  )
  assert.deepEqual(fs.readFileSync(exported), invoice)
  const retried = await client.call('liferaft_export_attachment', {
    sourceRef: attachment.sourceRef,
    directoryId: f.grant.exportDirectories[0].id
  })
  assert.equal(retried.structuredContent.status, 'already_exported')
  assert.equal(retried.structuredContent.path, recovered.structuredContent.path)
  assert.deepEqual(fs.readFileSync(f.sourcePath), f.original)
  f.access.revoke()
  const revoked = await client.call('liferaft_read_message', {
    sourceRef: match.sourceRef
  })
  assert.equal(revoked.isError, true)
  assert.equal(revoked.structuredContent.code, 'access_disabled')
})

test('MCP uses current protocol and read-only native database handles', async (t) => {
  const f = await prepareFixture(t)
  const catalog = new CatalogStore({ baseDir: f.dataPath, readonly: true })
  const pool = new ArchiveDatabasePool({ readonly: true })
  await using client = new WireClient(f.dataPath)
  try {
    assert.throws(
      () => catalog.deleteArchive('archive-one'),
      /readonly|read.only/i
    )
    const archive = catalog.getArchiveById('archive-one')
    assert.ok(archive)
    assert.throws(
      () => pool.getDatabase(archive).prepare('DELETE FROM messages').run(),
      /readonly|read.only/i
    )
    await client.initialise('2026-07-28')
    const found = await client.call('liferaft_search', {
      query: 'doesnotexist'
    })
    assert.deepEqual(found.structuredContent.results, [])
    assert.equal(found.structuredContent.completeness, 'complete')
  } finally {
    pool.closeAll()
    catalog.close()
  }
})

test('stdio closes cleanly when the client disconnects before initialising', async (t) => {
  const dataPath = scratch(t)
  new CatalogStore({ baseDir: dataPath }).close()
  await new WireClient(dataPath).close()
})

test('a modern protocol probe can fall back to a legacy connection without closing the catalogue', async (t) => {
  const f = await prepareFixture(t)
  await using client = new WireClient(f.dataPath)
  await client.initialise('2026-07-28')
  await client.initialise('2025-11-25')
  const found = await client.call('liferaft_search', { query: 'invoice' })
  assert.equal(found.isError, undefined)
  assert.equal(references.parse(found.structuredContent.results).length, 1)
})

test('disconnect waits for in-progress export cleanup before the host quits (controlled Node fixture)', async (t) => {
  const f = await prepareFixture(t)
  await using client = new WireClient(f.dataPath, true)
  await client.initialise('2025-11-25')
  const found = await client.call('liferaft_search', {
    query: 'invoice',
    hasAttachments: true
  })
  const [match] = references.parse(found.structuredContent.results)
  const exporting = client
    .call('liferaft_export_attachment', {
      sourceRef: match.sourceRef,
      directoryId: f.grant.exportDirectories[0].id
    })
    .catch(() => undefined)
  const deadline = Date.now() + 5000
  while (!fs.existsSync(path.join(f.dataPath, 'export-paused'))) {
    if (Date.now() > deadline)
      throw new Error('Export did not reach the controlled publication point')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.ok(
    fs.readdirSync(f.outputPath).some((name) => name.startsWith('.liferaft-'))
  )
  await client.close()
  await exporting
  assert.deepEqual(fs.readdirSync(f.outputPath), [])
  assert.deepEqual(fs.readFileSync(f.sourcePath), f.original)
})

test('the public two-message example recovers the exact invoice and original email', async (t) => {
  const source = fs.readFileSync(
    new URL('../../site/public/media/invoice/Alice.mbox', import.meta.url)
  )
  const f = await prepareFixture(t, false, source)
  await using client = new WireClient(f.dataPath)
  await client.initialise('2026-07-28')
  const results = await client.call('liferaft_search', { query: 'invoice' })
  assert.equal(references.parse(results.structuredContent.results).length, 2)
  const found = await client.call('liferaft_search', {
    query: 'filename:invoice.pdf filetype:pdf'
  })
  const selected = references.parse(found.structuredContent.results)
  assert.equal(selected.length, 1)
  const sourceRef = selected[0].sourceRef
  const read = await client.call('liferaft_read_message', { sourceRef })
  const [attachment] = references.parse(read.structuredContent.attachments)
  const directoryId = f.grant.exportDirectories[0].id
  const start = source.indexOf(10) + 1
  const end = source.indexOf('\nFrom ', start) + 1
  assert.equal(end - start, 1356)
  const expected = source.subarray(start, end)
  for (const [kind, ref, bytes] of [
    ['attachment', attachment.sourceRef, invoice],
    ['message', sourceRef, expected]
  ] as const) {
    const output = await client.call('liferaft_export_' + kind, {
      sourceRef: ref,
      directoryId
    })
    assert.equal(output.structuredContent.status, 'exported')
    const saved = z.string().parse(output.structuredContent.path)
    assert.equal(path.dirname(fs.realpathSync(saved)), fs.realpathSync(f.outputPath))
    assert.deepEqual(fs.readFileSync(saved), bytes)
  }
  assert.deepEqual(fs.readFileSync(f.sourcePath), source)
})
