const cache = new Map();
const pending = new Map();
const CACHE_TTL = 30 * 60 * 1000;
const PAGE_SIZE = 25;
const MAX_PAGE = 1000;

function clean(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/~~([\s\S]*?)~~/g, "$1")
    .replace(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/gi, "")
    .replace(/https?:\/\/[^\s)]+?\.(?:png|jpe?g|gif|webp|avif|bmp|svg)(?:\?[^\s)]*)?/gi, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/`{1,3}([^`]+)`{1,3}/g, "$1")
    .replace(/[*_>#]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isSpoilerText(text, summary) {
  const joined = text + " " + summary;
  if (/spoiler\s*free|free\s+of\s+spoilers|no\s+spoiler/i.test(joined)) return false;
  return /spoiler/i.test(joined);
}

function normalize(node) {
  const body = clean(node && node.body);
  const summary = clean(node && node.summary);
  const text = body || summary;
  if (!text) return null;
  const created = Number(node && node.createdAt);
  const score = Number(node && node.score);
  return {
    id: Number(node && node.id) || 0,
    user: String((node && node.user && node.user.name) || "AniList user"),
    url: typeof (node && node.siteUrl) === "string" ? node.siteUrl : "",
    score: Number.isFinite(score) && score > 0 ? Math.round(score / 10) : null,
    date: Number.isFinite(created) && created > 0 ? new Date(created * 1000).toISOString() : "",
    spoiler: isSpoilerText(text, summary),
    helpful: Number.isFinite(Number(node && node.rating)) ? Number(node.rating) : 0,
    text,
    summary,
  };
}

const QUERY = `query($id:Int,$page:Int,$perPage:Int){
  Media(id:$id,type:ANIME){
    id
    reviews(page:$page,perPage:$perPage,sort:RATING_DESC){
      pageInfo{hasNextPage currentPage}
      nodes{
        id summary score rating siteUrl createdAt
        user{name}
        body(asHtml:false)
      }
    }
  }
}`;

async function fetchReviews(anilistId, page) {
  const key = anilistId + ":" + page;
  const saved = cache.get(key);
  if (saved && Date.now() - saved.at < CACHE_TTL) return saved.value;
  if (pending.has(key)) return pending.get(key);

  const task = (async () => {
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { id: anilistId, page, perPage: PAGE_SIZE } }),
    });
    const body = await response.text();
    let data = null;
    try {
      data = body ? JSON.parse(body) : null;
    } catch {}
    if (!response.ok) {
      const err = new Error("AniList reviews unavailable (" + response.status + "): " + body.slice(0, 180));
      err.status = response.status;
      throw err;
    }
    if (!data || (Array.isArray(data.errors) && data.errors.length)) {
      throw new Error("AniList GraphQL error while loading reviews");
    }
    const media = data.data && data.data.Media;
    const reviewData = media && media.reviews;
    if (!media || !reviewData || !Array.isArray(reviewData.nodes)) {
      throw new Error("AniList review data was incomplete");
    }
    const value = {
      reviews: reviewData.nodes.map(normalize).filter(Boolean),
      pagination: {
        hasNextPage: !!(reviewData.pageInfo && reviewData.pageInfo.hasNextPage),
        page: Number(reviewData.pageInfo && reviewData.pageInfo.currentPage) || page,
      },
    };
    if (cache.size >= 300) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => pending.delete(key));

  pending.set(key, task);
  return task;
}

async function handler(req, res) {
  const url = new URL(req.url, "https://localhost");
  const idValue = url.searchParams.get("anilistId") || url.searchParams.get("id") || "";
  const pageValue = url.searchParams.get("page") || "1";
  const anilistId = Number(idValue);
  const requestedPage = Number(pageValue);
  if (!/^\d+$/.test(idValue) || !Number.isSafeInteger(anilistId) || anilistId <= 0) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Invalid AniList id" }));
  }
  if (!/^\d+$/.test(pageValue) || !Number.isSafeInteger(requestedPage) || requestedPage <= 0) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Invalid review page" }));
  }
  const page = Math.min(requestedPage, MAX_PAGE);
  try {
    const value = await fetchReviews(anilistId, page);
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400",
    });
    return res.end(JSON.stringify(value));
  } catch (error) {
    console.error("AniList reviews proxy failed:", error instanceof Error ? error.message : String(error));
    res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ error: "AniList reviews unavailable" }));
  }
}

module.exports = { handler, fetchReviews, normalize };
