// Resolve only the exact AniList studio; never accept client company names.
const cache = new Map(),
  pending = new Map();
const normalize = (name) =>
  String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
function companyMatch(studio, company) {
  const a = normalize(studio),
    b = normalize(company);
  if (!a || !b) return false;
  // Exact normalized match, or TMDB sometimes includes a legal suffix.
  return a === b || b === a + "co" || b === a + "coltd" || b === a + "inc";
}
async function json(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const headers = {
      Accept: "application/json",
      ...(init.headers || {}),
    };
    const response = await fetch(url, { ...init, headers, signal: controller.signal });
    if (!response.ok) throw new Error("Studio provider unavailable");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
async function vercelLogo(id) {
  // Cloudflare's egress IP is rejected by AniList (403). The Vercel deployment
  // can still verify the AniList studio ID, so use it as the identity fallback.
  const data = await json(`https://apexanime.vercel.app/api/studio-logo?id=${id}`);
  if (!data || data.id !== id || typeof data.name !== "string") return null;
  const logo =
    typeof data.logo === "string" &&
    /^https:\/\/image\.tmdb\.org\/t\/p\//.test(data.logo)
      ? data.logo
      : null;
  return { id, name: data.name, logo };
}
async function tmdbCompanies(name, token, key) {
  const queries = [name, name.replace(/[.。·]/g, " ").trim()].filter(
    (q, i, all) => q && all.indexOf(q) === i,
  );
  for (const query of queries) {
    const params = new URLSearchParams({ query });
    if (!token) params.set("api_key", key);
    try {
      const payload = await json(
        "https://api.themoviedb.org/3/search/company?" + params,
        { headers: token ? { Authorization: "Bearer " + token } : {} },
      );
      const match = (payload.results || []).find(
        (company) =>
          companyMatch(name, company.name) &&
          /^\/[A-Za-z0-9_.-]+\.(png|svg|webp)$/i.test(company.logo_path || ""),
      );
      if (match) return match;
    } catch {
      /* try next query */
    }
  }
  return null;
}
function save(id, data) {
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  cache.set(id, {
    data,
    expires: Date.now() + (data.logo ? 21600000 : 900000),
  });
  return data;
}
async function studioLogo(id) {
  const saved = cache.get(id);
  if (saved && saved.expires > Date.now()) return saved.data;
  if (pending.has(id)) return pending.get(id);
  const request = (async () => {
    let studio;
    try {
      const payload = await json("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "query($id:Int!){Studio(id:$id){id name isAnimationStudio}}",
          variables: { id },
        }),
      });
      studio = payload.data?.Studio;
      if (
        payload.errors?.length ||
        studio?.id !== id ||
        !studio.isAnimationStudio
      )
        throw new Error("Studio unavailable");
    } catch {
      const fallback = await vercelLogo(id).catch(() => null);
      if (!fallback) throw new Error("Studio unavailable");
      return save(id, fallback);
    }
    const token = process.env.TMDB_READ_ACCESS_TOKEN,
      key = process.env.TMDB_API_KEY;
    let logo = null;
    if (token || key) {
      const company = await tmdbCompanies(studio.name, token, key);
      logo = company
        ? "https://image.tmdb.org/t/p/original" + company.logo_path
        : null;
    }
    if (!logo) {
      const fallback = await vercelLogo(id).catch(() => null);
      if (fallback?.logo) logo = fallback.logo;
    }
    return save(id, { id, name: studio.name, logo });
  })();
  pending.set(id, request);
  try {
    return await request;
  } finally {
    pending.delete(id);
  }
}
async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Vary", "Origin");
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET");
    return res.end(JSON.stringify({ error: "Method not allowed" }));
  }
  const url = new URL(req.url, "https://localhost");
  const raw = url.searchParams.get("id");
  const id = Number(raw);
  if (!/^\d+$/.test(raw || "") || !Number.isSafeInteger(id) || id < 1) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: "Invalid studio" }));
  }
  try {
    const data = await studioLogo(id);
    res.setHeader(
      "Cache-Control",
      `public, s-maxage=${data.logo ? 21600 : 900}, stale-while-revalidate=3600`,
    );
    return res.end(JSON.stringify(data));
  } catch {
    // Return a safe empty result so the UI can fall back to the studio name.
    res.statusCode = 200;
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=900");
    return res.end(JSON.stringify({ id, name: null, logo: null }));
  }
}
module.exports = { handler, studioLogo, companyMatch, tmdbCompanies, vercelLogo };
