// /api/presenter-script-options.js — auto-write THREE influencer-style SPOKEN script options for
// the live-presenter ad, each with a style label + recommended platform + caption hashtags.
// Parallel to /api/presenter-script (single script) — that path is left untouched.
//
//   POST { url|productUrl?, language?, context?, targetWords? }
//     -> { ok, options: [ { style, platform, script, hashtags[], words } x3 ] }
//
// `script` is the SPOKEN voiceover (clean: no emoji/hashtags/symbols — the avatar says it aloud).
// `hashtags` are for the social caption only, never spoken. Env: ANTHROPIC_API_KEY.

const ANTHROPIC_API = 'https://api.anthropic.com/v1/messages';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const language = (body.language && String(body.language).trim()) || 'English';
    const targetWords = Math.max(20, Math.min(60, Math.round(Number(body.targetWords) || 38)));
    const url = String(body.url || body.productUrl || '').slice(0, 500);
    const context = String(body.context || '').slice(0, 2000);

    // PRIMARY source: scrape the product page body (same endpoint the Meta/single-script flows use).
    let content = '', title = '', metaDescription = '';
    if (url) {
      try {
        const origin = req.headers.origin || ('https://' + req.headers.host);
        const sr = await fetch(origin + '/api/scrape', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
        });
        const sd = await sr.json().catch(() => ({}));
        content = String(sd.content || sd.text || '').slice(0, 6000);
        title = String(sd.title || '').slice(0, 300);
        metaDescription = String(sd.metaDescription || '').slice(0, 600);
      } catch (_) { /* fall back to context */ }
    }
    const primary = content || context || url || '(no product detail available)';

    const prompt =
      'You are an influencer ad strategist. For the product below, write THREE different short SPOKEN ad scripts for a video in which a presenter holds the product and talks straight to camera — one per influencer style.\n\n' +
      'PRIMARY SOURCE — base everything on this product-page content:\n' + primary + '\n\n' +
      (title ? ('PRODUCT TITLE: ' + title + '\n') : '') +
      (metaDescription ? ('META DESCRIPTION (flavour only): ' + metaDescription + '\n') : '') +
      '\nTHE THREE STYLES (keep this exact order and these exact style and platform labels):\n' +
      '1) style "Aesthetic & Lifestyle", platform "Instagram / TikTok" — aspirational, sensory, lifestyle framing; make the product feel like an upgrade to daily life.\n' +
      '2) style "Short & Punchy", platform "Reels / TikTok" — open with a hook or pattern-interrupt line, fast and snappy, high energy.\n' +
      '3) style "Relatable & Humorous", platform "TikTok" — a relatable POV or light, self-deprecating humour angle.\n\n' +
      'FOR EACH of the three, produce:\n' +
      '- "style": the exact style label above.\n' +
      '- "platform": the exact platform label above.\n' +
      '- "script": the SPOKEN voiceover the presenter says. Rules: written in ' + language + '; about ' + targetWords + ' words so it reads aloud in roughly 12 to 14 seconds; natural spoken style, straight to camera, specific to this product; ABSOLUTELY NO emojis, NO hashtags, NO symbols such as %, +, =, &, # — no URLs, no stage directions, no quotation marks; write any figures and units as spoken words.\n' +
      '- "hashtags": an array of 4 to 6 relevant social hashtags as plain strings WITHOUT the # character (for example "SmartToaster"), for the post caption only — never spoken.\n\n' +
      'Return ONLY valid JSON and nothing else: an array of exactly 3 objects, each with keys "style", "platform", "script", "hashtags". No preamble, no explanation, no markdown code fences.';

    const r = await fetch(ANTHROPIC_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j && j.error && (j.error.message || j.error)) || ('HTTP ' + r.status);
      return res.status(502).json({ error: 'Options generation failed: ' + msg });
    }

    let raw = '';
    try { raw = (j.content || []).map(function (b) { return b && b.text ? b.text : ''; }).join('').trim(); } catch (_) {}
    raw = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    // Salvage the array if the model wrapped it in prose.
    const lb = raw.indexOf('['); const rb = raw.lastIndexOf(']');
    if (lb >= 0 && rb > lb) raw = raw.slice(lb, rb + 1);

    let parsed = [];
    try { parsed = JSON.parse(raw); } catch (_) { return res.status(502).json({ error: 'Could not parse options' }); }
    if (!Array.isArray(parsed)) parsed = [parsed];

    const clean = function (s) { return String(s == null ? '' : s).replace(/^["'“”]+/, '').replace(/["'“”]+$/, '').trim(); };
    const options = parsed.slice(0, 3).map(function (o) {
      o = o || {};
      const tags = Array.isArray(o.hashtags) ? o.hashtags : [];
      const script = clean(o.script);
      return {
        style: clean(o.style) || 'Option',
        platform: clean(o.platform) || '',
        script: script,
        hashtags: tags.map(function (t) { return clean(t).replace(/^#+/, ''); }).filter(Boolean).slice(0, 6),
        words: script.split(/\s+/).filter(Boolean).length,
      };
    }).filter(function (o) { return o.script; });

    if (!options.length) return res.status(502).json({ error: 'Empty options returned' });
    return res.status(200).json({ ok: true, options });
  } catch (err) {
    console.error('[presenter-script-options] error:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
