# Liferaft website

The public site serves static HTML, CSS and release artwork at https://liferaft.loftwah.com. The Worker runs before assets and accepts only that HTTPS origin. Workers.dev and version preview URLs remain disabled. Site commands run inside `site/` and never need mailbox files, the desktop build or a recovery database.

## Check a change

Use Node 26.15.1 and Bun 1.5.0. The site has its own lockfile. Run these commands from the repository root.

```sh
cd site
bun install --frozen-lockfile
bun run build
node verify-build.mjs
bun run preview:deploy
```

The last command performs a prebuilt dry run. For a local browser check use `bun run dev -- --port 4633 --local-protocol https`. The HTTP route redirects to HTTPS. Compare the download link, checksum and product version with GitHub Releases. All application captures must use the fictional recovery fixture.

## Release and recovery

Use a clean, reviewed, pushed main and the existing Loftwah Cloudflare account. From `site/`, record the deployment ID and the version receiving traffic before upload. Stop on a split, a changed source revision or an unexpected target. Use the same checked output from the commands above.

```sh
bun run cf workers deployments list --worker liferaft-loftwah
bun run cf deploy --prebuilt --no-provision --message "Liferaft site $(git rev-parse --short HEAD)"
bun run cf workers deployments list --worker liferaft-loftwah
```

Verify the canonical site, stylesheet, artwork, DMG and checksum. Woodhouse consumes the social image from the published Open Graph metadata. If recovery is authorised, confirm the failing version still owns traffic and select the previous verified version ID. From `site/` run the following with that ID in `PREVIOUS_VERSION`.

```sh
bun run cf workers deployments create --worker liferaft-loftwah --body "{\"strategy\":\"percentage\",\"versions\":[{\"version_id\":\"${PREVIOUS_VERSION:?Set the verified version ID}\",\"percentage\":100}]}"
bun run cf workers deployments list --worker liferaft-loftwah
```

Repeat the public checks. This restores only the site. The signed desktop release is independent.

## Migration evidence

The migration preview initially left two dependency tasks. A separate site package resolved both. The old Wrangler 4.158.0 dry run worked, but cf 1.1.0 required Wrangler 4.163.0 for its local runtime. The pinned pair built all 26 files with the same asset bytes, domain, Worker-first routing, date and ASSETS binding. Both dry runs reported 0.57 KiB of Worker code and 0.34 KiB compressed. The build check exercises the emitted Worker against an allowed request, HTTP redirect and unrelated host.

When changing the DMG, update the link guard, byte count, SHA-256 and messages in `#download` together. Choose the published file under **Check your Mac download** and repeat with a truncated copy. The checker stays hidden if the link changes without its guard.
