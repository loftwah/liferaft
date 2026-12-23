# Recovering files with your agent

Liferaft can optionally let a locally running agent search selected indexed archives, inspect a message and recover an attachment or `.eml` file. Ordinary desktop recovery works without an agent. The agent uses Liferaft's existing local indexes and extraction engine; it does not upload an archive or build another index.

## Connect

1. Import the archive in Liferaft and wait until indexing finishes. Archives indexed by older versions need to be reimported once so the index records the original file identity and index revision.
2. Open **Agent access**, select the archives you want to share and choose a recovery folder. Read the sharing notice and confirm the selection.
3. Use the executable and arguments shown by Liferaft in a supported local MCP client. Restart or reconnect that client's Liferaft connection after changing its launch configuration.
4. Ask for a specific recovery, for example: “Find the invoice Alice sent, show me the source message and recover its PDF into my approved folder.” Ask the agent to name the sender, subject and date before requesting the export. After saving, ask for the filename and byte count. Keep the destination path private.

**A local connection does not make a cloud model local.** Your chosen agent may send requested snippets, message text, sender details, attachment names and recovery results to its provider. Liferaft asks you to acknowledge this when enabling access. Only choose archives you intend that agent to inspect.

The packaged executable starts its bundled Node recovery service when given
`--mcp`. This path needs no window or GPU. The normal app can remain open.
Indexing, changed files and stale selections are rejected when they would make
a recovery ambiguous. The MCP process can also run with the window closed.

This interface is local stdio only. A hosted-only chat cannot reach a process on your computer through this configuration. There is no public listener or remote archive endpoint.

### OpenCode

Current OpenCode supports registering a local command with:

```sh
opencode mcp add liferaft -- /absolute/path/to/Liferaft --mcp
```

For paths containing spaces, quote the executable path. Use the exact executable shown by Liferaft. On macOS the packaged executable is normally inside the app bundle, for example `/Applications/Liferaft.app/Contents/MacOS/Liferaft`; a development build needs the additional application path shown by Liferaft.

For configuration-file setup, OpenCode v2 uses `mcp.servers`. Set
`codemode` to false to expose the recovery tools directly.

```json
{
  "mcp": {
    "servers": {
      "liferaft": {
        "type": "local",
        "command": ["/absolute/path/to/Liferaft", "--mcp"],
        "codemode": false
      }
    }
  }
}
```

Follow the [current OpenCode MCP documentation](https://opencode.ai/docs/mcp-servers) if your installed version uses a different configuration format. Run a fictional search from the configured workspace to check the connection. With OpenCode v2.3.0, a workspace run reached Liferaft even when `opencode mcp list` showed no servers. Check the tool result and recovered file before relying on the model's answer.

#### Recover one attachment in four turns

Keep the same OpenCode session and Liferaft connection throughout. Start with
fictional mail and send one request at a time. Read the tool result before
sending the next request.

1. Ask `liferaft_list_archives` for the approved recovery folder ID.
2. Ask `liferaft_search` to find `filename:invoice.pdf filetype:pdf`.
3. Ask `liferaft_read_message` to open the exact `sourceRef` returned by search.
4. Ask `liferaft_export_attachment` to use the attachment’s `sourceRef` from
   the opened message and the approved folder ID from the first step.

Check the file in the approved folder. Start again at search if the connection
restarts or the selection expires. This four-turn replay recovered the exact
fictional PDF with OpenCode v2.3.0 and local Qwen 2.5 3B. See the
[packaged verification](verification.md#037-packaged-mac-agent-recovery) for
the matched client results.

### Other local MCP clients

Use the executable as the client's stdio command and `--mcp` as its argument. In Codex's TOML configuration, this has the usual form:

```toml
[mcp_servers.liferaft]
command = "/absolute/path/to/Liferaft"
args = ["--mcp"]
```

Check the exact configuration against the client version you use. Client discovery alone is insufficient: verify a fictional search, message inspection and file export before trusting a newly configured combination with real recovery work. The integration tests exercise current and legacy wire protocols. See the [verification ledger](verification.md) for installed-client evidence.

## Scope, sources and revocation

Liferaft keeps an owner-controlled `agent-access.json` in its existing application data directory. The file contains approved archive IDs, approved recovery folders, the sharing acknowledgement and a grant revision. The agent's Liferaft tools cannot create or edit these grants. **Revoke access** disables subsequent calls and checks again before an in-progress export is published.

Search results carry the archive, message and attachment IDs plus an index revision. A connection also receives opaque source references that expire after 30 minutes, on disconnect or when the grant/index changes. A reference from an old index cannot recover a different message that reused the same numeric ID. In Liferaft, select the named archive and check the subject, filename, sender and date in the message preview.

Recovery checks the recorded file identity, size and modification metadata against the original before reading and after extraction. This detects ordinary replacement, edits and reindexing; it is not a cryptographic authenticity check against an attacker with unrestricted access to the same operating-system account.

## Available tools

| Tool                         | Result                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `liferaft_list_archives`     | Approved archives, indexing status and approved recovery-folder IDs.                         |
| `liferaft_search`            | Ranked search over those indexes, with bounded snippets and explicit complete/capped status. |
| `liferaft_read_message`      | Bounded plain text, source details and attachment descriptions for a selected result.        |
| `liferaft_export_attachment` | One selected attachment written to an approved folder.                                       |
| `liferaft_export_message`    | One selected message written as an `.eml` file.                                              |

There are no tools for arbitrary paths, SQL, shell commands, network requests, attachment execution, mail sending or changing grants. All subjects, bodies, addresses and filenames are untrusted archive data. A message cannot grant permission or change what a Liferaft tool can do. This does not restrict other tools that the host agent already has.

Use `filename:"April invoice" filetype:pdf` in a search query to require both
filters to match the same attachment. Use the tool’s separate sender and date
fields when you want those values to take precedence over query shortcuts.

Search returns at most 25 results; a capped response asks the agent to narrow the query or archive selection. Message preview reads at most 8 MiB of source and returns at most 12,000 body characters plus 50 attachment descriptions. Large-message previews report their limit; selected attachment recovery remains streamed and is limited to 256 MiB of encoded source per operation. Normal desktop recovery has its own limits.

## When an expected message is missing

Check the archive status with `liferaft_list_archives`. If indexing was
cancelled, restart indexing in Liferaft and wait for it to finish. The index
is rebuilt from the original. Search again for a fresh reference.

For a ready archive, check the filters sent alongside the query. For example,
an invoice dated 12 November 2026 matches `after:2020-01-01`, but a separate
`dateFrom` of 13 November 2026 rules it out. If that field was accidental,
remove it and repeat the same query within the approved archive. Confirm
the sender and attachment before exporting. Leave the grant unchanged.

## Export outcomes

Exports use a sanitised filename and an identity suffix so retries target the same file. Publication is atomic and never overwrites an existing path. The server validates the selected folder's identity again before publication and rejects replaced folders or symlink escapes. Original archives and local indexes are protected.

A successful result reports the actual destination and byte count. Repeating the same recovery in one connection returns its existing receipt when that output is unchanged. If a file already exists after a reconnect, Liferaft reports a collision instead of silently overwriting or producing another copy. Inspect the existing file or approve another folder.

Cancellation stops outstanding reads/writes and removes task-owned temporary output. A cancellation or lost connection immediately after publication may leave the completed file in the approved folder; check it before retrying. Revocation does not delete files already recovered or content already sent to a provider.

## Verification and limitations

`bun test tests/mcp.test.ts` checks the capability boundary with synthetic fixtures. `bun run test:integration` exercises the real importer, exact extraction, native SQLite and stdio over both supported protocol generations. Run the check relevant to the change.

Build and protocol checks do not establish a shipped desktop release. Release evidence must name the installed version, operating system and architecture, and demonstrate import, search, preview, export and the configured agent journey using fictional mail. Keep unverified operating systems and client combinations explicit. Do not put private mail, source paths or real recovered documents in public evidence.

Implementation uses the maintained [TypeScript MCP server SDK](https://ts.sdk.modelcontextprotocol.io/v2/) and its [stdio lifecycle](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio). Protocol stdout contains JSON-RPC only. Disconnect, interruption and normal shutdown close the connection and its owned database handles.
