// Resolve character and voice actor data from AniList.
// Uses AniList GraphQL with a fallback to Jikan (MAL) when AniList is
// rate-limited or unavailable. The response format is kept stable so the
// React component can depend on it without knowing the source.

const { fetchAniListGraphql } = require("./anilist-api.cjs");

// GraphQL query – fetches anime media with character breakdown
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

function normalize(str) {
  return String(str || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function voiceActorMatch(va, language) {
  const lang = (va.language || "").toUpperCase();
  return language.some((l) => lang === l || lang.startsWith(l));
}

// Cache – per-anime, 10 min TTL, 50-entry LRU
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
  charCache.set(id, { data, expires: Date.now() + 600_000 }); // 10 min
}

async function fetchFromAniList(animeId) {
  try {
    const payload = await fetchAniListGraphql(
      undefined,
      JSON.stringify({ query: CHARACTER_QUERY, variables: { id: animeId } })
    );
    if (!payload.ok) throw new Error("AniList error " + payload.status);
    const data = await payload.json();
    const media = data.data && data.data.Media;
    if (!media || !media.characters) return null;

    const chars = media.characters.edges.map((e) => e.node);
    const vas = chars
      .flatMap((c) => (c.voiceActors && c.voiceActors.edges
        ? c.voiceActors.edges.map((va) => va.node).filter((v) => v)
        : []));

    const englishVas = vas.filter((va) => voiceActorMatch(va, ["EN", "ENG"]));
    const japaneseVas = vas.filter((va) => voiceActorMatch(va, ["JA", "JPN"]));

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
        image: va.image && va.image[imgKey] ? va.image[imgKey] : null,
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
  try {
    const res = await fetch(
      "https://api.jikan.moe/v4/anime/" + animeId,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) throw new Error("Jikan error " + res.status);
    const data = await res.json();
    const malChars = (data && data.data && data.data.characters) || [];
    return {
      title: {
        romaji: data && data.title,
        english: data && data.title_english,
        native: data && data.title_japanese,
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

async function resolveCharacters(animeId) {
  let data = await fetchFromAniList(animeId);
  if (data && data.characters.length > 0) return data;
  const fallback = await fetchFromJikan(animeId);
  if (fallback) return fallback;
  return { title: { romaji: "", english: "", native: "" }, characters: [] };
}

// Node-style request handler (req, res)
async function handler(req, res) {
  const url = new URL(req.url, "https://localhost");
  const rawId = url.searchParams.get("id");
  if (!/^\d+$/.test(rawId || "") || !Number.isSafeInteger(Number(rawId)) || Number(rawId) < 1) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ error: "Invalid anime ID" }));
  }
  const animeId = Number(rawId);

  const respond = (data) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=300");
    res.end(JSON.stringify(data));
  };

  let task = charPending.get(animeId);
  if (!task) {
    task = (async () => {
      let data = getCached(animeId);
      if (!data) {
        data = await resolveCharacters(animeId);
        setCached(animeId, data);
      }
      return data;
    })();
    charPending.set(animeId, task);
    task.finally(() => charPending.delete(animeId));
  }
  return task.then(
    respond,
    (err) => {
      console.error("character request failed", animeId, err);
      respond({ title: { romaji: "", english: "", native: "" }, characters: [] });
    }
  );
}

module.exports = { handler };
