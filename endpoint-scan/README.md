# endpoint-scan

Bi-weekly watch for deprecations of the external APIs AI Ad Studio depends on
(HeyGen, Google Vertex/Imagen, Anthropic, Meta Graph, and the video/infra vendors).
It mirrors the `trend-module` pattern: a GitHub Action runs on a schedule and commits
a dated report to the repo with `[skip ci]`.

## What it does

- **Passive changelog watch (default, no secrets).** Fetches each vendor's public
  changelog / deprecation page, extracts the lines that mention a deprecation, and
  flags any of *our* endpoints whose version/path tokens appear in those lines.
  Diffs against the previous run so the report marks what is 🆕 **new**.
- **Active probe (Phase 2, OFF by default).** A safe, read-only `GET` that can catch
  *silent* breakages a changelog never announces (e.g. a tightened validation rule like
  HeyGen's `limit 100 -> 50`). It reads HTTP status + the `Deprecation`/`Sunset` headers
  + any deprecation wording in the body. It **never** calls a generation/paid endpoint.

It does **not** auto-write patches. For anything flagged it drafts a migration *stub*
(which file calls it, the changelog link, a TODO) — the real patch is written and
reviewed in a session, same loop as today. The value is the scheduled heads-up.

## Files

- `registry.mjs` — **edit this** to add/remove endpoints or fix a watch URL.
- `scan.mjs` — the scanner. No other file needs changing to add an endpoint.
- `reports/scan-YYYY-MM-DD.md` — dated digests (committed by the Action).
- `reports/latest.md` — always the most recent digest.
- `reports/.state.json` — fingerprints of signals already seen (powers the 🆕 diff).

## Run it

Manually, from the **Actions** tab → "Endpoint Scan — API deprecation watch" →
**Run workflow** (works on `new-ui` immediately).

Locally:

```bash
node endpoint-scan/scan.mjs
```

## Schedule

`0 7 1,15 * *` — 07:00 UTC on the 1st and 15th (bi-weekly). GitHub fires scheduled
runs only from the **default branch**, so automatic runs begin once this workflow
reaches the default branch via the normal `new-ui -> production` promotion. Until then,
use **Run workflow** to trigger it on `new-ui` on demand.

## Enabling the active probe later

1. Add the vendor API key(s) as repo **secrets** (today only `HEYGEN_API_KEY` has a
   safe read probe wired in `registry.mjs`).
2. Run the workflow with the **probe** input checked (or set `ENDPOINT_SCAN_PROBE=1`).

## Adding an endpoint

Append to `ENDPOINTS` in `registry.mjs`:

```js
{
  vendor: 'heygen',                 // key into VENDORS (add the vendor there if new)
  path: 'POST /v3/videos',          // how we call it
  version: 'v3',
  usedIn: ['api/heygen-avatar.js'], // for the migration stub
  tokens: ['/v3/videos', 'v3 videos'], // strings to look for in the changelog
  severity: 'high',                 // high | medium | low
  probe: null,                      // or a safe read-only { method, url, authEnv, authHeader }
}
```
