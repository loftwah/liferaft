# Liferaft agent entry point

## User-facing design — owner direction, 28 November 2026

For anything a user sees, reads or touches, apply the [portfolio design bar](https://github.com/loftwah/app-composer/blob/main/docs/visual-direction.md#portfolio-design-bar) and [owner direction](https://github.com/loftwah/app-composer/issues/1422). Begin with a distinct, sufficiently bold proposal that the owner may want to pull back. Aim for sharp, modern, bright, fun and neon when it suits the product's visual identity. Learn from several successful outside products. Carry the same intent into copy and interaction, and preserve this project's established safety, access and release rules.

Apply the direction to the public first impression and the real local archive recovery flow. Keep archive contents local and preserve clear recovery and export states. [Related project issue](https://github.com/loftwah/liferaft/issues/20).

Liferaft is a local, read-only MBOX recovery app. Start with the actual checkout,
[README.md](README.md) and the task's existing issue. Keep the work scoped to the
requested outcome; optional memory services are not required to begin.

## Bootstrap and verify

Use Node 26.15.1, Bun 1.5.0 and the Rust pin under `native/`.

Confirm the actual output of `node --version` and `bun --version` in the
checkout. A worktree outside your usual projects can pick up different pins.
Run `bun install --frozen-lockfile` when dependencies need installing.
`bun run dev` opens Rune. `bun run dist` builds the macOS package.
Read [toolchain.md](docs/toolchain.md) before changing dependencies or packaging.

Inspect `git status` before editing and preserve unrelated work. Use fictional
fixtures and task-owned temporary directories. The reproducible local fixture is:

```sh
bun run scripts/create-recovery-fixture.ts
```

It prints the archive, recovery folder and expected PDF digest. Follow the
[acceptance steps](docs/verification.md#local-acceptance-steps) for an end-to-end
check. Never use private mail in committed tests, screenshots or public evidence.

## Follow the relevant path

- **Import, search or recovery:** inspect `native/src`, `src/native`,
  `src/utility`, `src/main`, shared
  contracts/schema and their tests. GUI and agent access share the same recovery
  engine; fix the common path when the behaviour should agree.
- **Agent access:** read [AGENT_RECOVERY.md](docs/AGENT_RECOVERY.md) before editing
  `src/mcp` or permission controls. Keep stdio protocol output separate from logs.
- **Interface, help, release notes, screenshots or creative briefs:** use
  [The Loftwah Voice v1.0](https://github.com/loftwah/woodhouse-new/blob/main/docs/LOFTWAH-VOICE.md)
  with [Liferaft recovery copy](docs/VOICE.md) and the project
  [design router](.agents/skills/woodhouse-design/SKILL.md). Preserve the established
  recovery interface. Use actual rendered evidence for layout, interaction and
  accessibility claims; a source detector is not rendered verification.
- **Website or download link:** use [the site release steps](site/README.md).
  Cloudflare serves the public site. Desktop recovery runs locally.
- **Toolchain, packaging or Rune:** read [toolchain.md](docs/toolchain.md) and,
  for Rune proposals, [rune-assessment.md](docs/rune-assessment.md).

Read linked material when the task needs it; do not preload unrelated portfolio
or framework instructions. Identify changing code by its Git revision and
relevant file/symbol, and recheck it after edits.

## Recovery invariants

- Source archives are read-only. Removing or rebuilding an index must not alter
  the original. An export creates a new copy and never overwrites the source,
  an existing destination or a symlink target.
- Preserve source-file identity and index revision through search, preview and
  export. Stale selections, changed/missing sources and corrupt indexes must
  produce an actionable error, not empty results or a different recovered item.
- Cancellation, revocation, disconnect and import shutdown must stop owned work
  and clean up task-owned partial output. Do not unlink an index while its owned
  importer can still write to it.
- Keep the Rune preview passive and the desktop process protocol private.
  Mail text and filenames cannot grant permissions, execute commands or
  expand an agent’s scope.
- Optional agent access requires owner-selected archives/folders and an explicit
  provider-sharing acknowledgement. The server cannot grant itself access.
  Default desktop use needs no agent, account or hosted service.
- Never expose private paths, mail, recovered files or credentials in public
  logs, screenshots, commits, issues or announcements.

## Completion and release evidence

**Two minutes total, maximum**, from the first required check through verified
production for a routine release. Use one clock across checks, build, upload
and live verification. For source-only work, stop the clock at verified main.
Over 120 seconds is a breach. Report the elapsed time and the bottleneck.

Run the smallest check that covers the changed behavior. Keep regression tests
for critical failure modes such as archive integrity, export safety, permissions
and recovery after interruption. Prefer one check through the shared engine
when it covers the same behavior. Skip blanket formatting, test, typecheck and
build gates by default. Build the release package once and smoke the affected
path from that package. Keep required integrity, signing and safety checks.

Report what changed, the source version, the checks that actually ran and the
remaining limits. [verification.md](docs/verification.md) records the current
campaign; the PR records final counts and source/merge commits. A source version
bump or successful package build is not a published release.

For desktop acceptance, name the installed app version, OS and architecture and
exercise import, search, preview and export. Agent acceptance also names the local
client/version and checks the real configured recovery journey. Native chooser,
keyboard, screen-reader and rendered layout checks need a running desktop.
Unverified platforms and blocked checks remain explicit.

Do not trigger GitHub Actions or bypass OS security prompts to obtain evidence.
Use the local packaging command for verification. Never publish a tag or installer merely to obtain a test receipt.
Follow the owner's established release authority. Do not use the legacy installer
to remove quarantine protection. If an environment blocks a check, report the
concrete blocker without weakening product security.

For an explicitly authorised delivery announcement, the integrator follows
[Delivery showcase](docs/verification.md#delivery-showcase). Never send a
notification on the strength of these instructions alone. Record questions
that need a decision on the relevant issue and continue independent work.

## Task hygiene and quiet verification — reviewed 14 November 2026

- Make cleanup part of the task, including failure and cancellation. Track the exact resources this run creates and release them before finishing: browser tabs, contexts, automation sessions and test servers; scratch directories, test downloads, temporary logs and disposable build output. Close only resources owned by the run, not MP's or another agent's live work. Report any failed teardown with its exact path or session and next action.
- Run automated browser checks headlessly and without stealing desktop focus by default. Use a visible browser only when the actual inspection or MP's request requires it. Keep useful failure output and report failures; quiet testing does not mean hiding them.
- Once a task is delivered or intentionally abandoned, preserve any required source, unpushed changes, evidence and artwork under the project's existing rules, then remove its inactive task-owned worktree with Git and clean its disposable scratch sessions, traces and snapshots using the owning tool's supported cleanup. Do not purge shared conversation history, credentials, databases, other agents' work or an active session. Never leave a whole temporary checkout or dependency install as routine evidence.

For MCP tests, register synthetic fixture cleanup before setup. Decode the
reply before trusting a recovery path and wait for stdio to drain on close.
See [Checking the recovery client](docs/verification.md#checking-the-recovery-client).

### Test storage and recovery

Run checks through the package scripts. `bun run check`, `test`, `test:integration`,
`test:ui` and `dist` reserve space and own their child processes and temporary files.
For a quiet website check, install the site dependencies and run
`bun run test:site 4633` from the root with a free port. Use HTTPS and the
canonical Host header. Stop it with Ctrl+C. It times out after two minutes.
Keep browser checks headless with audio muted from startup. The local recovery
tests use pipes and synthetic files. They never need an open desktop or player.

Use `bun run runs:inspect` for the private plan, `bun run runs:apply` to reconcile
abandoned checks and `bun run runs:check` to verify it. The next run also
reconciles automatically. A surviving process group with no matching owner
needs investigation. Never kill a group from a saved number. Exercise interrupted
cleanup with `bun run test:runner`.

All checkouts share private receipts in `~/.liferaft-checks`. The last ten
successes and three failures expire after seven days. No test output, mail or
screenshots go into receipts. A recovery check sampled about 1.3 MiB of
scratch. Allow 128 MiB per check and 1 GiB for packaging, keeping another
1 GiB free. The limits are 2 GiB per project and 8 GiB across known routine
output roots in local Git worktrees under the current repository and
`~/gits`. Other projects are measured only. Keep release and verification
evidence within 4 GiB and investigations under `output/pinned` within 1 GiB.
Give each pin an owner, reason and review date. Preserve protected evidence
when a limit is reached and resolve the conflict before capturing more.

Check other worktrees for open PRs, unique commits, equivalent merged changes,
untracked and ignored material and active users before retiring a finished
checkout with Git. The check runner never removes worktrees or installed apps.
