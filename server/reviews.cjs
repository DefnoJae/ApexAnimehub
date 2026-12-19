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
  const images = user?.images || {};
  const pick =
    images.webp?.image_url ||
    images.jpg?.image_url ||
    images.webpx?.image_url ||
    "";
  return /^https?:\/\//.test(pick) ? pick : "";
}

function normalizeReview(entry) {
  const text = clean(entry?.review);
  if (!text) return null;
  const user = entry?.user?.username || "MAL user";
  return {
    id: Number(entry?.mal_id) || 0,
    user,
    avatar: avatar(entry?.user),
    url: typeof entry?.url === "string" ? entry.url : "",
    score: Number.isFinite(Number(entry?.score)) ? Number(entry.score) : null,
    date: typeof entry?.date === "string" ? entry.date : "",
    spoiler: !!entry?.is_spoiler,
    helpful: Number.isFinite(Number(entry?.reactions?.overall))
      ? Number(entry.reactions.overall)
      : 0,
    text,
  };
}

async function fetchReviews(malId, page) {
  const key = malId + ":" + page;
  const saved = cache.get(key);
  if (saved && Date.now() - saved.at < DAY) return saved.value;
  if (pending.has(key)) return pending.get(key);
  const task = (async () => {
    const response = await fetch(
      "https://api.jikan.moe/v4/anime/" + malId + "/reviews?page=" + page + "&preliminary=true&spoiler=true",
      { signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" } },
    );
    if (!response.ok) throw new Error("MAL reviews unavailable");
    const data = await response.json();
    const value = {
      reviews: Array.isArray(data?.data)
        ? data.data.map(normalizeReview).filter(Boolean).slice(0, 20)
        : [],
      pagination: {
        hasNextPage: !!data?.pagination?.has_next_page,
        page: Number(data?.pagination?.current_page) || page,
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
