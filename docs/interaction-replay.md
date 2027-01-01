# Recover Alice’s invoice from the Mac app and a local client

Both routes saved the same 609-byte PDF and 1,356-byte email. After the owner revoked access in the Mac window, the same connected client could neither reopen the message nor recover another file. [Liferaft #30](https://github.com/loftwah/liferaft/issues/30) is the native recovery part of [Maestro #2021](https://github.com/loftwah/app-composer/issues/2021#issuecomment-8271531783).

## Reproduce the 1 January 2027 checks

Use the [0.4.5 release](https://github.com/loftwah/liferaft/releases/tag/v0.4.5) on Apple silicon. The disk image digest is in the website table below. The native source was 976c37fee08c9978583e845d581ed8053f37bd7f. The ad hoc signature passed local verification. This is the current Rune build. The earlier Electron installers, including Windows and Linux, are historical. Keep the earlier [0.3.3 desktop and 0.3.4 client results](verification.md) with their original scope.

On macOS 26.6.2 arm64, copy the extracted package into a working directory. Start it from Terminal with a fresh, local test profile. Use only the [fictional archive](../site/public/media/invoice/Alice.mbox). Alternatively follow Liferaft attachment recovery from the [Maestro examples](https://maestro.loftwah.com/demo/examples) and expand **Which email has the PDF?**

```sh
trial=$(mktemp -d)
mkdir "$trial/profile" "$trial/recovered" "$trial/agent"
export LIFERAFT_DATA_DIR="$trial/profile"
./Liferaft.app/Contents/MacOS/Liferaft
```

Use the app's accessibility labels, keyboard and native choosers as the local owner. For the second route, start the same executable with `--mcp` and the same test profile in another shell. Use a local protocol client only. Keep all paths private. Never paste test configuration into an active client profile. The [agent instructions](AGENT_RECOVERY.md) explain the sequence. The independent [integration check](https://github.com/loftwah/liferaft/issues/30#issuecomment-8271508035) uses its own clean profile.

For the extra fixtures, work with copies. **Pair** contains Alice’s first message with subject Two invoices, a second copy of the PDF named second.pdf and 64 lines before the last body line. **Many** concatenates the archive 75,000 times. **Large** prepends Alice’s first message with the attachment renamed oversize.pdf and 170,000 lines of 100 x characters plus CRLF before the first body line, followed by 30 copies of the original archive. Preserve the MBOX separators and MIME boundaries.

## Owner actions in the Mac window

The IDs cover application actions, including conditional controls, across [the native views](../native/src/view.rs) and [handlers](../native/src/main.rs). Repeated buttons for individual results, archives or files share their action ID. Host window management, unrelated macOS Services and the contents of external sites are outside the app. Each row below passed. A changed result or a missing focus return should be reported against the action ID.

| Action ID | Action and independent readback |
| --- | --- |
| mac.about | Open About Liferaft. The panel showed Version 0.4.5 (0.4.5). Close it to return to the catalogue. |
| mac.appearance | Toggle Solid controls. It remained on after restart and switched off again. |
| mac.open.cancel | Press Cmd+O and Escape. The catalogue stayed empty. |
| mac.open.import | Use Cmd+O for Alice, Add archive for Large. Open the file in the picker. Alice indexed two messages with one attachment. Large indexed 61 with 31. |
| mac.index.cancel | Open Many, then Cancel indexing. The catalogue returned to the two prior archives. Neither source disappeared. No third index file remained. |
| mac.browse | Choose Alice without a query. Both dates appeared, reminder first. |
| mac.find | Cmd+F focused Search archives. Enter invoice, press Return. Both messages appeared. The Search button also repeated the search. |
| mac.filters | Show filters exposed the five controls. Hide filters removed them while keeping the two results. |
| mac.priority | Prioritise files changed the two invoice messages into one file match. |
| mac.attachment | Turn Has attachments on. Its checked state appeared and the attachment remained available. |
| mac.sender | Enter alice and Tab. The sender value remained in place and focus moved to the start date. |
| mac.start | Enter 2026-11-13 and Tab. The field retained the date. A separate 2026-02-31 search produced a calendar error. |
| mac.end | Enter 2026-11-15 and Return with the preceding valid start, sender and attachment controls. No messages matched. |
| mac.clear | Clear filters restored two matches. Clearing after the calendar error also restored the corresponding file search. |
| mac.switch | Choose Pair for one matching message, All archives for three and Alice for two. |
| mac.results.scroll | Scroll the 61-message list and click a lower row. Selection moved to the result at accessibility index 58 in that run. |
| mac.select | Select the invoice. Its preview identified the sender, subject and PDF. Selecting another result cleared the previous selection. |
| mac.arrows | Tab to the first matching message. Down focused the reminder with no attachments. Up restored the original PDF action. |
| mac.preview.scroll | Scroll Pair from First item to Final item and back. The heading and selected message stayed fixed. |
| mac.preview.copy | Select the rendered body line and press Cmd+C. Pasting into the unsubmitted search field matched the fictional mail text. A first drag above the baseline missed. |
| mac.save.cancel | Open Recover invoice.pdf and press Escape. Focus returned to that button and no copy was written. |
| mac.save.file | Save invoice.pdf to the recovery folder. The file matched the reference PDF digest. |
| mac.save.message | Use Recover .eml on the first message. The saved email matched the original message without the MBOX separator. |
| mac.save.batch | Use Recover all on Pair twice into the same folder. Each run reported two copies. The second added invoice-1.pdf and second-1.pdf. All four hashes matched. |
| mac.save.fallback | Search filename:oversize.pdf in Large. Select the match. Preview was unavailable. Recover selected attachment still saved the exact PDF. |
| mac.stale | Change only Pair’s subject to Two revised invoices outside Liferaft. Search refused to use the old index and requested reindexing. |
| mac.reindex | Reindex archive then search again. The new subject appeared. |
| mac.remove.cancel | Remove local index focused Keep index. Space restored focus to Remove local index and preserved Pair’s result. |
| mac.remove | Confirm removal of Pair and later Large. Only Alice’s database remained and both removed archives remained on disk. |
| mac.access.open | Open Agent access. Back to recovery received focus. Escape returned to Agent access. The Back button also returned to search. |
| mac.access.select | Select Alice and Pair and clear Pair. Only Alice stayed selected. |
| mac.access.notice | Without the sharing acknowledgement the folder action was disabled. The checked acknowledgement and Alice selection enabled it. |
| mac.access.cancel | Cancel the folder chooser. Access stayed off. |
| mac.access.enable | Select only the disposable agent folder with only Alice enabled. The scope and enabled state appeared. The connected local client saw one archive. |
| mac.access.codex | Copy the Codex configuration. Paste into an unsubmitted local field. Check the server name, actual executable and --mcp. |
| mac.access.opencode | Repeat for OpenCode. Check codemode, executable and --mcp. No external client account or provider connected. |
| mac.access.revoke | Revoke access. Both copy controls disappeared and the connected client lost access. |
| mac.restart | Quit and open the same package and profile again. Alice alone remained. Access stayed off. The source and both recovered files retained their hashes. |

## Recovery-only client

Use a fresh local client (Python 3.9.6, JSON-RPC over stdio, MCP 2025-11-25). Keep the same process through revocation. Each row passed. The separate packaged check on e87aa8f729015efadb5366f8e14ec7598222bc8c passed all 11 integration tests, including refusal of an unapproved destination.

| Action ID | Action and independent readback |
| --- | --- |
| mcp.list | Initialise, then liferaft_list_archives. The server identified itself as 0.4.5 and returned one selected archive and the approved folder ID. |
| mcp.search | liferaft_search with filename:invoice.pdf returned the file reference. |
| mcp.read | liferaft_read_message on the result returned the attachment reference. |
| mcp.file | liferaft_export_attachment with that reference and folder ID saved the identical PDF. Retry returned already_exported. |
| mcp.message | liferaft_export_message with the original search reference saved the identical email. Retry returned already_exported. |
| mcp.denial | After mac.access.revoke, the old read and export both returned access_disabled. No additional file appeared. |

The [reference hashes](verification.md#041-invoice-and-reminder) matched all three files. Two automation runs lost their connection during result selection and opening a chooser. Reconnecting to the same isolated window and reading its state before taking shorter steps preserved the original clock and avoided duplicate writes.

## Liferaft website, public visitor

Baseline 43cc6ff7913cba47fac997c82b33fb37c84c099f. Release e71be61b308418ded75ade7345b03d65c14efacc on Worker 813cc605-d3b0-427c-bf05-54e9c202eb39. [Home](https://liferaft.loftwah.com/) and [Media](https://liferaft.loftwah.com/media/) tested in isolated Chrome 159.0.8154.113 at 1360 × 900 and WebKit 27.2 at 390 × 900. WebKit is a narrow browser check. No physical handset or Safari claim.

Start signed out on the page in the ID. Use the named anchor, summary, chooser or player. For disclosure controls press Enter, click to restore and leave open. For fragment links use Enter and compare the URL and target. Click the other visible anchors and inspect the destination status or compare every received byte with source and release. Both paths downloaded the v0.4.5 disk image and its checksum. The 92,868,542-byte DMG matches SHA-256 1b2566639743e85ecedf62b92ccd5dc7cb6d04d6e9c118efce002f5e455e1a35. The fallback anchor inside the supported video element is not exposed. Its destination is also linked twice outside the player. Browser-injected and non-visible edge links are excluded.

Use the public chooser through its filechooser event with no files, dummy text, first 512 bytes, a copy with byte 100 flipped, the actual release, then the same release again. Inspect the live status and reset input each time. Check for outgoing requests. This tests browser file input selection and an empty list, not an operating system dialog dismissal. For the video, invoke the browser media controls and inspect playback state. Replay through the end and seek to half duration. Check fullscreen entry and exit. The two initial runner failures came from racing navigation and indexing a shrinking list of closed disclosures. Waiting for navigation and opening disclosures by stable position fixed the runner.

| Machine action ID | Chrome readback | WebKit readback |
| --- | --- | --- |
| web.home.open | 200 | 200 |
| web.home.details.try-with-fictional-mail | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.which-email-has-the-pdf | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.compare-the-two-layouts | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.check-your-mac-download | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.what-files-can-i-open | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.where-does-indexing-happen | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.what-can-an-optional-agent-see | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.details.what-if-the-archive-has-changed | Enter toggled, click restored, open confirmed | Enter toggled, click restored, open confirmed |
| web.home.check.empty | Choose the .dmg file from Downloads. | Choose the .dmg file from Downloads. |
| web.home.check.extension | Choose the .dmg file from Downloads. | Choose the .dmg file from Downloads. |
| web.home.check.truncated | Different file size. Wait for Liferaft v0.4.5 to finish downloading or download it again. | Different file size. Wait for Liferaft v0.4.5 to finish downloading or download it again. |
| web.home.check.tampered | Checksum mismatch. Leave this file closed and download Liferaft again. | Checksum mismatch. Leave this file closed and download Liferaft again. |
| web.home.check.valid | Matches Liferaft v0.4.5 for Apple silicon. This build is unnotarised. | Matches Liferaft v0.4.5 for Apple silicon. This build is unnotarised. |
| web.home.check.repeat | Matches Liferaft v0.4.5 for Apple silicon. This build is unnotarised. | Matches Liferaft v0.4.5 for Apple silicon. This build is unnotarised. |
| web.home.check.requests | 0 requests | 0 requests |
| web.home.link.skip-to-content | https://liferaft.loftwah.com/#main | https://liferaft.loftwah.com/#main |
| web.home.link.liferaft-home | 200 | 200 |
| web.home.link.how-it-works | https://liferaft.loftwah.com/#workflow | https://liferaft.loftwah.com/#workflow |
| web.home.link.downloads | https://liferaft.loftwah.com/#download | https://liferaft.loftwah.com/#download |
| web.home.link.source | 200 | 200 |
| web.home.link.get-liferaft-for-mac | https://liferaft.loftwah.com/#download | https://liferaft.loftwah.com/#download |
| web.home.link.view-the-full-size-screenshot-of-the-invoice-search-and-message-preview | 200 | 200 |
| web.home.link.download-the-practice-mbox | 1406 bytes, SHA-256 matched | 1406 bytes, SHA-256 matched |
| web.home.link.download-alice-s-two-fictional-emails | 1648 bytes, SHA-256 matched | 1648 bytes, SHA-256 matched |
| web.home.link.see-the-date-filter | 200 | 200 |
| web.home.link.see-the-two-matches-and-preview | 200 | 200 |
| web.home.link.download-the-editable-diagram | 7134 bytes, SHA-256 matched | 7134 bytes, SHA-256 matched |
| web.home.link.recipe-json | 200 | 200 |
| web.home.link.download-the-editable-step-by-step-diagram | 11953 bytes, SHA-256 matched | 11953 bytes, SHA-256 matched |
| web.home.link.download-liferaft-v0-4-5 | 92868542 bytes, SHA-256 matched | 92868542 bytes, SHA-256 matched |
| web.home.link.open-anyway-instructions | 200 | 200 |
| web.home.link.rune-release-notes-v0-4-5-apple-silicon | 200 | 200 |
| web.home.link.download-checksum-sha-256 | 95 bytes, SHA-256 matched | 95 bytes, SHA-256 matched |
| web.home.link.earlier-electron-release-v0-1-2-macos-windows-and-linux | 200 | 200 |
| web.home.link.setup-and-recovery | 200 | 200 |
| web.home.link.build-from-source | 200 | 200 |
| web.home.link.agent-access-guide | 200 | 200 |
| web.home.link.report-a-problem | 200 | 200 |
| web.home.link.media-files | 200 | 200 |
| web.home.link.woodhouse-project | 200 | 200 |
| web.home.link.mit-licence | 200 | 200 |
| web.media.open | 200 | 200 |
| web.media.video.play | 0.4219 | 0.23528291633305537 |
| web.media.video.pause | True | True |
| web.media.video.mute | True | True |
| web.media.video.volume | 0.5 | 0.5 |
| web.media.video.speed | 1.25 | 1.25 |
| web.media.video.seek | 2.583333 | 2.5835 |
| web.media.video.fullscreen | True | True |
| web.media.video.exit | True | True |
| web.media.link.liferaft | 200 | 200 |
| web.media.link.app-icon-512-512-png | 156725 bytes, SHA-256 matched | 156725 bytes, SHA-256 matched |
| web.media.link.social-artwork-1200-630-jpeg | 48681 bytes, SHA-256 matched | 48681 bytes, SHA-256 matched |
| web.media.link.rune-recovery-screenshot-full-size-webp | 111460 bytes, SHA-256 matched | 111460 bytes, SHA-256 matched |
| web.media.link.found-it-in-motion-watch-the-media-studio-film | 200 | 200 |
| web.media.link.view-the-original-studio-film | 200 | 200 |
| web.media.link.project-s-mit-licence | 200 | 200 |
| web.media.link.found-it-poster | 200 | 200 |
| web.media.link.woodhouse-share-collection | 403 challenge after 302 | 403 challenge after 302 |

Both pages matched the public source from the header through the end of main or footer. No horizontal page overflow. The release checker found both valid selections and refused each invalid fixture. The historical Woodhouse link redirected to Composer Share where the access challenge blocked both isolated clients. In the existing Chrome profile the same link from Media reached https://composer.loftwah.com/share?from=woodhouse and the title Share artwork · Maestro after automatic verification. Each isolated browser verified 59 rows and the redirect, and regular Chrome verified the final destination for the one blocked row. Together the browser checks cover all 60 interaction IDs. Initial Chrome seek returned zero even after complete playback. The MP4 response ignored Range and supplied a 200 full body. After the fix a request for bytes 2048–4096 returned 206 and the identical 2,049 bytes. The suffix returned exactly ten bytes and the out-of-range start returned 416. Chrome reached 2.583333 s and WebKit 2.5835 s. Both browsers entered and exited fullscreen. Site edit at 02:48:43 UTC. Live film replay finished at 02:49:24 UTC on 1 January 2027. The complete post-release matrix finished at 2027-01-01T02:50:38.352Z. Preserve the original 02:36:57 UTC issue clock.
