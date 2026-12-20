import {
  isReminderDue,
  pruneEpisodeReminders,
  readDismissedEpisodeAlerts,
  readEpisodeReminders,
  reminderFromRelease,
  saveDismissedEpisodeAlerts,
  saveEpisodeReminders,
} from "./episodeReminders";

const release = {
  key: "sub:1",
  anime: { id: 10, idMal: 20, title: { english: "Frieren" }, coverImage: { extraLarge: "https://img" } },
  episode: 21,
  at: 1000,
  language: "sub" as const,
};

describe("episodeReminders", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("saves and reads reminders", () => {
    saveEpisodeReminders([reminderFromRelease(release, "Frieren")]);
    expect(readEpisodeReminders()[0]).toMatchObject({ key: "sub:1", title: "Frieren", episode: 21 });
  });

  test("due reminders are detected at/after air time", () => {
    const reminder = reminderFromRelease(release, "Frieren");
    expect(isReminderDue(reminder, 999)).toBe(false);
    expect(isReminderDue(reminder, 1000)).toBe(true);
  });

  test("dismissed keys persist and prune keeps active recent reminders", () => {
    saveDismissedEpisodeAlerts(["sub:1"]);
    expect(readDismissedEpisodeAlerts()).toEqual(["sub:1"]);
    const now = 20 * 24 * 60 * 60 * 1000;
    const pruned = pruneEpisodeReminders(
      [
        { ...reminderFromRelease(release, "Frieren"), at: now - 1000 },
        { ...reminderFromRelease({ ...release, key: "sub:old" }, "Old"), at: now - 30 * 24 * 60 * 60 * 1000 },
      ],
      ["sub:1", "sub:old"],
      now,
    );
    expect(pruned.reminders.map((r) => r.key)).toEqual(["sub:1"]);
    expect(pruned.dismissed).toEqual(["sub:1"]);
  });
});
