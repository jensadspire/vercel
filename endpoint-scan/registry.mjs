// endpoint-scan/registry.mjs
// The list of external API endpoints AI Ad Studio depends on, and where to watch
// for their deprecation. EDIT THIS FILE to add/remove endpoints or fix a watch URL —
// scan.mjs reads it and needs no other changes.
//
// VENDORS[k].watch  : public changelog / deprecation page(s) to fetch and scan.
//                     Empty array => "manual-review" (no reliable automated source).
// ENDPOINTS[]       : the specific paths / model IDs we call.
//   vendor   : key into VENDORS
//   path     : the endpoint or model id as we use it
//   version  : the version WE are pinned to
//   usedIn   : repo file(s) that call it (best-effort; for the migration stub)
//   tokens   : identifying strings to look for in the vendor's changelog text
//              (a deprecation line must mention one of these to flag THIS endpoint)
//   severity : 'high' | 'medium' | 'low'
//   probe    : OPTIONAL safe read-only liveness check (Phase 2, OFF by default).
//              { method, url, authEnv, authHeader }  — never a generation/paid call.

export const VENDORS = {
  heygen: {
    name: 'HeyGen',
    watch: [
      'https://developers.heygen.com/changelog.md',
      'https://developers.heygen.com/endpoint-version-comparison.md',
    ],
  },
  vertex: {
    name: 'Google Vertex AI (Imagen)',
    watch: ['https://cloud.google.com/vertex-ai/generative-ai/docs/deprecations'],
  },
  anthropic: {
    name: 'Anthropic',
    watch: ['https://docs.claude.com/en/docs/about-claude/model-deprecations'],
  },
  meta: {
    name: 'Meta Graph API',
    watch: ['https://developers.facebook.com/docs/graph-api/changelog'],
  },
  // No reliable scrape-friendly changelog wired yet -> reported as "manual-review".
  fal: { name: 'fal.ai', watch: [] },
  runway: { name: 'Runway', watch: [] },
  byteplus: { name: 'BytePlus (Seedance)', watch: [] },
  rendi: { name: 'Rendi', watch: [] },
  creatomate: { name: 'Creatomate', watch: [] },
  clerk: { name: 'Clerk', watch: [] },
  yotpo: { name: 'Yotpo', watch: [] },
};

export const ENDPOINTS = [
  // ── HeyGen — v1/v2 are past End-of-Life (Nov 1, 2026); migrate to v3 ──────────
  {
    vendor: 'heygen', path: 'POST /v2/video/generate', version: 'v2',
    usedIn: ['api/heygen-avatar.js'],
    tokens: ['/v2/video/generate', 'v2/video/generate', 'v1 and v2', 'v1/v2', 'v2 endpoints'],
    severity: 'high',
    probe: { method: 'GET', url: 'https://api.heygen.com/v3/avatars/looks?limit=1', authEnv: 'HEYGEN_API_KEY', authHeader: 'x-api-key' },
  },
  {
    vendor: 'heygen', path: 'GET /v1/video_status.get', version: 'v1',
    usedIn: ['api/heygen-avatar.js'],
    tokens: ['/v1/video_status', 'video_status.get', 'v1 and v2', 'v1/v2', 'v1 endpoints'],
    severity: 'high', probe: null,
  },
  {
    vendor: 'heygen', path: 'GET /v2/voices/locales', version: 'v2',
    usedIn: ['api/heygen-avatar.js'],
    tokens: ['/v2/voices/locales', 'voices/locales', 'v1 and v2', 'v1/v2', 'v2 endpoints'],
    severity: 'medium', probe: null,
  },
  {
    vendor: 'heygen', path: 'POST /v3/lipsyncs (+ v3 avatars/voices)', version: 'v3',
    usedIn: ['api/heygen-avatar.js', 'api/heygen-lipsync.js'],
    tokens: ['/v3/lipsyncs', '/v3/avatars', '/v3/voices'],
    severity: 'low', probe: null,
  },

  // ── Google Vertex AI — Imagen (AI bonus images; not in main rotation) ─────────
  {
    vendor: 'vertex', path: 'imagen-3.0-generate-001 / imagen-3.0-capability-001', version: '3.0',
    usedIn: ['api/imagen.js'],
    tokens: ['imagen-3.0', 'imagen 3', 'Imagen 3', 'imagen-4.0', 'imagegeneration@'],
    severity: 'medium', probe: null,
  },

  // ── Anthropic — model IDs retire on a published schedule ──────────────────────
  {
    vendor: 'anthropic', path: 'claude-sonnet-4-6', version: 'sonnet-4-6',
    usedIn: ['api/generate.js', 'api/generate-meta.js', 'api/presenter-script.js', 'api/presenter-script-options.js', '…(and other generate-*.js)'],
    tokens: ['claude-sonnet-4-6', 'sonnet-4-6'],
    severity: 'medium', probe: null,
  },
  {
    vendor: 'anthropic', path: 'claude-haiku-4-5-20251001', version: 'haiku-4-5',
    usedIn: ['api/*.js'],
    tokens: ['claude-haiku-4-5', 'haiku-4-5', 'Haiku 4.5'],
    severity: 'low', probe: null,
  },

  // ── Meta Graph API — 2-year version sunset schedule ───────────────────────────
  {
    vendor: 'meta', path: 'graph.facebook.com/v19.0', version: 'v19.0',
    usedIn: ['api/meta-accounts.js', 'api/meta-adsets.js', 'api/meta-campaigns.js', 'api/meta-publish.js', 'api/meta-check.js', 'api/meta-connect.js'],
    tokens: ['v19.0', 'v19 ', 'graph api v19'],
    severity: 'medium', probe: null,
  },
  {
    vendor: 'meta', path: 'graph.facebook.com/v21.0', version: 'v21.0',
    usedIn: ['api/meta-*.js'],
    tokens: ['v21.0', 'v21 ', 'graph api v21'],
    severity: 'low', probe: null,
  },

  // ── Manual-review vendors (no automated changelog wired yet) ──────────────────
  { vendor: 'fal', path: 'fal-ai/kling-video/v3, flux-pro/v1, bytedance/seedream/v4, heygen/avatar4', version: 'mixed', usedIn: ['api/*fal* / video engines'], tokens: [], severity: 'medium', probe: null },
  { vendor: 'runway', path: 'api.dev.runwayml.com/v1', version: 'v1', usedIn: ['api/*runway*'], tokens: [], severity: 'low', probe: null },
  { vendor: 'byteplus', path: 'ark.ap-southeast.bytepluses.com/api/v3', version: 'v3', usedIn: ['api/*seedance*'], tokens: [], severity: 'low', probe: null },
  { vendor: 'rendi', path: 'api.rendi.dev/v1', version: 'v1', usedIn: ['api/*'], tokens: [], severity: 'low', probe: null },
  { vendor: 'creatomate', path: 'api.creatomate.com/v2/renders', version: 'v2', usedIn: ['api/*'], tokens: [], severity: 'low', probe: null },
  { vendor: 'clerk', path: 'api.clerk.com', version: 'sdk', usedIn: ['api/*'], tokens: [], severity: 'low', probe: null },
  { vendor: 'yotpo', path: 'api-cdn.yotpo.com', version: 'v1', usedIn: ['api/scrape.js'], tokens: [], severity: 'low', probe: null },
];
