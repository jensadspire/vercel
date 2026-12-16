// api/scenes.js
// ─────────────────────────────────────────────────────────────────────────────
// Lifestyle Scene library + resolver for the Sequential Ad Builder (isolated, additive).
//
// A "Lifestyle Scene" is a SEQUENCE-LEVEL CONSTANT — the world a persona/product moves
// through across a row of ads — mirroring the persona constant. It is NOT the product-
// environment scene that pick-scene.js serves for the automated feed flow; that one stays
// untouched.
//
// HIERARCHY (v2 — multi-theme):
//   THEME (family)  → City, Holiday, Concert & Festival, Kids Play, Active Vacation,
//                     Bathroom, Party …                         ← top tier (column B)
//     SCENE (variation) → e.g. City: NYC / Paris; Holiday: Beach / Bazaar …
//       REFINEMENTS     → area/landmark + time-of-day + street  (City only for now;
//                         other themes are scene-level until their refinements are mapped)
//
// Consistency model:
//   • ANCHOR — the locked "world" descriptor, appended to EVERY clip so re-anchoring bounds
//              drift to the same world (like the persona IDENTITY clause).
//   • BEAT   — the per-clip vantage, amplitude set by the 3-level tightness control:
//                locked | consistent | exploratory.
//              City roams a curated sub-LOCATION pool; other themes roam camera VANTAGES
//              (GENERIC_POOL) so the setting itself never breaks.
//
// Endpoints (POST body.action): list | resolve. Fail-safe: unknown scene → { ok:false }.
// ─────────────────────────────────────────────────────────────────────────────

const ELIGIBLE_VERTICALS = [
  "fashion_apparel", "footwear_accessories", "body_care_beauty", "wellness", "fitness_apparel",
];

// Exploratory fallback for themes without their own sub-location pool: shift the VANTAGE,
// never the place — so the setting stays unmistakably constant.
const GENERIC_POOL = [
  "a wider establishing angle",
  "a closer three-quarter angle",
  "a different corner of the same setting",
  "a reverse angle",
  "a low, dynamic hero angle",
  "a side-on tracking angle",
];

// Curated scene families (themes). City is the fully-refined template; the lifestyle themes
// drop in with the same shape and need no engine change. `refine:true` means the theme offers
// landmark/time/street refinements (City only for now). `suit` = the "suitable for" hint.
const SCENE_FAMILIES = {
  city: {
    label: "City",
    suit: "Fashion of all kinds",
    refine: true,
    pool: [
      "a narrow side street", "an open public square", "a busy high street",
      "a café terrace", "a leafy city park", "a riverside promenade",
    ],
    variations: {
      copenhagen: {
        label: "Copenhagen",
        anchor: "a Copenhagen setting — pastel townhouse facades, cobblestoned streets, cyclists",
        light: " and cool, even Nordic daylight",
        areas: {
          nyhavn:        { label: "Nyhavn",         phrase: ", specifically Nyhavn — colourful canal-side townhouses, wooden boats and quayside cafés" },
          stroget:       { label: "Strøget",        phrase: ", specifically Strøget — the lively pedestrian shopping street and its open squares" },
          christianshavn:{ label: "Christianshavn", phrase: ", specifically Christianshavn — quiet canals, houseboats and low historic facades" },
          vesterbro:     { label: "Vesterbro",      phrase: ", specifically Vesterbro — hip streets, cafés and a creative, youthful feel" },
          norrebro:      { label: "Nørrebro",       phrase: ", specifically Nørrebro — multicultural streets, markets and leafy pockets" },
          frederiksberg: { label: "Frederiksberg",  phrase: ", specifically Frederiksberg — leafy boulevards, elegant residences and parkland" },
          kongens:       { label: "Kongens Nytorv", phrase: ", at Kongens Nytorv — a grand historic square ringed by stately buildings" },
          lakes:         { label: "The Lakes",      phrase: ", specifically The Lakes — calm waterside paths rimming the city centre" },
        },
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
        areas: {
          oxfordst:    { label: "Oxford Street",     phrase: ", specifically Oxford Street — grand department-store facades, red buses and busy shopping crowds" },
          soho:        { label: "Soho",              phrase: ", specifically Soho — narrow streets, neon signs, cafés and a lively creative buzz" },
          nottinghill: { label: "Notting Hill",      phrase: ", specifically Notting Hill — pastel-painted townhouses, flower stalls and quiet mews" },
          shoreditch:  { label: "Shoreditch",        phrase: ", specifically Shoreditch — brick warehouses, street art and an edgy East-End feel" },
          southbank:   { label: "South Bank",        phrase: ", specifically the South Bank — the Thames riverside, promenades and skyline views" },
          mayfair:     { label: "Mayfair",           phrase: ", specifically Mayfair — elegant Georgian townhouses, upscale boutiques and garden squares" },
          hydepark:    { label: "Hyde Park",         phrase: ", specifically Hyde Park — open green parkland, tree-lined paths and the city beyond" },
          piccadilly:  { label: "Piccadilly Circus", phrase: ", at Piccadilly Circus — bright billboards, the fountain and bustling crowds" },
        },
      },
      paris: {
        label: "Paris",
        anchor: "a Paris setting — Haussmann stone facades, café awnings, wrought-iron balconies",
        light: " and warm afternoon light",
        areas: {
          champs:    { label: "Champs-Élysées",    phrase: ", specifically the Champs-Élysées — the grand tree-lined avenue toward the Arc de Triomphe" },
          vendome:   { label: "Place Vendôme",     phrase: ", specifically Place Vendôme — elegant classical facades and luxury storefronts" },
          latin:     { label: "Latin Quarter",     phrase: ", specifically the Latin Quarter — narrow medieval streets, bookshops and café terraces" },
          montmartre:{ label: "Montmartre",        phrase: ", specifically Montmartre — cobbled hilltop lanes, artists' squares and Sacré-Cœur above" },
          marais:    { label: "Le Marais",         phrase: ", specifically Le Marais — historic mansions, trendy boutiques and narrow stone streets" },
          stgermain: { label: "Saint-Germain",     phrase: ", specifically Saint-Germain-des-Prés — classic cafés, galleries and Left-Bank charm" },
          eiffel:    { label: "Eiffel / Trocadéro",phrase: ", by the Eiffel Tower and Trocadéro — the iconic iron tower across the Seine" },
          canal:     { label: "Canal St-Martin",   phrase: ", specifically Canal Saint-Martin — iron footbridges, tree-lined quays and a relaxed vibe" },
        },
      },
      tokyo: {
        label: "Tokyo",
        anchor: "a Tokyo setting — clean pavements, layered signage, modern-meets-traditional streets",
        light: " and soft overcast light",
        areas: {
          shibuya:    { label: "Shibuya",       phrase: ", specifically Shibuya — the famous scramble crossing, giant screens and dense crowds" },
          ginza:      { label: "Ginza",         phrase: ", specifically Ginza — upscale department stores, sleek facades and wide boulevards" },
          shinjuku:   { label: "Shinjuku",      phrase: ", specifically Shinjuku — towering neon, bustling streets and skyscrapers" },
          asakusa:    { label: "Asakusa",       phrase: ", specifically Asakusa — the Sensō-ji temple, traditional streets and red lanterns" },
          harajuku:   { label: "Harajuku",      phrase: ", specifically Harajuku — colourful youth fashion, Takeshita Street and quirky storefronts" },
          shimokita:  { label: "Shimokitazawa", phrase: ", specifically Shimokitazawa — narrow lanes, vintage shops and a bohemian feel" },
          akihabara:  { label: "Akihabara",     phrase: ", specifically Akihabara — bright electronics signage, anime stores and buzzing energy" },
          omotesando: { label: "Omotesandō",    phrase: ", specifically Omotesandō — a tree-lined avenue of flagship designer boutiques" },
        },
      },
    },
  },

  holiday: {
    label: "Holiday",
    suit: "Holiday fashion",
    variations: {
      beach:          { label: "Beach",             anchor: "a sunny beach setting — soft golden sand, rolling turquoise surf and a wide open horizon", light: " under bright, warm sunshine" },
      promenade:      { label: "Beach promenade",   anchor: "a seaside promenade — a palm-lined boardwalk, pastel beachfront facades and strolling holidaymakers", light: " under bright coastal sunlight" },
      medtown:        { label: "Mediterranean town",anchor: "a Mediterranean old town — whitewashed walls, blue shutters, bougainvillea and narrow sunlit lanes", light: " in warm southern light" },
      seaview:        { label: "Sea view",          anchor: "a clifftop sea-view terrace — endless blue water meeting the sky, sun loungers and a glinting coastline", light: " under bright midday sun" },
      bazaar:         { label: "Bazaar",            anchor: "a vibrant open-air bazaar — colourful stalls, hanging textiles, lanterns and bustling market lanes", light: " in warm, dappled light" },
      mountaintrail:  { label: "Mountain trail",    anchor: "a sun-warmed mountain trail — pine slopes, distant peaks and a winding path", light: " under clear alpine light" },
    },
  },

  concert: {
    label: "Concert & Festival",
    suit: "Gen Z fashion",
    variations: {
      openspace:   { label: "Open space",      anchor: "an open-air festival field — a wide grassy ground, a distant main stage, flags and festival crowds", light: " under bright festival daylight" },
      camparea:    { label: "Camp area",       anchor: "a festival camping area — rows of colourful tents, string lights and a relaxed campground", light: " in warm late-afternoon light" },
      frontrow:    { label: "Front concert row",anchor: "the front row of a live concert — a towering stage, bright stage lights and an energised crowd close behind", light: " under dramatic concert lighting" },
      emptystage:  { label: "Empty concert stage",anchor: "an empty concert stage — a vast lit stage, scaffolding, speaker stacks and an open standing floor", light: " under moody stage lighting" },
      fleamarket:  { label: "Flea market",     anchor: "an open-air flea market — vintage stalls, crates of records, racks of clothes and browsing crowds", light: " in warm daytime light" },
      foodvillage: { label: "Food village",    anchor: "a festival food village — food trucks, string lights, picnic benches and drifting steam", light: " in warm golden-hour light" },
    },
  },

  kids: {
    label: "Kids Play",
    suit: "Kids clothing",
    variations: {
      forest:          { label: "Forest adventure",     anchor: "a woodland adventure — winding forest paths, tall trees and children exploring nature", light: " in dappled daylight through the canopy" },
      playground:      { label: "Playground fun",       anchor: "a lively playground — slides, climbing frames and swings full of movement", light: " under bright, cheerful daylight" },
      meadow:          { label: "Meadow & countryside", anchor: "an open meadow and countryside — tall grass, wildflowers and rolling open fields", light: " in soft, warm sunshine" },
      mountainexp:     { label: "Mountain exploration", anchor: "a mountain exploration — hiking trails, rocks and sweeping mountain landscapes", light: " under crisp, clear light" },
      backyard:        { label: "Backyard adventure",   anchor: "a backyard adventure — a treehouse, garden, grass and casual play", light: " in warm afternoon light" },
      snowday:         { label: "Snow day",             anchor: "a snow day — a snow-covered landscape, winter play and warm bundled clothing", light: " under bright, cold winter light" },
      naturediscovery: { label: "Nature discovery",     anchor: "a nature discovery scene — streams, rocks, insects and leaves to explore", light: " in gentle natural light" },
      autumnpark:      { label: "Autumn park",          anchor: "an autumn park — golden leaves, winding paths and seasonal colour", light: " in warm, low autumn light" },
      beachdunes:      { label: "Beach & sand dunes",   anchor: "a beach and sand dunes — soft sand, dunes and a gentle shoreline to explore", light: " under bright coastal sun" },
      rainyday:        { label: "Rainy day & puddles",  anchor: "a playful rainy day — rain boots, puddles and wet streets", light: " in soft, overcast rain light" },
    },
  },

  active: {
    label: "Active Vacation",
    suit: "Outdoor clothing",
    variations: {
      alpine:       { label: "Alpine mountain trail", anchor: "a dramatic alpine trail — towering mountain peaks, rugged terrain and hiking paths", light: " under crisp, bright mountain light" },
      mistyforest:  { label: "Misty forest",          anchor: "a misty forest — dense woodland, drifting fog and moss-covered trees", light: " in soft, diffused light" },
      rainycity:    { label: "Rainy city streets",    anchor: "rainy city streets — wet pavement, umbrellas and urban rainwear", light: " under grey, rain-soaked light" },
      coastalcliffs:{ label: "Coastal cliffs",        anchor: "windswept coastal cliffs — crashing waves, rugged headland and a dramatic coastline", light: " under bright, blustery light" },
      nordic:       { label: "Nordic wilderness",     anchor: "a Nordic wilderness — Scandinavian lakes, pine forest and open sky", light: " in cool, clear northern light" },
      snowresort:   { label: "Snowy mountain resort", anchor: "a snowy mountain resort — snow-covered slopes and a crisp winter-sports atmosphere", light: " under bright alpine snow-light" },
      countryside:  { label: "Countryside adventure", anchor: "a countryside adventure — open fields, rolling hills and quiet country roads", light: " in soft, warm daylight" },
      rockyterrain: { label: "Rocky hiking terrain",  anchor: "rocky hiking terrain — boulder trails, uneven ground and rugged nature", light: " under clear, hard light" },
      autumnwood:   { label: "Autumn woodland",       anchor: "an autumn woodland — golden leaves, earthy tones and cool air", light: " in warm, low autumn light" },
      lakeside:     { label: "Lakeside exploration",  anchor: "a lakeside exploration — a mountain lake, wooden piers and peaceful nature", light: " in calm, clear light" },
    },
  },

  bathroom: {
    label: "Bathroom",
    suit: "Beauty & skincare",
    variations: {
      minimalist:      { label: "Minimalist bathroom",   anchor: "a minimalist bathroom — clean lines, marble surfaces and natural light", light: " in soft, bright daylight" },
      luxuryspa:       { label: "Luxury spa",            anchor: "a luxury spa — a serene wellness atmosphere with towels, candles and calm", light: " in warm, soft light" },
      botanical:       { label: "Botanical garden",      anchor: "a botanical setting — green leaves, flowers and natural ingredients", light: " in fresh, natural light" },
      vanity:          { label: "Morning vanity",        anchor: "a morning vanity — a bedroom vanity set for a soft morning routine", light: " in gentle morning sunlight" },
      marblestudio:    { label: "Marble studio",         anchor: "a marble studio — elegant marble surfaces for premium product presentation", light: " under clean, even studio light" },
      tropical:        { label: "Tropical wellness",     anchor: "a tropical wellness setting — tropical plants, natural textures and a warm atmosphere", light: " in warm, diffused light" },
      waterstone:      { label: "Water & stone",         anchor: "a water-and-stone setting — water droplets, smooth stones and a fresh, pure aesthetic", light: " in cool, clean light" },
      sunlitbedroom:   { label: "Sunlit bedroom",        anchor: "a sunlit bedroom — soft bedding, morning light and a calm lifestyle feel", light: " in warm morning light" },
      apothecary:      { label: "Apothecary setting",    anchor: "an apothecary setting — glass bottles, herbs and a natural skincare atmosphere", light: " in soft, warm light" },
      hotelbath:       { label: "Luxury hotel bathroom", anchor: "a luxury hotel bathroom — premium fittings, elegant interiors and an upscale feel", light: " under warm, refined light" },
    },
  },

  party: {
    label: "Party",
    suit: "Party dresses",
    variations: {
      rooftop:    { label: "Rooftop cocktail party", anchor: "a rooftop cocktail party — a glittering city skyline, evening drinks and a sophisticated crowd", light: " in warm evening light" },
      ballroom:   { label: "Luxury ballroom",        anchor: "a luxury ballroom — chandeliers, elegant interiors and a formal occasion", light: " under warm, glamorous light" },
      gardenparty:{ label: "Garden party",           anchor: "a garden party — a green garden, flowers and an elegant outdoor gathering", light: " in soft afternoon light" },
      nightclub:  { label: "Nightclub glamour",      anchor: "a nightclub — neon lights, a dark backdrop and an energetic atmosphere", light: " under vivid, coloured club lighting" },
      wedding:    { label: "Wedding celebration",    anchor: "a wedding celebration — a romantic venue with elegant decorations", light: " in warm, soft light" },
      champagne:  { label: "Champagne lounge",       anchor: "a champagne lounge — a luxury lounge with warm lighting and an upscale setting", light: " in warm, golden light" },
      citynight:  { label: "City night out",         anchor: "a city night out — illuminated streets and vibrant urban nightlife", light: " under bright city night-lights" },
      festive:    { label: "Festive holiday party",  anchor: "a festive holiday party — Christmas lights and festive decorations", light: " in warm, twinkling light" },
      redcarpet:  { label: "Red carpet event",       anchor: "a red-carpet event — a glamorous entrance under dramatic lighting", light: " under bright, dramatic light" },
      sunsetbeach:{ label: "Sunset beach party",     anchor: "a sunset beach party — a beach at sunset with a relaxed, festive mood", light: " in warm golden-hour light" },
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

// Optional DENSITY / solitude modifier.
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
function resolveSceneClause({ sceneId, tightness, clips, season, area, timeOfDay, density } = {}) {
  const parsed = parseSceneId(sceneId);
  if (!parsed) return { ok: false };
  const { fam, v, variation } = parsed;
  const n = Math.max(1, Math.min(Number(clips) || 5, 12));
  const level = ["locked", "consistent", "exploratory"].includes(tightness) ? tightness : "consistent";
  const geoLabel = v.label;
  // Anchor-level modifiers — constant across the sequence (they describe the fixed world).
  const areaObj = (v.areas && area && v.areas[area]) || null;
  const timeObj = TIMES.find((t) => t.id === timeOfDay) || null;
  const densityObj = DENSITY.find((d) => d.id === density) || null;
  const areaText = areaObj ? areaObj.phrase : "";
  const lightText = timeObj ? timeObj.phrase : (v.light || "");
  const seasonText = SEASONS[season] || "";
  const densityText = densityObj ? densityObj.phrase : "";
  const anchor = v.anchor + areaText + lightText + seasonText + densityText;

  const LOCK = " The overall scene setting stays consistent across every clip in the sequence — it is unmistakably the same place throughout.";

  // City roams real sub-locations; other themes roam camera vantages so the place never breaks.
  const usingLocations = Array.isArray(fam.pool) && fam.pool.length > 0;
  const pool = usingLocations ? fam.pool : GENERIC_POOL;

  const beats = [];
  for (let i = 0; i < n; i++) {
    if (level === "locked") {
      beats.push(" Keep the exact same spot and backdrop as the opening clip — only a slight change of camera angle or light.");
    } else if (level === "consistent") {
      beats.push(" Stay within the same setting and backdrop, with only natural variation in camera angle, framing and light.");
    } else { // exploratory
      const spot = pool[i % pool.length];
      if (usingLocations) {
        beats.push(i === 0
          ? (" Open at " + spot + " in " + geoLabel + ".")
          : (" Move to " + spot + " — still clearly the same " + geoLabel + ", with the same architecture, materials and light."));
      } else {
        beats.push(i === 0
          ? (" Establish the " + geoLabel + " setting with an opening shot.")
          : (" Shift to " + spot + " — keep it unmistakably the same " + geoLabel + " setting, same materials, textures and light."));
      }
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
      const families = Object.entries(SCENE_FAMILIES).map(([key, fam]) => ({
        id: key,
        label: fam.label,
        suit: fam.suit || "",
        refine: !!fam.refine,
        pool: fam.pool || [],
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
