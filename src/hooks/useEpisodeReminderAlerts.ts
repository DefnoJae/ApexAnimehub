import { useCallback, useEffect, useMemo, useState } from "react";
import {
  EPISODE_REMINDERS_CHANGED_EVENT,
  EpisodeReminder,
  isReminderDue,
  pruneEpisodeReminders,
  readDismissedEpisodeAlerts,
  readEpisodeReminders,
  saveDismissedEpisodeAlerts,
} from "../utils/episodeReminders";

export function useEpisodeReminderAlerts(paused = false) {
  const [reminders, setReminders] = useState<EpisodeReminder[]>(() => readEpisodeReminders());
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissedEpisodeAlerts());
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(() => {
    const nextReminders = readEpisodeReminders();
    const nextDismissed = readDismissedEpisodeAlerts();
    const pruned = pruneEpisodeReminders(nextReminders, nextDismissed, Date.now());
    setReminders(pruned.reminders);
    setDismissed(pruned.dismissed);
    if (pruned.reminders.length !== nextReminders.length) {
      // lazy cleanup only when changed in memory; avoid extra writes in normal case
      try { localStorage.setItem("apex_episode_reminders_v1", JSON.stringify(pruned.reminders)); } catch {}
    }
    if (pruned.dismissed.length !== nextDismissed.length) {
      try { localStorage.setItem("apex_episode_reminder_dismissed_v1", JSON.stringify(pruned.dismissed)); } catch {}
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 30000);
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    const onFocus = () => refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "apex_episode_reminders_v1" || event.key === "apex_episode_reminder_dismissed_v1") refresh();
    };
    const onChanged = () => refresh();
    window.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    window.addEventListener(EPISODE_REMINDERS_CHANGED_EVENT, onChanged);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(EPISODE_REMINDERS_CHANGED_EVENT, onChanged);
    };
  }, [refresh]);

  const dueAlerts = useMemo(() => {
    if (paused) return [];
    const dismissedSet = new Set(dismissed);
    return reminders
      .filter((reminder) => isReminderDue(reminder, now) && !dismissedSet.has(reminder.key))
      .sort((a, b) => a.at - b.at || a.createdAt - b.createdAt);
  }, [dismissed, now, paused, reminders]);

  const dismissAlert = useCallback((key: string) => {
    setDismissed((current) => {
      if (current.includes(key)) return current;
      const next = [...current, key];
      saveDismissedEpisodeAlerts(next);
      return next;
    });
  }, []);

  return { alert: dueAlerts[0] || null, queueLength: dueAlerts.length, dismissAlert };
}
