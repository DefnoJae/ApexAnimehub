// Resolve character and voice actor data from AniList.
// Uses AniList GraphQL with a fallback to Jikan (MAL) when AniList is
// rate‑limited or unavailable.  The response format is kept stable so the
// React component can depend on it without knowing the source.

const { fetchAniListGraphql } = require("./anilist-api.cjs");

// ---------------------------------------------------------------------------
// GraphQL query – fetches anime media with character breakdown
// ---------------------------------------------------------------------------
const CHARACTER_QUERY = `
  query ($id: Int) {
    Media(type: ANIME, id: $id) {
      title { romaji english native }
      characters {
        edges {
          node {
            id
            name
            nativeName
            kanji
            image { large medium }
            popularity
          }
          voiceActors {
            edges {
              node {
                name
                nativeName
                language
                role
                image { large medium }
              }
            }
          }
        }
      }
      averageScore
    }
  }
`;

// ---------------------------------------------------------------------------
// Normalise helpers (same style as studios.cjs)
// ---------------------------------------------------------------------------
function normalize(str) {
  return String(str || "")
    .normalize("NFKD")
    .replace(/\u0300-\u036f/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function voiceActorMatch(va, language) {
  const lang = (va.language || "").toUpperCase();
  return language.some((l) => lang === l || lang.startsWith(l));
}

// ---------------------------------------------------------------------------
// Cache – per‑anime, 10 min TTL, 50‑entry LRU
// ---------------------------------------------------------------------------
const charCache = new Map(),
  charPending = new Map();

function cullCache() {
  if (charCache.size > 50) {
    const keys = Array.from(charCache.keys());
    charCache.delete(keys[0]);
  }
}

function getCached(id) {
  const entry = charCache.get(id);
  if (entry && entry.expires > Date.now()) return entry.data;
  return null;
}

function setCached(id, data) {
  cullCache();
  charCache.set(id, { data, expires: Date.now() + 600_000 }); // 10 min
}

// ---------------------------------------------------------------------------
// Core: fetch character data from one source; returns null on failure
// ---------------------------------------------------------------------------
async function fetchFromAniList(animeId) {
  try {
    const payload = await fetchAniListGraphql(
      undefined,
      JSON.stringify({ query: CHARACTER_QUERY, variables: { id: animeId } })
    );
    if (!payload.ok) throw new Error("AniList error " + payload.status);
    const data = await payload.json();
    const media = data.data?.Media;
    if (!media || !media.characters) return null;

    const chars = media.characters.edges.map((e) => e.node);
    const vas = chars.flatMap((c) =>
      c.voiceActors?.edges?.map((va) => va.node).filter((v) => v) || []
    );

    // Separate English and Japanese voice actors
    const englishVas = vas.filter((va) => voiceActorMatch(va, ["EN", "ENG"]));
    const japaneseVas = vas.filter((va) => voiceActorMatch(va, ["JA", "JPN"]));

    // Deduplicate by name (keep first occurrence)
    const dedupe = (arr, getKey) => {
      const seen = new Set();
      return arr.filter((item) => {
        const k = getKey(item);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };

    const enrich = (arr, imgKey) =>
      arr.map((va) => ({
        name: va.name,
        role: va.role || "",
        language: va.language || "",
        image:
          va.image && va.image[imgKey]
            ? va.image[imgKey]
            : null,
      }));

    return {
      title: media.title,
      characters: chars.map((c) => ({
        id: c.id,
        name: c.name,
        nativeName: c.nativeName || "",
        kanji: c.kanji || "",
        image:
          c.image && c.image.large
            ? c.image.large
            : c.image && c.image.medium
              ? c.image.medium
            : null,
        popularity: c.popularity || 0,
        englishVAs: enrich(dedupe(englishVas, (v) => normalize(v.name)), "large"),
        japaneseVAs: enrich(dedupe(japaneseVas, (v) => normalize(v.name)), "large"),
      })),
    };
  } catch (err) {
    console.error("character fetch AniList failed", animeId, err);
    return null;
  }
}

async function fetchFromJikan(animeId) {
  // Jikan v4 fallback – basic character info only
  try {
    const res = await fetch(
      `https://api.jikan.moe/v4/anime/${animeId}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) throw new Error("Jikan error " + res.status);
    const data = await res.json();
    const malChars = data.data?.characters || [];
    // Very lightweight mapping – just name + image, no VA info
    return {
      title: {
        romaji: data.title,
        english: data.title_english,
        native: data.title_japanese,
      },
      characters: malChars.map((c) => ({
        id: c.mal_id,
        name: c.name,
        nativeName: "",
        kanji: "",
        image:
          c.images && c.images.jpg && c.images.jpg.image_url
            ? c.images.jpg.image_url
            : null,
        popularity: 0,
        englishVAs: [],
        japaneseVAs: [],
      })),
    };
  } catch (err) {
    console.error("character fetch Jikan failed", animeId, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public handler
// ---------------------------------------------------------------------------
async function handler(req) {
  const url = new URL(req.url, "https://localhost");
  const rawId = url.searchParams.get("id");
  if (!/^\d+$/.test(rawId || "") || !Number.isSafeInteger(Number(rawId)) || Number(rawId) < 1) {
    return new Response(
      JSON.stringify({ error: "Invalid anime ID" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  const animeId = Number(rawId);

  // Check cache first
  const cached = getCached(animeId);
  if (cached) return new Response(JSON.stringify(cached), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, s-maxage=600, stale-while-revalidate=300" },
  });

  // Avoid concurrent identical requests
  if (charPending.has(animeId)) {
    return charPending.get(animeId).then((res) => res);
  }

  const requestPromise = (async () => {
    // 1️⃣ Try AniList first
    const data = await fetchFromAniList(animeId);
    if (data && data.characters.length > 0) {
      setCached(animeId, data);
      return new Response(JSON.stringify(data), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, s-maxage=600, stale-while-revalidate=300",
        },
      });
    }
    // 2️⃣ Fallback to Jikan
    const fallback = await fetchFromJikan(animeId);
    if (fallback) {
      setCached(animeId, fallback);
      return new Response(JSON.stringify(fallback), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, s-maxage=600, stale-while-revalidate=300",
        },
      });
    }
    // 3️⃣ Empty result – return structure with no characters
    return new Response(
      JSON.stringify({
        title: { romaji: "", english: "", native: "" },
        characters: [],
      }),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=10",
        },
      }
    );
  })();

  charPending.set(animeId, requestPromise);
  try {
    return requestPromise;
  } finally {
    charPending.delete(animeId);
  }
}

module.exports = { handler };