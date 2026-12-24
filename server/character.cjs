const { fetchAniListGraphql } = require("./anilist-api.cjs");

const cache = new Map();
const pending = new Map();
const TTL = 10 * 60 * 1000;
const query = `query($id:Int){Media(id:$id,type:ANIME){characters(sort:ROLE,perPage:50){edges{role node{id name{full native}image{large medium}}voiceActors{id name{full}languageV2 image{large medium}}}}}}`;

const image = (value) => value?.large || value?.medium || null;
const actor = (value) => ({ id: value.id, name: value.name?.full || "Unknown actor", image: image(value.image) });

async function fromAniList(id) {
  const response = await fetchAniListGraphql(undefined, { query, variables: { id } });
  if (!response.ok) throw new Error(`AniList returned ${response.status}`);
  const result = await response.json();
  const edges = result?.data?.Media?.characters?.edges || [];
  return edges.filter((edge) => edge?.node?.id).map((edge) => ({
    id: edge.node.id,
    name: edge.node.name?.full || "Unknown character",
    nativeName: edge.node.name?.native || "",
    image: image(edge.node.image),
    role: edge.role === "MAIN" ? "Main" : edge.role === "SUPPORTING" ? "Supporting" : "",
    englishVAs: (edge.voiceActors || []).filter((va) => va?.languageV2 === "English").map(actor),
    japaneseVAs: (edge.voiceActors || []).filter((va) => va?.languageV2 === "Japanese").map(actor),
  }));
}

async function fromJikan(malId) {
  if (!Number.isSafeInteger(malId) || malId < 1) return [];
  const response = await fetch(`https://api.jikan.moe/v4/anime/${malId}/characters`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return [];
  const result = await response.json();
  return (result?.data || []).map((entry) => ({
    id: entry.character?.mal_id,
    name: entry.character?.name || "Unknown character",
    nativeName: entry.character?.name_kanji || "",
    image: entry.character?.images?.jpg?.image_url || null,
    role: entry.role === "Main" ? "Main" : "Supporting",
    englishVAs: [],
    japaneseVAs: (entry.voice_actors || []).filter((va) => va.language === "Japanese").map((va) => ({ id: va.person?.mal_id, name: va.person?.name || "Unknown actor", image: va.person?.images?.jpg?.image_url || null })),
  })).filter((entry) => entry.id);
}

async function resolve(id, malId) {
  try {
    const characters = await fromAniList(id);
    if (characters.length) return { characters };
  } catch {}
  return { characters: await fromJikan(malId) };
}

async function handler(req, res) {
  const url = new URL(req.url, "https://localhost");
  const id = Number(url.searchParams.get("id"));
  const malId = Number(url.searchParams.get("malId"));
  if (!Number.isSafeInteger(id) || id < 1) { res.statusCode = 400; return res.end(JSON.stringify({ error: "Invalid anime id" })); }
  const key = `${id}:${Number.isSafeInteger(malId) ? malId : 0}`;
  const hit = cache.get(key);
  let task = hit?.expires > Date.now() ? Promise.resolve(hit.data) : pending.get(key);
  if (!task) {
    task = resolve(id, malId).then((data) => { cache.set(key, { data, expires: Date.now() + TTL }); return data; });
    pending.set(key, task);
    task.finally(() => pending.delete(key));
  }
  const data = await task;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=300");
  res.end(JSON.stringify(data));
}
module.exports = { handler };
