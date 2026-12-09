// api/scenes.js
// ─────────────────────────────────────────────────────────────────────────────
// Lifestyle Scene library + resolver for the Sequential Ad Builder (isolated, additive).
//
// A "Lifestyle Scene" is a SEQUENCE-LEVEL CONSTANT — the world a persona moves through
// across a row of ads — mirroring the persona constant. It is NOT the product-environment
// scene that pick-scene.js serves for the automated feed flow (kitchen / living room / gym);
// that one stays untouched and keeps serving fixed-environment products.
//
// Consistency model (the heart of the feature):
//   • ANCHOR  — the locked "world" descriptor (e.g. Copenhagen: pastel facades, cobblestones,
//               cool Nordic light). Appended to EVERY clip's prompt, so re-anchoring bounds
//               drift to the same world — exactly like the persona IDENTITY clause.
//   • BEAT    — the per-clip vantage / sub-location, whose amplitude is set by a 3-level
//               tightness control:
//                 locked       → same spot every clip (micro-variation only)
//                 consistent   → same setting, natural angle/light variation  (default)
//                 exploratory  → roam the curated sub-location pool, same city identity
//
// Endpoints (POST body.action):
//   • list    → the curated scene families (+ variations, pools, seasons) for the picker,
//               plus the vertical allow-list that gates where the selector is offered.
//   • resolve → { sceneId, tightness, clips, season } → { anchor, beats[], clauses[] }.
//               `clauses[i]` is the ready string to append to clip i's prompt (anchor + beat).
//
// No auth: this serves CURATED PRESET data only (no user data). User-saved custom scenes
// (owner/agency-scoped, cloned from characters.js) are a later additive action.
// Fail-safe: an unknown scene resolves to { ok:false } so the caller just omits the clause.
// ─────────────────────────────────────────────────────────────────────────────

// Verticals where a lifestyle scene makes sense (a person moving through a place).
// Mirrors the persona-eligible set; the fixed-environment verticals (furniture, kitchen,
// appliances, lighting, home decor, DIY, garden) are intentionally excluded — they keep
// their product-environment scene-reveal treatment via pick-scene.js.
const ELIGIBLE_VERTICALS = [
  "fashion_apparel", "footwear_accessories", "body_care_beauty", "wellness", "fitness_apparel",
];

// Curated scene families. v1 ships CITY as the template; other families drop in with the
// same shape (anchor + pool + seasons) and need no engine change.
const SCENE_FAMILIES = {
  city: {
    label: "City",
    // Sub-locations the per-clip BEAT draws from at the "exploratory" level.
    pool: [
      "a narrow side street", "an open public square", "a busy high street",
      "a café terrace", "a leafy city park", "a riverside promenade",
    ],
    variations: {
      copenhagen: {
        label: "Copenhagen",
        anchor: "a Copenhagen setting — pastel townhouse facades, cobblestoned streets, cyclists",
        light: " and cool, even Nordic daylight",
        areas: {}, // TODO(jens): map districts / landmarks (e.g. Nyhavn, Strøget, Christianshavn)
      },
      nyc: {
        label: "New York",
        anchor: "a New York City setting — brownstone facades, wide avenues, yellow-cab traffic and tall glass towers",
        light: " under bright directional daylight",
        areas: {
          soho:        { label: "SoHo",            phrase: ", specifically SoHo — cast-iron facades, cobbled streets and boutique storefronts" },
          midtown:     { label: "Midtown",         phrase: ", specifically Midtown — towering glass skyscrapers and wide, busy avenues" },
          fidi:        { label: "Financial Dist.", phrase: ", specifically the Financial District — narrow streets between tall historic and modern towers" },
          brooklyn:    { label: "Brooklyn",        phrase: ", specifically a Brooklyn brownstone neighbourhood — tree-lined stoops and low-rise rowhouses" },
          centralpark: { label: "Central Park",    phrase: ", specifically the edge of Central Park — greenery meeting the Manhattan skyline" },
          flatiron:    { label: "Flatiron",        phrase: ", by the Flatiron Building — the iconic wedge-shaped landmark" },
          timessquare: { label: "Times Square",    phrase: ", at Times Square — bright billboards and dense, bustling crowds" },
          highline:    { label: "High Line",       phrase: ", on the High Line — the elevated park running above the streets" },
        },
      },
      london: {
        label: "London",
        anchor: "a London setting — Georgian terraces, red-brick streets, black cabs",
        light: " and soft grey-blue daylight",
        areas: {}, // TODO(jens): Notting Hill, Shoreditch, Soho, South Bank, Mayfair …
      },
      paris: {
        label: "Paris",
        anchor: "a Paris setting — Haussmann stone facades, café awnings, wrought-iron balconies",
        light: " and warm afternoon light",
        areas: {}, // TODO(jens): Le Marais, Montmartre, Saint-Germain, Eiffel / Trocadéro …
      },
      tokyo: {
        label: "Tokyo",
        anchor: "a Tokyo setting — clean pavements, layered signage, modern-meets-traditional streets",
        light: " and soft overcast light",
        areas: {}, // TODO(jens): Shibuya, Ginza, Shimokitazawa, Asakusa …
      },
    },
  },
};

// Optional season modifier appended to the anchor (keeps the world, changes the season dressing).
const SEASONS = {
  spring: " in spring, with fresh greenery, blossom and bright, soft light",
  summer: " in summer, with full green foliage and warm, bright sunlight",
  autumn: " in autumn, with golden fallen leaves and warm, low light",
  winter: " in winter, with bare trees, crisp cold light and muted tones",
};

// Optional TIME-OF-DAY modifier — overrides the variation's default `light` when set.
const TIMES = [
  { id: "day",    label: "Day",         phrase: " in clear, bright daytime light" },
  { id: "golden", label: "Golden hour", phrase: " at golden hour, with warm, low sunlight and long shadows" },
  { id: "blue",   label: "Blue hour",   phrase: " at blue hour / dusk, with a deep blue sky and lit windows" },
  { id: "night",  label: "Night",       phrase: " at night, lit by street lamps, shopfronts and signage" },
];

// Optional DENSITY / solitude modifier — how busy the street reads.
const DENSITY = [
  { id: "busy",  label: "Busy",  phrase: ", on a busy, crowded street with passers-by and traffic" },
  { id: "quiet", label: "Quiet", phrase: ", on a quiet, near-empty street with only a few people around" },
];

function parseSceneId(sceneId) {
  const [family, variation] = String(sceneId || "").split(":");
  const fam = SCENE_FAMILIES[family];
  if (!fam) return null;
  const v = fam.variations[variation];
  if (!v) return null;
  return { family, variation, fam, v };
}

// Build the anchor + per-clip beats + ready-to-append clauses for a sequence.
// clips = number of ads in the sequence (default 5). tightness ∈ locked|consistent|exploratory.
function resolveSceneClause({ sceneId, tightness, clips, season, area, timeOfDay, density } = {}) {
  const parsed = parseSceneId(sceneId);
  if (!parsed) return { ok: false };
  const { fam, v, variation } = parsed;
  const n = Math.max(1, Math.min(Number(clips) || 5, 12));
  const level = ["locked", "consistent", "exploratory"].includes(tightness) ? tightness : "consistent";
  const geoLabel = v.label;
  // Anchor-level modifiers — all constant across the sequence (they describe the fixed world).
  const areaObj = (v.areas && area && v.areas[area]) || null;
  const timeObj = TIMES.find((t) => t.id === timeOfDay) || null;
  const densityObj = DENSITY.find((d) => d.id === density) || null;
  const areaText = areaObj ? areaObj.phrase : "";
  const lightText = timeObj ? timeObj.phrase : (v.light || "");
  const seasonText = SEASONS[season] || "";
  const densityText = densityObj ? densityObj.phrase : "";
  const anchor = v.anchor + areaText + lightText + seasonText + densityText;

  const LOCK = " The overall scene setting stays consistent across every clip in the sequence — it is unmistakably the same place throughout.";

  const beats = [];
  for (let i = 0; i < n; i++) {
    if (level === "locked") {
      beats.push(" Keep the exact same location and backdrop as the opening clip — the same spot, with only a slight change of camera angle or light.");
    } else if (level === "consistent") {
      beats.push(" Stay within the same part of " + geoLabel + " — the setting and backdrop stay consistent, with only natural variation in camera angle, framing and time of day.");
    } else { // exploratory
      const spot = fam.pool[i % fam.pool.length];
      beats.push(i === 0
        ? (" Open at " + spot + " in " + geoLabel + ".")
        : (" Move to " + spot + " — still clearly the same " + geoLabel + ", with the same architecture, materials and light."));
    }
  }

  const clauses = beats.map((b) => " The scene takes place in " + anchor + "." + b + LOCK);
  return {
    ok: true, sceneId, family: parsed.family, variation, geoLabel, tightness: level,
    area: areaObj ? area : null, timeOfDay: timeObj ? timeObj.id : null, density: densityObj ? densityObj.id : null,
    season: season || null, anchor, beats, clauses,
  };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const body = req.body || {};
  const action = body.action || "list";

  try {
    if (action === "list") {
      // Shape the curated library for the picker (ids, labels, pools, available seasons).
      const families = Object.entries(SCENE_FAMILIES).map(([key, fam]) => ({
        id: key,
        label: fam.label,
        pool: fam.pool,
        variations: Object.entries(fam.variations).map(([vk, v]) => ({
          id: key + ":" + vk,
          label: v.label,
          areas: v.areas ? Object.entries(v.areas).map(([ak, a]) => ({ id: ak, label: a.label })) : [],
        })),
      }));
      return res.status(200).json({
        ok: true,
        families,
        seasons: Object.keys(SEASONS),
        times: TIMES.map((t) => ({ id: t.id, label: t.label })),
        densities: DENSITY.map((d) => ({ id: d.id, label: d.label })),
        levels: ["locked", "consistent", "exploratory"],
        defaultLevel: "consistent",
        eligibleVerticals: ELIGIBLE_VERTICALS,
      });
    }

    if (action === "resolve") {
      const out = resolveSceneClause({
        sceneId: body.sceneId,
        tightness: body.tightness,
        clips: body.clips,
        season: body.season,
        area: body.area,
        timeOfDay: body.timeOfDay,
        density: body.density,
      });
      return res.status(200).json(out);
    }

    return res.status(400).json({ error: "Unknown action: " + action });
  } catch (err) {
    return res.status(500).json({ error: String((err && err.message) || "scenes failed").slice(0, 300) });
  }
}

export { SCENE_FAMILIES, SEASONS, ELIGIBLE_VERTICALS, resolveSceneClause };
