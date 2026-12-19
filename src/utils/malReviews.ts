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

export async function fetchMalReviews(malId: number, page = 1, signal?: AbortSignal): Promise<MalReviewsResult> {
  const key = malId + ":" + page;
  const cached = memory.get(key);
  if (cached && Date.now() - cached.at < DAY) return cached.value;
  const response = await fetch(`/api/mal-reviews?malId=${malId}&page=${page}`, {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Reviews unavailable");
  const value = (await response.json()) as MalReviewsResult;
  memory.set(key, { at: Date.now(), value });
  return value;
}
