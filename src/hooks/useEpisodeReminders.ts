import { useCallback, useEffect, useMemo, useState } from "react";
import type { CalendarRelease } from "../utils/animeSchedule";
import {
  EpisodeReminder,
  isReminderDue,
  pruneEpisodeReminders,
  readDismissedEpisodeAlerts,
  readEpisodeReminders,
  reminderFromRelease,
  saveDismissedEpisodeAlerts,
  saveEpisodeReminders,
} from "../utils/episodeReminders";

interface UseEpisodeRemindersOptions {
  releases?: CalendarRelease[];
  now?: number;
  paused?: boolean;
}

export function useEpisodeReminders({
  releases,
  now = Date.now(),
  paused = false,
}: UseEpisodeRemindersOptions = {}) {
  const releaseList = releases ?? [];
  const [reminders, setReminders] = useState<EpisodeReminder[]>(() =>
    readEpisodeReminders(),
  );
  const [dismissed, setDismissed] = useState<string[]>(() =>
    readDismissedEpisodeAlerts(),
  );

  useEffect(() => {
    const pruned = pruneEpisodeReminders(reminders, dismissed, now);
    if (
      pruned.reminders.length !== reminders.length ||
      pruned.dismissed.length !== dismissed.length
    ) {
      setReminders(pruned.reminders);
      setDismissed(pruned.dismissed);
      saveEpisodeReminders(pruned.reminders);
      saveDismissedEpisodeAlerts(pruned.dismissed);
    }
  }, [dismissed, now, reminders]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "apex_episode_reminders_v1") {
        setReminders(readEpisodeReminders());
      }
      if (event.key === "apex_episode_reminder_dismissed_v1") {
        setDismissed(readDismissedEpisodeAlerts());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!releaseList.length) return;
    const byKey = new Map(releaseList.map((release) => [release.key, release]));
    let changed = false;
    const next = reminders.map((reminder) => {
      const release = byKey.get(reminder.key);
      if (!release) return reminder;
      const title =
        release.anime.title?.english || release.anime.title?.romaji || reminder.title;
      const coverImage =
        release.anime.coverImage?.extraLarge ||
        release.anime.bannerImage ||
        reminder.coverImage;
      if (
        title !== reminder.title ||
        coverImage !== reminder.coverImage ||
        release.at !== reminder.at ||
        release.episode !== reminder.episode ||
        release.language !== reminder.language ||
        (release.anime.id || 0) !== reminder.animeId ||
        (release.anime.idMal ?? null) !== (reminder.idMal ?? null)
      ) {
        changed = true;
        return {
          ...reminder,
          title,
          coverImage,
          at: release.at,
          episode: release.episode,
          language: release.language,
          animeId: release.anime.id || 0,
          idMal: release.anime.idMal ?? null,
        };
      }
      return reminder;
    });
    if (changed) {
      setReminders(next);
      saveEpisodeReminders(next);
    }
  }, [releaseList, reminders]);

  const toggleReminder = useCallback((release: CalendarRelease, title: string) => {
    setReminders((current) => {
      const exists = current.some((reminder) => reminder.key === release.key);
      const next = exists
        ? current.filter((reminder) => reminder.key !== release.key)
        : [...current, reminderFromRelease(release, title)];
      saveEpisodeReminders(next);
      return next;
    });
    setDismissed((current) => {
      if (!current.includes(release.key)) return current;
      const next = current.filter((key) => key !== release.key);
      saveDismissedEpisodeAlerts(next);
      return next;
    });
  }, []);

  const dismissAlert = useCallback((key: string) => {
    setDismissed((current) => {
      if (current.includes(key)) return current;
      const next = [...current, key];
      saveDismissedEpisodeAlerts(next);
      return next;
    });
  }, []);

  const dueAlerts = useMemo(() => {
    if (paused) return [];
    const dismissedSet = new Set(dismissed);
    return reminders
      .filter((reminder) => isReminderDue(reminder, now) && !dismissedSet.has(reminder.key))
      .sort((a, b) => a.at - b.at || a.createdAt - b.createdAt);
  }, [dismissed, now, paused, reminders]);

  return {
    reminders,
    dueAlerts,
    isReminderSet: (key: string) => reminders.some((reminder) => reminder.key === key),
    toggleReminder,
    dismissAlert,
  };
}
