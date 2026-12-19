export type MalReview = {
  id: number;
  user: string;
  avatar: string;
  url: string;
  score: number | null;
  date: string;
  spoiler: boolean;
  helpful: number;
  text: string;
};

export type MalReviewsResult = {
  reviews: MalReview[];
  pagination: { hasNextPage: boolean; page: number };
};

const memory = new Map<string, { at: number; value: MalReviewsResult }>();
const DAY = 30 * 60 * 1000;

function clean(value: unknown) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\\n/g, "\n")
    .trim();
}

function avatar(user: any) {
  const images = user?.images || {};
  const pick = images?.webp?.image_url || images?.jpg?.image_url || "";
  return /^https?:\/\//.test(pick) ? pick : "";
}

function normalize(entry: any): MalReview | null {
  const text = clean(entry?.review);
  if (!text) return null;
  return {
    id: Number(entry?.mal_id) || 0,
    user: String(entry?.user?.username || "MAL user"),
    avatar: avatar(entry?.user),
    url: typeof entry?.url === "string" ? entry.url : "",
    score: Number.isFinite(Number(entry?.score)) ? Number(entry.score) : null,
    date: typeof entry?.date === "string" ? entry.date : "",
    spoiler: !!entry?.is_spoiler,
    helpful: Number.isFinite(Number(entry?.reactions?.overall)) ? Number(entry.reactions.overall) : 0,
    text,
  };
}

async function fetchJikan(malId: number, page: number, signal?: AbortSignal): Promise<MalReviewsResult> {
  const response = await fetch(
    `https://api.jikan.moe/v4/anime/${malId}/reviews?page=${page}&preliminary=true`,
    { signal, headers: { Accept: "application/json" } },
  );
  if (!response.ok) throw new Error("Reviews unavailable");
  const data = await response.json();
  return {
    reviews: Array.isArray(data?.data) ? (data.data.map(normalize).filter(Boolean).slice(0, 20) as MalReview[]) : [],
    pagination: {
      hasNextPage: !!data?.pagination?.has_next_page,
      page: Number(data?.pagination?.current_page) || page,
    },
  };
}

async function fetchApi(malId: number, page: number, signal?: AbortSignal): Promise<MalReviewsResult> {
  const response = await fetch(`/api/mal-reviews?malId=${malId}&page=${page}`, {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Reviews unavailable");
  return (await response.json()) as MalReviewsResult;
}

export async function fetchMalReviews(malId: number, page = 1, signal?: AbortSignal): Promise<MalReviewsResult> {
  const key = malId + ":" + page;
  const cached = memory.get(key);
  if (cached && Date.now() - cached.at < DAY) return cached.value;

  let value: MalReviewsResult;
  try {
    value = await fetchJikan(malId, page, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    value = await fetchApi(malId, page, signal);
  }
  memory.set(key, { at: Date.now(), value });
  return value;
}
