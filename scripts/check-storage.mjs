// A private receipt per run, shared by all Liferaft checkouts on this host.
// Never infer ownership from the name or age of a directory.
import fs from 'node:fs'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { join, dirname, basename } from 'node:path'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'

const MiB = 1024 ** 2
const GiB = 1024 * MiB
const week = 7 * 86400000
const read = (bin, args) =>
  execFileSync(bin, args, { encoding: 'utf8', timeout: 10000 }).trimEnd()
const stat = (path) => fs.lstatSync(path, { throwIfNoEntry: false })
const bytes = (paths) => {
  const present = paths.filter((p) => stat(p)?.isDirectory())
  if (!present.length) return 0
  return read('du', ['-sk', ...present])
    .split('\n')
    .reduce((n, line) => n + 1024 * Number(line.split('\t')[0]), 0)
}

// During a live check, SQLite journals and browser profiles can disappear
// between listing and stat. A vanished file contributes zero. Other errors
// still stop the run, and a symlink never expands into the target's tree.
function scratchBytes(path) {
  const entry = stat(path)
  if (!entry) return 0
  if (!entry.isDirectory()) return entry.blocks * 512
  let names
  try {
    names = fs.readdirSync(path)
  } catch (error) {
    if (error.code === 'ENOENT') return 0
    throw error
  }
  return names.reduce(
    (sum, name) => sum + scratchBytes(join(path, name)),
    entry.blocks * 512
  )
}

// Only count known routine output. Other repositories remain read-only.
export async function inventory() {
  const current = dirname(
    read('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  )
  const home = join(homedir(), 'gits')
  const repositories = new Set([current])
  if (stat(home)?.isDirectory()) {
    for (const name of fs.readdirSync(home)) {
      const repo = join(home, name)
      if (stat(repo)?.isDirectory() && stat(join(repo, '.git'))?.isDirectory())
        repositories.add(repo)
    }
  }
  const portfolio = new Set()
  const project = new Set()
  // Bound simultaneous Git processes. Complete every listing before admission.
  const list = promisify(execFile)
  const pending = repositories.values()
  async function scan() {
    for (const repo of pending) {
      const { stdout: output } = await list(
        'git',
        ['-C', repo, 'worktree', 'list', '--porcelain', '-z'],
        { encoding: 'utf8', timeout: 10000 }
      )
      for (const item of output.split('\0')) {
        if (!item.startsWith('worktree ')) continue
        const path = item.slice(9)
        portfolio.add(path)
        if (repo === current || basename(repo) === 'liferaft') project.add(path)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, scan))
  const routine = (roots) =>
    bytes(
      [...roots].flatMap((root) =>
        [
          'output/runs',
          'output/playwright',
          'test-results',
          'playwright-report',
          'output/verify',
          'output/test-results',
          'output/audits',
          'output/playtests'
        ].map((name) => join(root, name))
      )
    )
  return {
    trees: portfolio.size,
    project: routine(project),
    portfolio: routine(portfolio),
    release: bytes(
      [...project].flatMap((root) =>
        ['output/verification', 'release'].map((name) => join(root, name))
      )
    ),
    pinned: bytes([...project].map((root) => join(root, 'output/pinned')))
  }
}

export function admission(snapshot, request) {
  const { project, portfolio, release, pinned, free } = snapshot
  const errors = []
  if (![project, portfolio, release, pinned, free].every(Number.isSafeInteger))
    errors.push('Incomplete disk inventory')
  if (pinned > GiB) errors.push('1 GiB protected investigation budget')
  if (release > 4 * GiB) errors.push('4 GiB protected release budget')
  if (project + request > 2 * GiB) errors.push('2 GiB project budget')
  if (portfolio + request > 8 * GiB) errors.push('8 GiB portfolio budget')
  if (free - request < GiB) errors.push('1 GiB free-space floor')
  return errors
}

function validPid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid > 2147483647)
    throw new Error('Invalid process id')
}
export function groupExists(pid) {
  validPid(pid)
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    if (error.code === 'EPERM') return true
    throw error
  }
}
export function identity(pid) {
  validPid(pid)
  try {
    process.kill(pid, 0)
  } catch (error) {
    if (error.code === 'ESRCH') return null
    throw error
  }
  return read('ps', ['-p', String(pid), '-o', 'lstart='])
}

export function storage(root = join(homedir(), '.liferaft-checks')) {
  if (!stat(root)) fs.mkdirSync(root, { mode: 0o700, recursive: true })
  const info = stat(root)
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw new Error('Expected a private check directory')
  const file = join(root, 'checks.sqlite')
  if (stat(file) && !stat(file).isFile())
    throw new Error('Unsafe receipt database')
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec(
    'CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, stamp INTEGER, task TEXT, revision TEXT, owner INTEGER, started TEXT, pgid INTEGER, inode TEXT, result TEXT, detail TEXT, reserved INTEGER)'
  )
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function scratch(row) {
    if (!/^[a-f0-9-]{36}$/.test(row.id))
      throw new Error('Unknown run identifier')
    const path = join(root, row.id)
    const entry = stat(path)
    if (entry && (!entry.isDirectory() || row.inode !== String(entry.ino)))
      throw new Error('Scratch directory changed, preserving it for inspection')
    return path
  }
  function finish(row, result, detail) {
    if (row.pgid && groupExists(row.pgid))
      throw new Error('Process group still active, preserving reservation')
    fs.rmSync(scratch(row), { recursive: true, force: true, maxRetries: 2 })
    db.prepare(
      "UPDATE runs SET result=?, detail=?,reserved=0,stamp=? WHERE id=? AND result='active'"
    ).run(result, JSON.stringify(detail), Date.now(), row.id)
  }
  function inspect(outside, apply = false, request = 0) {
    const actions = []
    const active = []
    const receipts = []
    let reserved = 0,
      unspent = 0,
      protectedReservation = 0
    let failures = 0
    let successes = 0
    for (const row of db
      .prepare('SELECT * FROM runs ORDER BY stamp DESC, rowid DESC')
      .all()) {
      if (row.result === 'active') {
        const ownerAlive = identity(row.owner) === row.started
        if (ownerAlive || (row.pgid && groupExists(row.pgid))) {
          active.push({
            id: row.id,
            task: row.task,
            owner: row.owner,
            group: row.pgid,
            orphan: !ownerAlive
          })
          const used = scratchBytes(scratch(row))
          reserved += Math.max(row.reserved, used)
          unspent += Math.max(0, row.reserved - used)
          if (row.task === 'dist') protectedReservation += 256 * MiB
          continue
        }
        actions.push({ interrupted: row.id })
        if (apply) finish(row, 'interrupted', {})
        else reserved += row.reserved
      } else if (
        Date.now() - row.stamp > week ||
        (row.result === 'passed' ? ++successes > 10 : ++failures > 3)
      ) {
        actions.push({ expire: row.id })
        if (apply) db.prepare('DELETE FROM runs WHERE id=?').run(row.id)
      } else {
        receipts.push({
          id: row.id,
          task: row.task,
          revision: row.revision,
          result: row.result,
          detail: JSON.parse(row.detail)
        })
      }
    }
    const disk = fs.statfsSync(root)
    const snapshot = {
      ...outside,
      project: outside.project + reserved,
      portfolio: outside.portfolio + reserved,
      free: disk.bavail * disk.bsize - unspent,
      reserved,
      unspent,
      protectedReservation
    }
    const errors = admission(snapshot, request)
    if (active.some((run) => run.orphan))
      errors.push('Unconfirmed process group, inspect before reclaiming')
    return { ...snapshot, active, actions, receipts, errors }
  }
  return {
    inspect: (outside, apply) => transaction(() => inspect(outside, apply)),
    begin(task, outside, revision) {
      const request = task === 'dist' ? GiB : 128 * MiB
      return transaction(() => {
        const snapshot = inspect(outside, true, request)
        if (
          task === 'dist' &&
          outside.release + snapshot.protectedReservation + 256 * MiB > 4 * GiB
        )
          snapshot.errors.push('4 GiB protected release budget')
        if (snapshot.errors.length) throw new Error(snapshot.errors.join(', '))
        const id = randomUUID()
        const path = join(root, id)
        fs.mkdirSync(path, { mode: 0o700 })
        const row = {
          id,
          path,
          reserved: request,
          inode: String(stat(path).ino)
        }
        try {
          db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
            id,
            Date.now(),
            task,
            revision,
            process.pid,
            identity(process.pid),
            null,
            row.inode,
            'active',
            '{}',
            request
          )
        } catch (error) {
          fs.rmdirSync(path)
          throw error
        }
        return row
      })
    },
    attach(row, pid) {
      validPid(pid)
      db.prepare("UPDATE runs SET pgid=? WHERE id=? AND result='active'").run(
        pid,
        row.id
      )
      row.pgid = pid
    },
    size: (row) => scratchBytes(scratch(row)),
    finish: (row, result, detail) =>
      transaction(() => finish(row, result, detail)),
    close: () => db.close()
  }
}
