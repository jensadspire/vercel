// endpoint-scan/scan.mjs
// Bi-weekly API-deprecation watch for AI Ad Studio.
//
// Passive watch (default, no secrets): fetch each vendor's changelog/deprecation
// page, pull the lines that mention deprecation, and flag any of OUR endpoints whose
// version/path tokens appear in those lines. Diffs against the last run so the report
// highlights what is NEW. Writes a dated markdown digest to endpoint-scan/reports/.
//
// Active probe (Phase 2, OFF unless ENDPOINT_SCAN_PROBE=1 and the vendor's API key is
// present as an env/secret): a safe read-only GET to catch silent breakages (e.g. a
// tightened validation rule) that are never announced in a changelog. Never calls a
// generation/paid endpoint.
//
// Run locally:  node endpoint-scan/scan.mjs
// Exit code is 0 even when endpoints are flagged — findings are the product, not a failure.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { VENDORS, ENDPOINTS } from './registry.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPORTS = join(HERE, 'reports');
const STATE = join(REPORTS, '.state.json');
const PROBE_ON = process.env.ENDPOINT_SCAN_PROBE === '1';
const FETCH_TIMEOUT_MS = 20000;

const KEYWORDS = [
  'deprecat', 'retire', 'retirement', 'sunset', 'end of life', 'end-of-life', 'eol',
  'will be removed', 'being removed', 'is removed', 'no longer supported',
  'no longer available', 'discontinu', 'shutdown', 'shut down', 'breaking change',
  'must migrate', 'migrate to', 'migrate all', 'replaced by', 'will be retired',
  'has been retired', 'validation error',
];

function sha(s) { return createHash('sha1').update(s).digest('hex').slice(0, 12); }

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ');
}

async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      redirect: 'follow', signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (endpoint-scan; AI Ad Studio ops)', 'Accept': 'text/plain,text/markdown,text/html,*/*' },
    });
    if (!r.ok) return { ok: false, reason: 'HTTP ' + r.status };
    const body = await r.text();
    const text = url.endsWith('.md') ? body : stripHtml(body);
    return { ok: true, text };
  } catch (e) {
    return { ok: false, reason: (e && e.name === 'AbortError') ? 'timeout' : (e && e.message) || 'fetch error' };
  } finally { clearTimeout(t); }
}

// Split page text into candidate "signal lines" that mention a deprecation keyword.
function signalLines(text) {
  const parts = text.split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9|])/).map(s => s.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const low = p.toLowerCase();
    if (!KEYWORDS.some(k => low.includes(k))) continue;
    const line = p.replace(/\s+/g, ' ').slice(0, 320);
    const fp = sha(line.toLowerCase());
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push({ line, fp });
  }
  return out;
}

async function maybeProbe(ep) {
  if (!PROBE_ON || !ep.probe) return null;
  const key = ep.probe.authEnv ? process.env[ep.probe.authEnv] : null;
  if (ep.probe.authEnv && !key) return { skipped: 'no ' + ep.probe.authEnv };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers = {};
    if (key && ep.probe.authHeader) headers[ep.probe.authHeader] = key;
    const r = await fetch(ep.probe.url, { method: ep.probe.method || 'GET', headers, signal: ctrl.signal });
    const dep = r.headers.get('deprecation'); const sun = r.headers.get('sunset');
    let bodySignal = '';
    try { const b = (await r.text()).toLowerCase(); if (KEYWORDS.some(k => b.includes(k))) bodySignal = 'body mentions deprecation'; } catch {}
    return { status: r.status, deprecation: dep || null, sunset: sun || null, bodySignal: bodySignal || null, ok: r.ok };
  } catch (e) {
    return { error: (e && e.name === 'AbortError') ? 'timeout' : (e && e.message) || 'probe error' };
  } finally { clearTimeout(t); }
}

function loadState() {
  try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return { seen: [], lastRun: null }; }
}

async function main() {
  mkdirSync(REPORTS, { recursive: true });
  const state = loadState();
  const seen = new Set(state.seen || []);

  // 1) Fetch each unique watch URL once.
  const pageCache = new Map();     // url -> { ok, text?, reason?, signals?: [{line,fp}] }
  for (const v of Object.values(VENDORS)) {
    for (const url of (v.watch || [])) {
      if (pageCache.has(url)) continue;
      const res = await fetchText(url);
      if (res.ok) res.signals = signalLines(res.text);
      pageCache.set(url, res);
    }
  }

  // 2) Evaluate each endpoint against its vendor's signal lines.
  const flagged = [], okList = [], manual = [], probes = [];
  let newCount = 0;
  for (const ep of ENDPOINTS) {
    const v = VENDORS[ep.vendor] || { name: ep.vendor, watch: [] };
    const probe = await maybeProbe(ep);
    if (probe) probes.push({ ep, probe });

    if (!v.watch || v.watch.length === 0) { manual.push({ ep, vendorName: v.name }); continue; }

    const matches = [];
    for (const url of v.watch) {
      const page = pageCache.get(url);
      if (!page || !page.ok) continue;
      for (const s of page.signals) {
        const low = s.line.toLowerCase();
        if (ep.tokens.some(tk => low.includes(String(tk).toLowerCase()))) {
          const isNew = !seen.has(s.fp);
          matches.push({ url, line: s.line, fp: s.fp, isNew });
        }
      }
    }
    if (matches.length) {
      if (matches.some(m => m.isNew)) newCount++;
      flagged.push({ ep, vendorName: v.name, matches });
    } else {
      const reachable = v.watch.some(u => pageCache.get(u)?.ok);
      okList.push({ ep, vendorName: v.name, reachable });
    }
  }

  // 3) Record every signal fingerprint seen this run (so next run can diff "new").
  const allFps = [];
  for (const page of pageCache.values()) if (page.ok) for (const s of page.signals) allFps.push(s.fp);
  const nextSeen = Array.from(new Set([...(state.seen || []), ...allFps])).slice(-5000);

  // 4) Compose the report.
  const date = new Date().toISOString().slice(0, 10);
  const sev = { high: '🔴', medium: '🟠', low: '🟡' };
  const unreachable = [...pageCache.entries()].filter(([, p]) => !p.ok);
  const L = [];
  L.push('# Endpoint deprecation scan — ' + date);
  L.push('');
  L.push('_Passive changelog watch. Active probe: ' + (PROBE_ON ? 'ON' : 'OFF') + '. Drafts migration stubs, not finished patches._');
  L.push('');
  L.push('## Summary');
  L.push('- Monitored endpoints: **' + ENDPOINTS.length + '**');
  L.push('- 🔴 Flagged (deprecation signal): **' + flagged.length + '**' + (newCount ? ('  — 🆕 ' + newCount + ' with new signals since last run') : ''));
  L.push('- ✅ Watched, no signal: **' + okList.length + '**');
  L.push('- 🔎 Manual-review (no automated source): **' + manual.length + '**');
  L.push('- ⚠️ Watch pages unreachable: **' + unreachable.length + '**');
  if (state.lastRun) L.push('- Previous run: ' + state.lastRun);
  L.push('');

  if (flagged.length) {
    L.push('## 🔴 Flagged — review these');
    flagged.sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.ep.severity] - { high: 0, medium: 1, low: 2 }[b.ep.severity]));
    for (const f of flagged) {
      const isNew = f.matches.some(m => m.isNew) ? ' 🆕' : '';
      L.push('');
      L.push('### ' + (sev[f.ep.severity] || '') + ' ' + f.vendorName + ' — `' + f.ep.path + '`' + isNew);
      L.push('- **Pinned version:** ' + f.ep.version + '  ·  **Severity:** ' + f.ep.severity);
      L.push('- **Used in:** ' + f.ep.usedIn.join(', '));
      const shown = f.matches.slice(0, 4);
      for (const m of shown) L.push('- ' + (m.isNew ? '🆕 ' : '') + '> ' + m.line + '  \n  _(' + m.url + ')_');
      L.push('- **→ Migration stub:** confirm the replacement in the linked changelog, then write + review a patch for ' + f.ep.usedIn.join(', ') + '. (Auto-patching is intentionally manual.)');
    }
    L.push('');
  }

  if (manual.length) {
    L.push('## 🔎 Manual-review (no automated changelog wired)');
    for (const m of manual) L.push('- **' + m.vendorName + '** — `' + m.ep.path + '` (' + m.ep.version + '). Add a watch URL in registry.mjs when available.');
    L.push('');
  }

  if (PROBE_ON && probes.length) {
    L.push('## 🔬 Active probe results');
    for (const p of probes) {
      const r = p.probe;
      const line = r.skipped ? ('skipped (' + r.skipped + ')')
        : r.error ? ('error: ' + r.error)
        : ('HTTP ' + r.status + (r.deprecation ? ' · Deprecation: ' + r.deprecation : '') + (r.sunset ? ' · Sunset: ' + r.sunset : '') + (r.bodySignal ? ' · ' + r.bodySignal : ''));
      L.push('- `' + p.ep.path + '` → ' + line);
    }
    L.push('');
  }

  L.push('## ✅ Watched — no deprecation signal');
  for (const o of okList) L.push('- ' + o.vendorName + ' — `' + o.ep.path + '`' + (o.reachable ? '' : '  ⚠️ _(watch page was unreachable this run)_'));
  L.push('');

  if (unreachable.length) {
    L.push('## ⚠️ Watch pages unreachable this run');
    for (const [url, p] of unreachable) L.push('- ' + url + ' — ' + p.reason);
    L.push('');
  }

  L.push('---');
  L.push('_Generated by endpoint-scan/scan.mjs. Edit endpoint-scan/registry.mjs to adjust what is monitored._');

  const report = L.join('\n') + '\n';
  const outFile = join(REPORTS, 'scan-' + date + '.md');
  writeFileSync(outFile, report, 'utf8');
  writeFileSync(join(REPORTS, 'latest.md'), report, 'utf8');
  writeFileSync(STATE, JSON.stringify({ seen: nextSeen, lastRun: new Date().toISOString() }, null, 2), 'utf8');

  // Console summary for the Actions log.
  console.log('endpoint-scan ' + date + ': ' + flagged.length + ' flagged (' + newCount + ' new), ' +
    okList.length + ' clean, ' + manual.length + ' manual, ' + unreachable.length + ' unreachable.');
  for (const f of flagged) console.log('  ' + (sev[f.ep.severity] || '') + ' ' + f.vendorName + ' ' + f.ep.path);
  console.log('report: ' + outFile);
}

main().catch(e => { console.error('endpoint-scan failed:', e && e.stack || e); process.exit(1); });
