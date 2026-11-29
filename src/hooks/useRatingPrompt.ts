import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryAnime } from "./useLibrary";
import type { useAccounts } from "./useAccounts";

type Accounts = ReturnType<typeof useAccounts>;

const SCRUB_KEY = "apex_rating_prompt_last_scrub_v1";
const PROMPTED_KEY = "apex_rating_prompt_prompted_v1";
const SCRUB_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours
const POLL_INTERVAL_MS = 30 * 60 * 1000; // re-check every 30 minutes

function keyFor(anime: LibraryAnime): string {
  return anime.idMal ? `mal-${anime.idMal}` : `ani-${anime.id}`;
}

function readLastScrub(): number {
  try {
    const value = localStorage.getItem(SCRUB_KEY);
    return value ? Number(value) : 0;
  } catch {
    return 0;
  }
}
function saveLastScrub(at: number): void {
  try {
    localStorage.setItem(SCRUB_KEY, String(at));
  } catch {}
}
function readPrompted(): Set<string> {
  try {
    const value = localStorage.getItem(PROMPTED_KEY);
    if (!value) return new Set();
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}
function savePrompted(keys: string[]): void {
  try {
    localStorage.setItem(PROMPTED_KEY, JSON.stringify(keys));
  } catch {}
}

export function useRatingPrompt({
  accounts,
  isWatching,
}: {
  accounts: Accounts;
  isWatching: boolean;
}) {
  const [promptAnime, setPromptAnime] = useState<LibraryAnime | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const currentAccounts = useRef(accounts);
  currentAccounts.current = accounts;

  // useAccounts hydrates the cached list asynchronously. Wait for that to
  // settle so a first scrub never records "no candidates" against an empty
  // list and blocks prompts for a full 12 hours.
  const ready =
    !accounts.checking &&
    !accounts.libraryLoading &&
    !!(accounts.connected?.anilist || accounts.connected?.mal);
  const hasEntries = accounts.libraryEntries.length > 0;

  const findUnratedCompleted = useCallback((): LibraryAnime | null => {
    const prompted = readPrompted();
    const entries = currentAccounts.current.libraryEntries;
    for (const entry of entries) {
      if (entry.status !== "completed") continue;
      if (entry.score && entry.score > 0) continue;
      if (prompted.has(keyFor(entry.anime))) continue;
      return entry.anime;
    }
    return null;
  }, []);

  const scrub = useCallback(() => {
    if (isWatching || !ready) return;
    // An empty list here means the cached snapshot has not hydrated yet;
    // do not record a scrub until entries are actually available.
    if (!hasEntries) return;
    const now = Date.now();
    if (now - readLastScrub() < SCRUB_INTERVAL_MS) return;
    const candidate = findUnratedCompleted();
    if (!candidate) {
      saveLastScrub(now);
      return;
    }
    setPromptAnime(candidate);
    savePrompted([...Array.from(readPrompted()), keyFor(candidate)]);
    saveLastScrub(now);
  }, [isWatching, ready, hasEntries, findUnratedCompleted]);

  useEffect(() => {
    scrub();
  }, [scrub]);

  useEffect(() => {
    const timer = window.setInterval(() => scrub(), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [scrub]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") scrub();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [scrub]);

  useEffect(() => {
    if (isWatching) setPromptAnime(null);
  }, [isWatching]);

  const rateAnime = useCallback(
    async (rating: number): Promise<void> => {
      if (!promptAnime) return;
      setIsSubmitting(true);
      try {
        await currentAccounts.current.sync(
          promptAnime,
          "completed",
          undefined,
          false,
          { scores: { anilist: rating, mal: rating } },
        );
      } finally {
        // Keep the spherical loader visible for a full 3-second revolution
        // before closing the prompt, even if the sync resolves quickly.
        await new Promise((resolve) => setTimeout(resolve, 3000));
        setIsSubmitting(false);
        setPromptAnime(null);
      }
    },
    [promptAnime],
  );

  const hidePrompt = useCallback(() => {
    setPromptAnime(null);
  }, []);

  return { promptAnime, isSubmitting, rateAnime, hidePrompt };
}
