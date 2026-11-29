import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryAnime } from "./useLibrary";
import type { useAccounts } from "./useAccounts";

type Accounts = ReturnType<typeof useAccounts>;

export const SCRUB_KEY = "apex_rating_prompt_last_scrub_v1";
export const PROMPTED_KEY = "apex_rating_prompt_prompted_v1";
const SCRUB_INTERVAL_MS = 2 * 60 * 60 * 1000; // 2 hours
const POLL_INTERVAL_MS = 30 * 60 * 1000; // re-check every 30 minutes
const LOADER_MS = 3000; // one full spherical revolution

function keyFor(anime: LibraryAnime): string {
  return anime.idMal ? `mal-${anime.idMal}` : `ani-${anime.id}`;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function readLastScrub(): number {
  const value = readStorage(SCRUB_KEY);
  return value ? Number(value) : 0;
}

function readPrompted(): Set<string> {
  const value = readStorage(PROMPTED_KEY);
  if (!value) return new Set();
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function savePrompted(keys: string[]): void {
  writeStorage(PROMPTED_KEY, JSON.stringify(keys));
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
  const submittingRef = useRef(false);
  const currentAccounts = useRef(accounts);
  currentAccounts.current = accounts;

  // useAccounts hydrates the cached list asynchronously. Wait for that to
  // settle so a first scrub never records "no candidates" against an empty
  // list and blocks prompts for a full 2 hours.
  const ready =
    !accounts.checking &&
    !accounts.libraryLoading &&
    !!(accounts.connected?.anilist || accounts.connected?.mal);
  const hasEntries = accounts.libraryEntries.length > 0;

  const findUnratedCompleted = useCallback((): LibraryAnime | null => {
    const prompted = readPrompted();
    for (const entry of currentAccounts.current.libraryEntries) {
      if (entry.status !== "completed") continue;
      if (entry.score && entry.score > 0) continue;
      if (prompted.has(keyFor(entry.anime))) continue;
      return entry.anime;
    }
    return null;
  }, []);

  const scrub = useCallback(() => {
    if (isWatching || !ready || isSubmitting) return;
    // An empty list here means the cached snapshot has not hydrated yet;
    // do not record a scrub until entries are actually available.
    if (!hasEntries) return;
    const now = Date.now();
    if (now - readLastScrub() < SCRUB_INTERVAL_MS) return;
    const candidate = findUnratedCompleted();
    if (!candidate) {
      writeStorage(SCRUB_KEY, String(now));
      return;
    }
    setPromptAnime(candidate);
    // The scrub time gates every prompt for 2 hours. Rating or dismissing
    // also records the anime so a later scrub picks a different one.
    writeStorage(SCRUB_KEY, String(now));
  }, [isWatching, ready, hasEntries, isSubmitting, findUnratedCompleted]);

  useEffect(() => {
    scrub();
  }, [scrub]);

  useEffect(() => {
    const timer = window.setInterval(() => scrub(), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [scrub]);

  // Wake exactly when the cooldown ends so the card appears while the page
  // stays open. The interval and visibility listener remain safety nets.
  useEffect(() => {
    if (isWatching || !ready || !hasEntries || isSubmitting) return;
    const remaining = Math.max(
      0,
      SCRUB_INTERVAL_MS - (Date.now() - readLastScrub()),
    );
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") scrub();
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [scrub, isWatching, ready, hasEntries, isSubmitting]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") scrub();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [scrub]);

  const rateAnime = useCallback(
    async (rating: number): Promise<void> => {
      if (!promptAnime || submittingRef.current) return;
      // A ref guards against two clicks landing in the same render tick,
      // before React has committed the isSubmitting state update.
      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        // Run the write and the single spherical revolution together so the
        // loader lasts exactly 3 seconds when the sync finishes quickly.
        const [results] = await Promise.all([
          currentAccounts.current.sync(
            promptAnime,
            "completed",
            undefined,
            false,
            { scores: { anilist: rating, mal: rating } },
          ),
          new Promise((resolve) => setTimeout(resolve, LOADER_MS)),
        ]);
        // Only suppress future prompts when the rating actually landed.
        if (results.some((result) => result.success)) {
          savePrompted([...Array.from(readPrompted()), keyFor(promptAnime)]);
        }
        setPromptAnime(null);
      } catch {
        // Leave the prompt open so the user can retry a failed sync.
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [promptAnime],
  );

  const hidePrompt = useCallback(() => {
    if (promptAnime) {
      savePrompted([...Array.from(readPrompted()), keyFor(promptAnime)]);
    }
    setPromptAnime(null);
  }, [promptAnime]);

  return { promptAnime, isSubmitting, rateAnime, hidePrompt };
}
