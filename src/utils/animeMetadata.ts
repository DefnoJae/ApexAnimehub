// Same public metadata sources used by SeaKit; no Seanime runtime or MAL scraping.
const DUB_URL =
  "https://raw.githubusercontent.com/Joelis57/MyDubList/refs/heads/main/dubs/confidence/normal/dubbed_english.json";
interface Cached<T> {
  value: T;
  at: number;
}
function read<T>(key: string): Cached<T> | null {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}
function save<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ value, at: Date.now() }));
  } catch {}
}
let dubRequest: Promise<{ dubbed: number[]; partial: number[] }> | undefined;
export function getDubIndex() {
  if (!dubRequest)
    dubRequest = (async () => {
      const cached = read<{ dubbed: number[]; partial: number[] }>(
        "apex_dubs_v1",
      );
      if (cached && Date.now() - cached.at < 86400000) return cached.value;
      try {
        const response = await fetch(DUB_URL, {
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error("Dub source unavailable");
        const data = await response.json();
        const valid = (values: unknown): number[] =>
          Array.isArray(values)
            ? values
                .map(Number)
                .filter((id) => Number.isSafeInteger(id) && id > 0)
            : [];
        if (!Array.isArray(data) && !Array.isArray(data.dubbed))
          throw new Error("Invalid dub dataset");
        const value = {
          dubbed: valid(Array.isArray(data) ? data : data.dubbed),
          partial: valid(data.partial),
        };
        save("apex_dubs_v1", value);
        return value;
      } catch (error) {
        if (cached) return cached.value;
        dubRequest = undefined;
        throw error;
      }
    })();
  return dubRequest;
}
let queue: Promise<unknown> = Promise.resolve();
const pending = new Map<number, Promise<number | null>>();
const pendingTrailers = new Map<number, Promise<{ id: string; site: "youtube" } | null>>();
let officialActive = 0;
const officialWaiters: Array<() => void> = [];
async function officialRating(id: number): Promise<Response> {
  if (officialActive >= 4)
    await new Promise<void>((resolve) => officialWaiters.push(resolve));
  officialActive++;
  try {
    return await fetch("/api/ratings/mal?animeId=" + id, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(12000),
    });
  } finally {
    officialActive--;
    officialWaiters.shift()?.();
  }
}
export function getCachedMalScore(id: number): number | null {
  return read<number | null>("apex_mal_score_v1_" + id)?.value ?? null;
}
export function getMalScore(id: number): Promise<number | null> {
  if (pending.has(id)) return pending.get(id)!;
  const key = "apex_mal_score_v1_" + id,
    cached = read<number | null>(key);
  if (cached && Date.now() - cached.at < 86400000)
    return Promise.resolve(cached.value);
  const request = (async () => {
    try {
      try {
        const own = await officialRating(id);
        if (own.ok) {
          const { score } = await own.json();
          if (typeof score === "number" && score > 0 && score <= 10) {
            save(key, score);
            return score;
          }
        }
      } catch {
        /* Public metadata remains available without a connected account. */
      }
      // Only the public fallback is rate limited; official requests run independently.
      const slot = queue
        .catch(() => {})
        .then(() => new Promise((resolve) => setTimeout(resolve, 1100)));
      queue = slot;
      await slot;
      const response = await fetch("https://api.jikan.moe/v4/anime/" + id, {
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error("MAL rating unavailable");
      const payload = await response.json(),
        score = payload.data?.score;
      const value =
        typeof score === "number" && score > 0 && score <= 10 ? score : null;
      save(key, value);
      return value;
    } catch {
      return cached?.value ?? null;
    } finally {
      pending.delete(id);
    }
  })();
  pending.set(id, request);
  return request;
}

function youtubeTrailerId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value.trim())
    ? value.trim()
    : null;
}

function normalizeTrailer(value: unknown): { id: string; site: "youtube" } | null {
  if (!value || typeof value !== "object") return null;
  const trailer = value as { id?: unknown; site?: unknown };
  const idValue = youtubeTrailerId(trailer.id);
  return trailer.site === "youtube" && idValue ? { id: idValue, site: "youtube" } : null;
}

export function getCachedMalTrailer(id: number): { id: string; site: "youtube" } | null {
  return normalizeTrailer(read<{ id: string; site: "youtube" } | null>("apex_mal_trailer_v1_" + id)?.value);
}

export function getMalTrailer(id: number): Promise<{ id: string; site: "youtube" } | null> {
  if (pendingTrailers.has(id)) return pendingTrailers.get(id)!;
  const key = "apex_mal_trailer_v1_" + id,
    cached = read<{ id: string; site: "youtube" } | null>(key);
  if (cached && Date.now() - cached.at < 86400000) {
    return Promise.resolve(normalizeTrailer(cached.value));
  }
  const request = (async (): Promise<{ id: string; site: "youtube" } | null> => {
    try {
      const slot = queue
        .catch(() => {})
        .then(() => new Promise((resolve) => setTimeout(resolve, 1100)));
      queue = slot;
      await slot;
      const response = await fetch("https://api.jikan.moe/v4/anime/" + id, {
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error("MAL trailer unavailable");
      const payload = await response.json();
      const idValue = youtubeTrailerId(payload.data?.trailer?.youtube_id);
      const value: { id: string; site: "youtube" } | null = idValue ? { id: idValue, site: "youtube" } : null;
      save(key, value);
      return value;
    } catch {
      return normalizeTrailer(cached?.value);
    } finally {
      pendingTrailers.delete(id);
    }
  })();
  pendingTrailers.set(id, request);
  return request;
}
