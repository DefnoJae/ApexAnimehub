export type AnimeReview = {
  id: number;
  user: string;
  url: string;
  score: number | null;
  date: string;
  spoiler: boolean;
  helpful: number;
  text: string;
  summary: string;
};

export type AnimeReviewsResult = {
  reviews: AnimeReview[];
  pagination: { hasNextPage: boolean; page: number };
};

const memory = new Map<string, { at: number; value: AnimeReviewsResult }>();
const pending = new Map<string, Promise<AnimeReviewsResult>>();
const CACHE_TTL = 30 * 60 * 1000;
const PAGE_SIZE = 25;

function clean(value: unknown) {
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

function isSpoilerText(text: string, summary: string): boolean {
  const joined = `${text} ${summary}`;
  if (/spoiler\s*free|free\s+of\s+spoilers|no\s+spoiler/i.test(joined)) return false;
  return /spoiler/i.test(joined);
}

function normalize(node: any): AnimeReview | null {
  const body = clean(node?.body);
  const summary = clean(node?.summary);
  const text = body || summary;
  if (!text) return null;
  const created = Number(node?.createdAt);
  const score = Number(node?.score);
  return {
    id: Number(node?.id) || 0,
    user: String(node?.user?.name || "AniList user"),
    url: typeof node?.siteUrl === "string" ? node.siteUrl : "",
    score: Number.isFinite(score) && score > 0 ? Math.round(score / 10) : null,
    date: Number.isFinite(created) && created > 0 ? new Date(created * 1000).toISOString() : "",
    spoiler: isSpoilerText(text, summary),
    helpful: Number.isFinite(Number(node?.rating)) ? Number(node.rating) : 0,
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

async function fetchAniList(anilistId: number, page: number, signal?: AbortSignal): Promise<AnimeReviewsResult> {
  const { acquireAniListRequest } = await import("./anilistBudget");
  await acquireAniListRequest(signal);
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { id: anilistId, page, perPage: PAGE_SIZE } }),
  });
  if (!response.ok) throw new Error("Reviews unavailable");
  const data = await response.json();
  if (!data || (Array.isArray(data.errors) && data.errors.length)) {
    throw new Error("AniList GraphQL error while loading reviews");
  }
  const media = data?.data?.Media;
  const reviewData = media?.reviews;
  if (!media || !reviewData || !Array.isArray(reviewData.nodes)) {
    throw new Error("AniList review data was incomplete");
  }
  return {
    reviews: reviewData.nodes.map(normalize).filter(Boolean) as AnimeReview[],
    pagination: {
      hasNextPage: !!reviewData.pageInfo?.hasNextPage,
      page: Number(reviewData.pageInfo?.currentPage) || page,
    },
  };
}

async function fetchApi(anilistId: number, page: number, signal?: AbortSignal): Promise<AnimeReviewsResult> {
  const response = await fetch(`/api/mal-reviews?anilistId=${anilistId}&page=${page}`, {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Reviews unavailable");
  return (await response.json()) as AnimeReviewsResult;
}

export async function fetchAnimeReviews(anilistId: number, page = 1, signal?: AbortSignal): Promise<AnimeReviewsResult> {
  const key = anilistId + ":" + page;
  const cached = memory.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value;
  if (pending.has(key)) return pending.get(key)!;

  const task = (async () => {
    let value: AnimeReviewsResult;
    try {
      value = await fetchAniList(anilistId, page, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      value = await fetchApi(anilistId, page, signal);
    }
    memory.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => {
    pending.delete(key);
  });

  pending.set(key, task);
  return task;
}
