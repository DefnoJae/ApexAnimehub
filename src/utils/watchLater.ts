const WATCH_LATER_KEY = "apex_watch_later_v1";

interface WatchLaterEntry {
  id: number;
  idMal?: number | null;
  title: { english?: string; romaji?: string };
  coverImage?: { extraLarge?: string };
  format?: string;
  startYear?: number;
  averageScore?: number;
  addedAt: number;
}

function readWatchLater(): WatchLaterEntry[] {
  try {
    const raw = localStorage.getItem(WATCH_LATER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function evictOldCaches(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith("apex_episode_metadata_v") ||
        k.startsWith("apex_timetable_") ||
        k.startsWith("apex_calendar_")
      ) {
        keys.push(k);
      }
    }
    keys
      .sort((a, b) => a.localeCompare(b))
      .slice(0, Math.max(10, Math.floor(keys.length / 2)))
      .forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {}
      });
  } catch {}
}

function saveWatchLater(entries: WatchLaterEntry[]): void {
  const payload = JSON.stringify(entries);
  try {
    localStorage.setItem(WATCH_LATER_KEY, payload);
    return;
  } catch {
    evictOldCaches();
    try {
      localStorage.setItem(WATCH_LATER_KEY, payload);
    } catch {}
  }
}

export function getWatchLater(): WatchLaterEntry[] {
  return readWatchLater();
}

export function enrichWatchLater(
  updates: Array<{
    id: number;
    idMal?: number | null;
    format?: string;
    startYear?: number;
    averageScore?: number;
  }>,
): void {
  if (!updates.length) return;
  const entries = readWatchLater();
  let changed = false;
  const next = entries.map((entry) => {
    const match = updates.find(
      (u) =>
        (u.id && entry.id && u.id === entry.id) ||
        (u.idMal && entry.idMal && u.idMal === entry.idMal),
    );
    if (!match) return entry;
    const format = entry.format || match.format;
    const startYear = entry.startYear || match.startYear;
    const averageScore = entry.averageScore || match.averageScore;
    if (
      format === entry.format &&
      startYear === entry.startYear &&
      averageScore === entry.averageScore
    ) {
      return entry;
    }
    changed = true;
    return { ...entry, format, startYear, averageScore };
  });
  if (changed) saveWatchLater(next);
}

export function isInWatchLater(anime: {
  id: number;
  idMal?: number | null;
}): boolean {
  const entries = readWatchLater();
  return entries.some((entry) =>
    (anime.id && entry.id && anime.id === entry.id) ||
    (anime.idMal && entry.idMal && anime.idMal === entry.idMal)
  );
}

export function toggleWatchLater(anime: {
  id: number;
  idMal?: number | null;
  title?: { english?: string; romaji?: string };
  coverImage?: { extraLarge?: string };
  format?: string;
  startYear?: number;
  averageScore?: number;
}): WatchLaterEntry[] {
  const entries = readWatchLater();
  const index = entries.findIndex((entry) =>
    (anime.id && entry.id && anime.id === entry.id) ||
    (anime.idMal && entry.idMal && anime.idMal === entry.idMal)
  );
  const next = index >= 0
    ? entries.filter((_, i) => i !== index)
    : [
        ...entries,
        {
          id: anime.id,
          idMal: anime.idMal ?? null,
          title: anime.title ?? {},
          coverImage: anime.coverImage,
          format: anime.format,
          startYear: anime.startYear,
          averageScore: anime.averageScore,
          addedAt: Date.now(),
        },
      ];
  saveWatchLater(next);
  return next;
}

export function removeFromWatchLater(anime: {
  id: number;
  idMal?: number | null;
}): void {
  const entries = readWatchLater();
  const next = entries.filter(
    (entry) =>
      !(
        (anime.id && entry.id && anime.id === entry.id) ||
        (anime.idMal && entry.idMal && anime.idMal === entry.idMal)
      ),
  );
  if (next.length !== entries.length) {
    saveWatchLater(next);
  }
}
