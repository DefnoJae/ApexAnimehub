const cache = new Map();
const pending = new Map();
const DAY = 6 * 60 * 60 * 1000;

function clean(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\\n/g, "\n")
    .trim();
}

function avatar(user) {
  const images = (user && user.images) || {};
  const pick = (images.webp && images.webp.image_url) || (images.jpg && images.jpg.image_url) || "";
  return /^https?:\/\//.test(pick) ? pick : "";
}

function normalizeReview(entry) {
  const text = clean(entry && entry.review);
  if (!text) return null;
  const user = (entry && entry.user && entry.user.username) || "MAL user";
  return {
    id: Number(entry && entry.mal_id) || 0,
    user,
    avatar: avatar(entry && entry.user),
    url: typeof (entry && entry.url) === "string" ? entry.url : "",
    score: Number.isFinite(Number(entry && entry.score)) ? Number(entry.score) : null,
    date: typeof (entry && entry.date) === "string" ? entry.date : "",
    spoiler: !!(entry && entry.is_spoiler),
    helpful: Number.isFinite(Number(entry && entry.reactions && entry.reactions.overall))
      ? Number(entry.reactions.overall)
      : 0,
    text,
  };
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "ApexAnimehub/1.0" },
    });
    if (!response.ok) throw new Error("MAL reviews unavailable (" + response.status + ")");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchReviews(malId, page) {
  const key = malId + ":" + page;
  const saved = cache.get(key);
  if (saved && Date.now() - saved.at < DAY) return saved.value;
  if (pending.has(key)) return pending.get(key);
  const task = (async () => {
    const data = await fetchJson(
      "https://api.jikan.moe/v4/anime/" + malId + "/reviews?page=" + page + "&preliminary=true&spoilers=true"
    );
    const value = {
      reviews: Array.isArray(data && data.data)
        ? data.data.map(normalizeReview).filter(Boolean).slice(0, 20)
        : [],
      pagination: {
        hasNextPage: !!(data && data.pagination && data.pagination.has_next_page),
        page: Number(data && data.pagination && data.pagination.current_page) || page,
      },
    };
    if (cache.size >= 200) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

async function handler(req, res) {
  const url = new URL(req.url, "https://localhost");
  const malId = Number(url.searchParams.get("malId"));
  const page = Math.max(1, Math.min(10, Number(url.searchParams.get("page") || "1") || 1));
  if (!/^\d+$/.test(String(url.searchParams.get("malId") || "")) || malId <= 0) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Invalid MAL id" }));
  }
  try {
    const value = await fetchReviews(malId, page);
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400",
    });
    return res.end(JSON.stringify(value));
  } catch (error) {
    res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ error: "MAL reviews unavailable" }));
  }
}

module.exports = { handler, fetchReviews, normalizeReview };
