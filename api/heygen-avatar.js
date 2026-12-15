// /api/heygen-avatar.js — HeyGen "live-model" avatar track (Route B, HeyGen direct API).
//
// Isolated endpoint for the Personas module's licensed-avatar option. Separate from the old
// fal-based api/heygen.js (talking-head from a Pexels face) — this one uses HeyGen's OWN avatar
// library + generation, end-to-end on HeyGen's engine.
//
//   POST { action:'avatars' }                              → list HeyGen avatars + talking photos
//   POST { action:'voices' }                               → list voices
//   POST { action:'create', avatarId, script, voiceId,
//          aspectRatio?, resolution?, speed? }             → start a video → { videoId, status }
//   POST { action:'poll', videoId }                        → { status, videoUrl }
//
// Needs env HEYGEN_API_KEY (HeyGen dashboard → Settings → API). The frontend polls (same pattern
// as kling/seedance), so each call is short.
//
// NOTE (pre-launch): EU AI-Act labelling — run the returned videoUrl through the shared
// labelAndStore compliance stage before it's offered for download/publish, same as the other
// video engines. Left out of this slice to keep the endpoint standalone-testable.

const HEYGEN_BASE = 'https://api.heygen.com';

async function heygen(path, { method = 'GET', body } = {}) {
  const key = process.env.HEYGEN_API_KEY;
  if (!key) throw new Error('HEYGEN_API_KEY is not set');
  const res = await fetch(HEYGEN_BASE + path, {
    method,
    headers: { 'x-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json && (json.message || (json.error && (json.error.message || json.error)) || json.detail)) || ('HTTP ' + res.status);
    throw new Error('HeyGen ' + path + ': ' + msg);
  }
  return json;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = body.action || '';

    if (action === 'avatars') {
      // HeyGen retired GET /v2/avatars (2026). v3 model: avatar GROUPS (characters) → LOOKS
      // (outfits/poses). The LOOK id is the value passed as avatar_id to video generation, so
      // we list public looks here — a flat, directly-generatable replacement for /v2/avatars.
      const collect = async (avatarType) => {
        const out = [];
        let token = null, guard = 0;
        do {
          const qs = new URLSearchParams({ ownership: 'public', limit: '100' });
          if (avatarType) qs.set('avatar_type', avatarType);
          if (token) qs.set('token', token);
          const j = await heygen('/v3/avatars/looks?' + qs.toString());
          const list = Array.isArray(j && j.data) ? j.data : ((j && j.data && j.data.looks) || []);
          for (const a of list) {
            if (!a || !a.id) continue;
            out.push({
              avatarId: a.id,
              name: a.name || a.id,
              gender: a.gender || null,
              preview: a.preview_image_url || a.preview_video_url || null,
              premium: false,
              avatarType: a.avatar_type || null,
              groupId: a.group_id || null,
            });
          }
          const hasMore = (j && (j.has_more != null ? j.has_more : (j.data && j.data.has_more)));
          token = (j && (j.next_token != null ? j.next_token : (j.data && j.data.next_token))) || null;
          if (hasMore === false) token = null;
          guard++;
        } while (token && guard < 10);
        return out;
      };
      // Studio (presenter) looks are what this "live avatar" picker is for; fall back to all
      // public looks if that filter yields nothing.
      let avatars = await collect('studio_avatar');
      if (!avatars.length) avatars = await collect(null);
      return res.status(200).json({ ok: true, avatars, talkingPhotos: [] });
    }

    if (action === 'voices') {
      const mapV = (v) => ({
        voiceId: v.voice_id,
        name: v.name || v.voice_id,
        language: v.language || null,
        gender: v.gender || null,
        preview: v.preview_audio || v.preview_audio_url || null,
        supportLocale: (v.support_locale != null ? !!v.support_locale : true),
      });
      const listFrom = (j) => { const d = (j && j.data); if (Array.isArray(d)) return d; if (d && Array.isArray(d.voices)) return d.voices; return []; };
      const page = async (qs) => {
        let all = []; let token = null; let guard = 0;
        do {
          const j = await heygen('/v3/models/audio/voices?' + qs + (token ? ('&token=' + encodeURIComponent(token)) : ''));
          all = all.concat(listFrom(j));
          token = (j && j.next_token) || (j && j.data && j.data.next_token) || null;
          guard++;
        } while (token && guard < 10);
        return all.filter((v) => !v.status || v.status === 'ACTIVE').map(mapV);
      };
      // Filtered request — language/gender → HeyGen public-list filters (language-correct voices)
      if (body.language || body.gender) {
        let qs = 'type=public&limit=100';
        if (body.language) qs += '&language=' + encodeURIComponent(body.language);
        if (body.gender) qs += '&gender=' + encodeURIComponent(body.gender);
        return res.status(200).json({ ok: true, voices: await page(qs) });
      }
      // Unfiltered (dropdown / pre-flight): the /v3/voices drop-in, else the first model-audio page
      try {
        const j = await heygen('/v3/voices');
        const d = (j && j.data) || {};
        const list = Array.isArray(d.voices) ? d.voices : (Array.isArray(d) ? d : []);
        if (list.length) return res.status(200).json({ ok: true, voices: list.map(mapV) });
      } catch (e) { /* fall through */ }
      return res.status(200).json({ ok: true, voices: await page('type=public&limit=100') });
    }

    if (action === 'locales') {
      const j = await heygen('/v2/voices/locales');
      const d = (j && j.data) || {};
      const locales = (d.locales || []).map((l) => ({
        locale: l.locale,
        label: l.label || l.value || l.locale,
        language: l.language || null,
        languageCode: l.language_code || null,
      }));
      return res.status(200).json({ ok: true, locales });
    }

    if (action === 'create') {
      const { avatarId, script, voiceId } = body;
      if (!avatarId) return res.status(400).json({ error: 'avatarId required' });
      if (!script || !String(script).trim()) return res.status(400).json({ error: 'script required' });

      // Standard library avatars (/v2/avatars) generate via /v2/video/generate.
      // Portrait 9:16 by default; the right panel is cropped to the split later.
      const portrait = (body.aspectRatio || '9:16') !== '1:1';
      const character = { type: 'avatar', avatar_id: avatarId, avatar_style: body.avatarStyle || 'normal' };
      const voice = { type: 'text', input_text: String(script).slice(0, 3000) };
      if (voiceId) voice.voice_id = voiceId;
      if (body.locale && typeof body.locale === 'string') voice.locale = body.locale;
      voice.speed = Math.min(1.5, Math.max(0.5, Number(body.speed) || 1));

      const payload = {
        video_inputs: [{ character, voice }],
        dimension: portrait ? { width: 1080, height: 1920 } : { width: 1080, height: 1080 },
      };
      const j = await heygen('/v2/video/generate', { method: 'POST', body: payload });
      const d = (j && j.data) || {};
      return res.status(200).json({ ok: true, videoId: d.video_id || null, status: d.status || 'waiting' });
    }

    if (action === 'poll') {
      const { videoId } = body;
      if (!videoId) return res.status(400).json({ error: 'videoId required' });
      const j = await heygen('/v1/video_status.get?video_id=' + encodeURIComponent(videoId));
      const d = (j && j.data) || {};
      const e = d.error;
      const errMsg = e ? (typeof e === 'string' ? e : (e.message || e.detail || e.code || JSON.stringify(e))) : null;
      return res.status(200).json({
        ok: true,
        status: d.status || 'processing',
        videoUrl: d.video_url || d.video_url_caption || null,
        duration: d.duration || null,
        error: errMsg,
      });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    console.error('[heygen-avatar] error:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
