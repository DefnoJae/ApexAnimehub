// Resolve character and voice actor data from AniList.
// Uses AniList GraphQL with a fallback to Jikan (MAL) when AniList is
// rate-limited or unavailable. The response format is kept stable so the
// React component can depend on it without knowing the source.

const { fetchAniListGraphql } = require("./anilist-api.cjs");

// GraphQL query – fetches anime media with character breakdown
// Schema notes: Character.name is a CharacterName union (use `full`),
// and voiceActors hangs off the CharacterEdge (a list of Staff).
const CHARACTER_QUERY = `
  query ($id: Int) {
    Media(type: ANIME, id: $id) {
      title { romaji english native }
      characters {
        edges {
          node {
            id
            name { full }
            image { large medium }
          }
          voiceActors {
            id
            name { full }
            languageV2
            image { large medium }
          }
        }
      }
    }
  }
`;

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
      { query: CHARACTER_QUERY, variables: { id: animeId } }
    );
    if (!payload.ok) throw new Error("AniList error " + payload.status);
    const data = await payload.json();
    const media = data.data && data.data.Media;
    if (!media || !media.characters) return null;

    // Each edge: { node: { id, name: {full}, image: {large, medium} },
    //             voiceActors: [ { id, name: {full}, languageV2, image: {...} } ] }
    const edges = (media.characters.edges || []).filter((e) => e && e.node);

    const englishVas = [];
    const japaneseVas = [];
    const characters = edges.map((e) => {
      const node = e.node || {};
      const image =
        node.image && node.image.large
          ? node.image.large
          : node.image && node.image.medium
            ? node.image.medium
            : null;
      for (const va of e.voiceActors || []) {
        if (!va) continue;
        const vaImage =
          va.image && va.image.large
            ? va.image.large
            : va.image && va.image.medium
              ? va.image.medium
              : null;
        const entry = {
          name: va.name && va.name.full ? va.name.full : "",
          language: va.languageV2 || "",
          image: vaImage,
        };
        if (entry.language === "English") englishVas.push(entry);
        else if (entry.language === "Japanese") japaneseVas.push(entry);
      }
      return {
        id: node.id,
        name: node.name && node.name.full ? node.name.full : "",
        image,
      };
    });

    const dedupe = (arr, getKey) => {
      const seen = new Set();
      return arr.filter((item) => {
        const k = getKey(item);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };

    return {
      title: media.title,
      characters: characters.map((c) => ({
        id: c.id,
        name: c.name,
        nativeName: "",
        kanji: "",
        image: c.image,
        popularity: 0,
        englishVAs: dedupe(englishVas, (v) => v.name),
        japaneseVAs: dedupe(japaneseVas, (v) => v.name),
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
