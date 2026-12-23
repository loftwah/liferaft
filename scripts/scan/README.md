# Does finding message boundaries slow down recovery?

Keep the streaming Node importer. A separate process took longer to locate
the same 203 messages. The small difference in whole-index medians fits
inside the variation between runs. A useful replacement would need to win
repeatedly on total indexing time while preserving cancellation and exact
recovery. This prototype also buffers the input before dispatch. Never use
it with real mail.

## Repeat on Apple silicon

Start at 196e11e with this experiment applied. Use Node 24.22.1, Bun 1.4.4
and the locked dependencies. First run the existing scanner alone.

```sh
bun install --frozen-lockfile
node --import tsx scripts/scan/run.mjs
```

Use the [Blood 0.0.19 release](https://github.com/anomalyco/blood/releases/tag/v0.0.19)
for macOS arm64. Verify the archive against SHA256SUMS.txt and point BLOOD
at the unpacked compiler. The measured compiler reported 54f5e63e.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  (cd scripts/scan && "$BLOOD" build --release -o "$work/scan")
  for run in 1 2 3
  do
    node --import tsx scripts/scan/run.mjs "$work/scan"
  done
)
```

The benchmark generates 4,293,845 bytes and writes a read-only fixture.
It substitutes only the scanner in a temporary copy of the importer.

```text
synthetic MBOX → Node stream ┬→ original scanner ────────────┐
                             └→ Blood stdin → mbox/1 ranges ┤
                         MIME parser ← checked message bytes┘
                              ↓
                      SQLite → ExportService → EML and PDF hashes
```

The helper writes mbox/1 followed by one decimal byte offset and length
per line. The experiment checks every range against the generator before
using it. This extra comparison is inside helper timing. Both paths also
check the emitted ranges outside scan timing. The comparison measures the
whole prototype including buffering, IPC and validation. It cannot isolate
language speed. It covers CRLF, escaped From lines, a split prefix, Unicode,
malformed headers and refusal above 64 MiB by the Node wrapper. A missing helper and a failed
exit both replay through Node. Cancellation during import must leave no
complete index. Synchronous dispatch cannot interrupt the helper mid-scan,
another reason to keep it outside the app.

## Measurements

Three fresh Node processes alternated the order across six pairs each.
First means the first measured pair after the cancellation probe. Node
ran first in that pair. Every helper invocation starts a new process.
Times in milliseconds include file reads and any transfer and validation.
Total includes SQLite indexing and excludes the subsequent export check.

| Operation    | First median (range)   | Later median (range)   |
| ------------ | ---------------------- | ---------------------- |
| Node scan    | 6.65 (6.14–6.88)       | 2.17 (1.69–5.74)       |
| Helper scan  | 7.15 (5.41–36.63)      | 6.72 (4.55–13.92)      |
| Node index   | 298.05 (265.49–310.13) | 240.00 (211.52–275.45) |
| Helper index | 293.47 (239.33–376.99) | 231.97 (208.71–312.46) |

Empty helper startup and exit took 2.15 ms median over 30 calls
(1.69–4.77). Peak parent RSS before the oversize stress test was
323,520–324,352 KiB in paired runs and 321,840 KiB in one separate
Node control. A separate macOS time -l run measured 1,523,712 bytes peak
RSS in the helper alone. These peaks need not coincide.

The arm64 executable was 151,937 bytes with an ad hoc signature.
Shipping it would add a nested executable to sign, verify and test in the
Mac package. No change to Rune, release signing or the shipped importer.
Remove this directory to retire the experiment.
