import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { CatalogStore } from '../../src/main/catalog'
import type {
  SearchResultRow,
  MessagePreview
} from '../../src/shared/contracts'
import { fictionalInvoiceMbox, fictionalInvoicePdf } from '../fixtures/invoice'

type Archive = { id: string; status: string; needsReindex: boolean }
type Response<T> = { result?: T; error?: string }
const enginePath =
  process.env.LIFERAFT_TEST_ENGINE ??
  process.env.LIFERAFT_CHECK_ENGINE ??
  'out/native/engine.mjs'

test(
  'native pipe keeps catalogue identities and recovers exact bytes with a passive HTML preview',
  { timeout: 8000 },
  async () => {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'liferaft-native-pipe-')
    )
    const data = path.join(dir, 'catalogue')
    const source = path.join(dir, 'fictional.mbox')
    const invalid = path.join(dir, 'wrong.png')
    const destination = path.join(dir, 'invoice.pdf')
    const html = Buffer.from(
      [
        'From test@example.test Thu Nov 12 00:00:00 2026',
        'Subject: HTML-only order',
        'From: Test <test_one%tag@example.test>',
        'To: Bob <bob@example.test>',
        'Date: Thu, 12 Nov 2026 00:00:00 +0000',
        'Content-Type: text/html; charset=utf-8',
        '',
        '<p>Fictional kelp delivery. Invoice reminder.</p><script>NeverRender</script><img src="https://example.test/pixel">',
        ''
      ].join('\r\n')
    )
    const invoice = fictionalInvoiceMbox()
    const textAttachments = [
      [
        'notes; April.txt',
        'filename="notes; April.txt"',
        'Expected=20bytes',
        'Expected bytes'
      ],
      [
        'Mélanie.txt',
        "filename*0*=UTF-8''M%C3%A9; filename*1*=lanie.txt",
        'First line\r\n',
        'First line\r\n'
      ],
      ['empty.txt', "filename*=UTF-8''empty.txt", '', '']
    ] as const
    const escapedInvoice = Buffer.from(
      invoice
        .toString()
        .replace(
          'This is fictional test mail.',
          `This is fictional test mail.\r\n${'x'.repeat(256 * 1024 + 13)}\r\n>From the accounts desk`
        )
        .replace(
          '--mcp-integration--',
          textAttachments
            .flatMap(([, filenameParameter, encoded]) => [
              '--mcp-integration',
              'Content-Type: text/plain',
              `Content-Disposition: attachment; ${filenameParameter}`,
              'Content-Transfer-Encoding: quoted-printable',
              '',
              encoded
            ])
            .concat('--mcp-integration--')
            .join('\r\n')
        )
    )
    const archive = Buffer.concat([escapedInvoice, html])
    await fs.writeFile(source, archive)
    await fs.writeFile(invalid, 'A file that is not an archive')
    const legacyId = randomUUID()
    const legacy = new CatalogStore({ baseDir: data })
    legacy.upsertArchive({
      id: legacyId,
      name: 'fictional.mbox',
      sourcePath: source,
      dbPath: legacy.getArchiveDbPath(legacyId),
      importedAt: '2026-11-12T00:00:00.000Z',
      status: 'ready'
    })
    legacy.close()

    const engine = spawn(process.execPath, [enginePath, '--desktop', data], {
      stdio: ['pipe', 'pipe', 'inherit']
    })
    const exited = once(engine, 'close')
    const lines = createInterface({ input: engine.stdout })[
      Symbol.asyncIterator
    ]()
    let seq = 0
    async function request<T>(
      op: string,
      payload: Record<string, unknown> = {}
    ): Promise<Response<T>> {
      const id = ++seq
      engine.stdin.write(
        JSON.stringify({ id, request: { op, ...payload } }) + '\n'
      )
      const line = await lines.next()
      assert.equal(line.done, false)
      const response = JSON.parse(line.value)
      assert.equal(response.id, id)
      return response
    }
    const search = (text: string, archiveId: string | null = legacyId) =>
      request<{
        rows: (SearchResultRow & { messageFilename: string })[]
        skipped: number
      }>('search', {
        text,
        archiveId,
        sender: '',
        dateFrom: '',
        dateTo: '',
        hasAttachments: false,
        preferAttachments: false
      })
    const waitForIndex = async () => {
      for (let i = 0; i < 80; i++) {
        const a = (await request<Archive[]>('archives')).result?.[0]
        if (a?.status !== 'indexing') {
          assert.deepEqual(a && [a.id, a.status, a.needsReindex], [
            legacyId,
            'ready',
            false
          ])
          return
        }
        await delay(25)
      }
      assert.fail('The indexer did not finish')
    }

    try {
      const before = (await request<Archive[]>('archives')).result
      assert.equal(before?.[0].needsReindex, true)
      assert.match((await search('kelp')).error ?? '', /reindex/i)
      assert.match(
        (await request('import', { sourcePath: invalid })).error ?? '',
        /MBOX message separator/
      )
      assert.equal(
        (await request('reindex', { archiveId: legacyId })).result,
        null
      )
      await waitForIndex()
      assert.match(
        (await search('after:2026-02-29')).error ?? '',
        /calendar date/
      )
      assert.match(
        (await search('after:2026-11-12 before:2026-11-12')).error ?? '',
        /earlier/
      )
      assert.equal(
        (await search('kelp after:2024-02-29 before:2026-11-13')).result?.rows
          .length,
        1
      )
      assert.deepEqual((await search('from:te_t kelp')).result?.rows, [])
      assert.deepEqual((await search('from:te%t kelp')).result?.rows, [])
      assert.equal(
        (await search('from:TEST_one%tag kelp')).result?.rows.length,
        1
      )
      for (const dates of [
        'after:2027-01-01 after:2026-01-01',
        'after:2026-01-01 after:2027-01-01',
        'before:2026-01-01 before:2027-01-01',
        'before:2027-01-01 before:2026-01-01'
      ]) {
        assert.deepEqual((await search(`kelp ${dates}`)).result?.rows, [])
      }
      assert.match(
        (await search('after:2027-01-01 after:2025-01-01 before:2026-01-01'))
          .error ?? '',
        /earlier/
      )
      assert.equal(
        (await search('kelp after:2026-01-01 before:2027-01-01 before:2028-01-01'))
          .result?.rows.length,
        1
      )
      const hit = (await search('from:Test kelp')).result?.rows[0]
      assert.ok(hit)
      assert.equal(hit.subject, 'HTML-only order')
      assert.doesNotMatch(hit.snippet, /<\/?mark>/)
      assert.equal(
        (await search('from:Test "fictional kelp"')).result?.rows[0]?.id,
        hit.id
      )
      const ref = {
        archiveId: legacyId,
        messageId: hit.id,
        indexRevision: hit.indexRevision
      }
      const { result } = await request<MessagePreview>('preview', ref)
      assert.match(result?.text ?? '', /Fictional kelp delivery/)
      assert.doesNotMatch(result?.text ?? '', /NeverRender|https:/)
      assert.equal(Object.hasOwn(result ?? {}, 'html'), false)

      assert.deepEqual((await search('filename:kelp')).result?.rows, [])
      assert.deepEqual((await search('kelp filetype:txt')).result?.rows, [])
      assert.equal(
        (await search('filename:"invoice.pdf" filetype:.PDF from:Alice')).result
          ?.rows[0]?.attachmentFilename,
        'invoice.pdf'
      )
      const messages = (await search('invoice')).result?.rows
      assert.equal(messages?.length, 2)
      assert.ok(messages?.every((row) => row.kind === 'message'))
      assert.ok(messages?.some((row) => row.id === hit.id))
      assert.equal(
        (await search('has:attachment invoice')).result?.rows[0]?.kind,
        'attachment'
      )
      assert.deepEqual(
        (await search('invoice.pdf')).result?.rows.map((row) => row.subject),
        ['Invoice from Alice']
      )
      const file = (await search('filename:invoice')).result?.rows[0]
      assert.equal(file?.attachmentFilename, 'invoice.pdf')
      assert.equal(file?.messageFilename, 'Invoice from Alice.eml')
      const args = {
        ...ref,
        messageId: file?.id,
        attachmentId: file?.attachmentId,
        destination
      }
      assert.equal(
        (await request<{ path: string }>('recover', args)).result?.path,
        destination
      )
      assert.deepEqual(await fs.readFile(destination), fictionalInvoicePdf())
      for (const [filename, , , expected] of textAttachments) {
        const part = (await search(`filename:"${filename}"`)).result?.rows[0]
        assert.ok(part?.attachmentId)
        assert.equal(part.attachmentFilename, filename)
        const output = path.join(dir, filename)
        assert.equal(
          (
            await request<{ path: string }>('recover', {
              ...args,
              attachmentId: part.attachmentId,
              destination: output
            })
          ).result?.path,
          output
        )
        assert.deepEqual(await fs.readFile(output), Buffer.from(expected))
      }
      assert.deepEqual((await search('"fictional delivery"')).result?.rows, [])
      assert.match(
        (await request('recover', args)).error ?? '',
        /already exists/
      )
      const original = path.join(dir, 'original.eml')
      assert.equal(
        (
          await request<{ path: string }>('recover', {
            ...args,
            attachmentId: null,
            destination: original
          })
        ).result?.path,
        original
      )
      assert.deepEqual(
        await fs.readFile(original),
        Buffer.from(
          escapedInvoice
            .subarray(escapedInvoice.indexOf(10) + 1)
            .toString()
            .replace(
              '\r\n>From the accounts desk',
              '\r\nFrom the accounts desk'
            )
        )
      )
      assert.deepEqual(await fs.readFile(source), archive)
      assert.equal(
        (await request('reindex', { archiveId: legacyId })).result,
        null
      )
      await waitForIndex()
      assert.match((await request('preview', ref)).error ?? '', /out of date/)
      assert.match(
        (
          await request('recover', {
            ...args,
            destination: path.join(dir, 'stale.pdf')
          })
        ).error ?? '',
        /out of date/
      )
      await assert.rejects(fs.stat(path.join(dir, 'stale.pdf')), {
        code: 'ENOENT'
      })
      const indexFiles = await fs.readdir(path.join(data, 'archives'))
      assert.equal(
        indexFiles.filter((file) => file.endsWith('.sqlite')).length,
        1
      )

      const other = path.join(dir, 'older.mbox')
      const undated = html
        .toString()
        .replace('Subject: HTML-only order', 'Subject: No date')
        .replace(/^Date:.*\r\n/m, '')
      const older = html
        .toString()
        .replace('Subject: HTML-only order', 'Subject: Older delivery')
        .replace('Thu, 12 Nov 2026', 'Mon, 09 Nov 2026')
      await fs.writeFile(other, older + undated)
      assert.equal(
        (await request('import', { sourcePath: other })).error,
        undefined
      )
      for (let i = 0; i < 80; i++) {
        const archives = (await request<Archive[]>('archives')).result
        if (
          archives?.length === 2 &&
          archives.every((a) => a.status === 'ready')
        )
          break
        await delay(25)
      }
      const across = (await search('', null)).result?.rows ?? []
      assert.equal(across.length, 4)
      assert.deepEqual(
        across.map((row) => row.date),
        [...across.map((row) => row.date)].sort((a, b) =>
          (b ?? '').localeCompare(a ?? '')
        )
      )
      assert.deepEqual(
        (await search('before:2026-11-11', null)).result?.rows.map(
          (row) => row.subject
        ),
        ['Older delivery']
      )

      const moved = path.join(dir, 'moved.mbox')
      await fs.rename(source, moved)
      assert.match((await search('invoice')).error ?? '', /original archive/i)
      const partial = (await search('kelp', null)).result
      assert.equal(partial?.skipped, 1)
      assert.deepEqual(partial?.rows.map((row) => row.subject).sort(), [
        'No date',
        'Older delivery'
      ])
      await fs.rename(moved, source)
      await fs.appendFile(source, '\r\nArchive changed after indexing.\r\n')
      assert.match((await search('invoice')).error ?? '', /changed.*reindex/i)
    } finally {
      engine.stdin.end()
      assert.deepEqual(await exited, [0, null])
      await fs.rm(dir, { recursive: true, force: true })
    }
  }
)

test(
  'a restarted recovery engine removes a force-killed child’s owned temporary only',
  { timeout: 8000 },
  async () => {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'liferaft-export-journal-')
    )
    const data = path.join(dir, 'catalogue')
    await fs.mkdir(path.join(dir, 'destination'))
    const destination = await fs.realpath(path.join(dir, 'destination'))
    const temporary = path.join(destination, `.liferaft-${randomUUID()}.tmp`)
    const unrelated = path.join(destination, `.liferaft-${randomUUID()}.tmp`)
    const saved = path.join(destination, 'already-recovered.pdf')
    await fs.writeFile(unrelated, 'Untracked file')
    await fs.writeFile(saved, fictionalInvoicePdf())
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `
    import fs from 'node:fs'
    import path from 'node:path'
    import { ExportJournal } from './src/native/export-journal.ts'
    const [data, file] = process.argv.slice(1)
    const journal = new ExportJournal(data)
    journal.track(file, fs.statSync(path.dirname(file)))
    fs.writeFileSync(file, 'Interrupted recovery', { flag: 'wx' })
    console.log('ready')
    setInterval(() => {}, 1000)
  `,
        data,
        temporary
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    )
    const childExit = once(child, 'close')
    try {
      const lines = createInterface({ input: child.stdout })[
        Symbol.asyncIterator
      ]()
      assert.deepEqual(await lines.next(), { value: 'ready', done: false })
      child.kill('SIGKILL')
      assert.deepEqual(await childExit, [null, 'SIGKILL'])
      assert.equal(await fs.readFile(temporary, 'utf8'), 'Interrupted recovery')

      const engine = spawn(process.execPath, [enginePath, '--desktop', data], {
        stdio: ['pipe', 'pipe', 'inherit']
      })
      const engineExit = once(engine, 'close')
      engine.stdin.end()
      assert.deepEqual(await engineExit, [0, null])
      await assert.rejects(fs.stat(temporary), { code: 'ENOENT' })
      assert.deepEqual(await fs.readFile(saved), fictionalInvoicePdf())
      assert.equal(await fs.readFile(unrelated, 'utf8'), 'Untracked file')
    } finally {
      child.kill('SIGKILL')
      await childExit
      await fs.rm(dir, { recursive: true, force: true })
    }
  }
)
