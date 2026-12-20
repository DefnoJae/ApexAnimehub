import type { CalendarRelease } from "./animeSchedule";

const REMINDERS_KEY = "apex_episode_reminders_v1";
const DISMISSED_KEY = "apex_episode_reminder_dismissed_v1";
const MAX_ITEMS = 400;
export const EPISODE_REMINDERS_CHANGED_EVENT = "apex:episode-reminders-changed";

export function notifyEpisodeRemindersChanged() {
  try { window.dispatchEvent(new Event(EPISODE_REMINDERS_CHANGED_EVENT)); } catch {}
}

export interface EpisodeReminder {
  key: string;
  animeId: number;
  idMal?: number | null;
  title: string;
  coverImage?: string;
  episode: number;
  at: number;
  language: "sub" | "dub";
  createdAt: number;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function normalizeReminder(value: any): EpisodeReminder | null {
  if (!value || typeof value !== "object") return null;
  if (typeof value.key !== "string" || !value.key) return null;
  if (!Number.isFinite(value.at) || !Number.isFinite(value.episode)) return null;
  return {
    key: value.key,
    animeId: Number(value.animeId) || 0,
    idMal: Number.isFinite(value.idMal) ? value.idMal : value.idMal ?? null,
    title: typeof value.title === "string" && value.title ? value.title : "Untitled",
    coverImage: typeof value.coverImage === "string" ? value.coverImage : undefined,
    episode: Number(value.episode),
    at: Number(value.at),
    language: value.language === "dub" ? "dub" : "sub",
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
  };
}

export function readEpisodeReminders(): EpisodeReminder[] {
  const value = readJson<unknown>(REMINDERS_KEY, []);
  if (!Array.isArray(value)) return [];
  return value.map(normalizeReminder).filter((item): item is EpisodeReminder => !!item);
}

export function saveEpisodeReminders(reminders: EpisodeReminder[]) {
  const sorted = [...reminders]
    .sort((a, b) => a.at - b.at || a.createdAt - b.createdAt)
    .slice(-MAX_ITEMS);
  writeJson(REMINDERS_KEY, sorted);
  notifyEpisodeRemindersChanged();
}

export function readDismissedEpisodeAlerts(): string[] {
  const value = readJson<unknown>(DISMISSED_KEY, []);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function saveDismissedEpisodeAlerts(keys: string[]) {
  writeJson(DISMISSED_KEY, Array.from(new Set(keys)).slice(-MAX_ITEMS));
  notifyEpisodeRemindersChanged();
}

export function reminderFromRelease(
  release: CalendarRelease,
  title: string,
): EpisodeReminder {
  return {
    key: release.key,
    animeId: release.anime.id || 0,
    idMal: release.anime.idMal ?? null,
    title,
    coverImage: release.anime.coverImage?.extraLarge || release.anime.bannerImage,
    episode: release.episode,
    at: release.at,
    language: release.language,
    createdAt: Date.now(),
  };
}

export function isReminderDue(reminder: EpisodeReminder, now = Date.now()) {
  return reminder.at <= now;
}

export function pruneEpisodeReminders(
  reminders: EpisodeReminder[],
  dismissed: string[],
  now = Date.now(),
) {
  const dismissedSet = new Set(dismissed);
  const keepAfter = now - 14 * 24 * 60 * 60 * 1000;
  const nextReminders = reminders.filter(
    (reminder) =>
      reminder.at >= keepAfter ||
      (!dismissedSet.has(reminder.key) && reminder.at > now - 24 * 60 * 60 * 1000),
  );
  const validKeys = new Set(nextReminders.map((reminder) => reminder.key));
  const nextDismissed = dismissed.filter(
    (key) =>
      validKeys.has(key) ||
      reminders.some((r) => r.key === key && r.at >= keepAfter),
  );
  return { reminders: nextReminders, dismissed: nextDismissed };
}
