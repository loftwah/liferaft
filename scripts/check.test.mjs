import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { admission, storage, groupExists } from './check-storage.mjs'
import { run } from './check.mjs'

const GiB = 1024 ** 3
const empty = { project: 0, portfolio: 0, release: 0, pinned: 0 }
function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'liferaft-check-'))
  const store = storage(root)
  const unrelated = join(root, 'keep.txt')
  fs.writeFileSync(unrelated, 'other run')
  t.after(() => {
    store.close()
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'other run')
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { root, store, unrelated }
}

test('other worktrees, active reservations, protected packages and free space count before admission', (t) => {
  const { store } = fixture(t)
  for (const pid of [0, 1, -5, NaN, '123'])
    assert.throws(() => groupExists(pid), /Invalid/)
  assert.throws(
    () => store.begin('check', { ...empty, pinned: 2 * GiB }, 'fixture'),
    /investigation/
  )
  assert.deepEqual(admission({ ...empty, free: GiB + 1 }, 1), [])
  assert.equal(admission({ ...empty, free: GiB }, 1).length, 1)
  assert.throws(
    () => store.begin('check', { ...empty, portfolio: 8 * GiB }, 'fixture'),
    /portfolio/
  )
  assert.throws(
    () => store.begin('dist', { ...empty, release: 4 * GiB }, 'fixture'),
    /protected/
  )
  const row = store.begin('check', empty, 'fixture')
  assert.throws(
    () =>
      store.begin(
        'test',
        { ...empty, project: 2 * GiB - row.reserved },
        'fixture'
      ),
    /project/
  )
  assert.equal(store.inspect(empty, true).reserved, row.reserved)
  assert(store.inspect(empty).unspent > 0)
  assert(fs.existsSync(row.path))
  store.finish(row, 'passed', {})
})

test('inspect preserves orphan scratch, apply recovers only its original directory once', (t) => {
  const { root, store } = fixture(t)
  const path = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { storage } from './scripts/check-storage.mjs'
    const db=storage(process.argv[1])
    const row=db.begin('test',${JSON.stringify(empty)},'fixture')
    console.log(row.path)
    process.exit(0)
  `,
      root
    ],
    { encoding: 'utf8' }
  ).trim()
  assert.equal(store.inspect(empty).actions.length, 1)
  assert(fs.existsSync(path))
  fs.renameSync(path, path + '.held')
  fs.symlinkSync(root, path)
  assert.throws(() => store.inspect(empty, true), /changed/)
  fs.unlinkSync(path)
  fs.renameSync(path + '.held', path)
  store.inspect(empty, true)
  assert(!fs.existsSync(path))
  assert.deepEqual(store.inspect(empty, true).actions, [])
})

test('seven days and last three failures are independent ceilings', (t) => {
  const { root, store } = fixture(t)
  for (let i = 0; i < 6; i++)
    store.finish(store.begin('check', empty, 'fixture'), 'failed', { code: i })
  assert.equal(store.inspect(empty, true).receipts.length, 3)
  const db = new DatabaseSync(join(root, 'checks.sqlite'))
  db.exec('UPDATE runs SET stamp=0')
  db.close()
  assert.equal(store.inspect(empty, true).receipts.length, 0)
})

for (const mode of ['success', 'failure', 'interrupt', 'timeout']) {
  test('headless group teardown on ' + mode, async (t) => {
    const { root, store } = fixture(t)
    const entry = join(root, 'fixture.mjs')
    const ready = join(root, 'ready')
    fs.writeFileSync(
      entry,
      `
      import {spawn} from 'node:child_process'
      import fs from 'node:fs'
      import {tmpdir} from 'node:os'
      import assert from 'node:assert/strict'
      process.once('message',()=>{
        assert.equal(process.env.BROWSER,'none')
        assert.equal(process.env.PLAYWRIGHT_HTML_OPEN,'never')
        fs.writeFileSync(tmpdir()+'/output','synthetic')
        if('${mode}'==='success') process.exit(0)
        if('${mode}'==='failure') process.exit(19)
        if('${mode}'==='timeout')process.on('SIGTERM',()=>{})
        const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'})
        fs.writeFileSync(${JSON.stringify(ready)},String(child.pid))
        if('${mode}'==='interrupt')process.kill(process.ppid,'SIGINT')
      })
    `
    )
    const code = await run(store, 'test', [], empty, { entry, timeout: 1500 })
    assert.equal(code, mode === 'success' ? 0 : mode === 'failure' ? 19 : 1)
    const report = store.inspect(empty, true)
    assert.equal(report.reserved, 0)
    assert.equal(report.receipts.length, 1)
    if (['interrupt', 'timeout'].includes(mode)) {
      const pid = Number(fs.readFileSync(ready, 'utf8'))
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    }
  })
}

test('the real worker tears down a TERM-resistant test when its supervisor disconnects', async (t) => {
  const { fork } = await import('node:child_process')
  const { once } = await import('node:events')
  const { setTimeout: pause } = await import('node:timers/promises')
  const { root } = fixture(t)
  fs.mkdirSync(join(root, 'tests'))
  fs.writeFileSync(
    join(root, 'tests', 'hung.test.ts'),
    `
    import fs from 'node:fs'
    process.on('SIGTERM',()=>{})
    fs.writeFileSync('pid',String(process.pid))
    await new Promise(resolve=>setTimeout(resolve,10000))
  `
  )
  const worker = fork(join(process.cwd(), 'scripts/check.mjs'), ['--child'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  })
  const exited = once(worker, 'exit')
  worker.send({ task: 'test', args: [] })
  try {
    for (let i = 0; i < 80 && !fs.existsSync(join(root, 'pid')); i++)
      await pause(25)
    const pid = Number(fs.readFileSync(join(root, 'pid'), 'utf8'))
    worker.disconnect()
    const [code, signal] = await exited
    assert.equal(code, null)
    assert.equal(signal, 'SIGKILL')
    for (let i = 0; i < 40 && groupExists(worker.pid); i++) await pause(25)
    assert.equal(groupExists(worker.pid), false)
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  } finally {
    if (worker.connected) worker.disconnect()
    await exited
  }
})
