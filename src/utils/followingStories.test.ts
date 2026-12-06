jest.mock("./anilistAuth", () => ({
  anilistRequest: jest.fn(),
  AniListAuthError: class AniListAuthError extends Error {},
}));
import { AniListAuthError, anilistRequest } from "./anilistAuth";
import {
  fetchFollowingStories,
  groupStories,
  oldestUnseen,
  activityLabel,
} from "./followingStories";
const row = {
  id: 1,
  createdAt: 100,
  status: "watched episode",
  progress: "2 - 3",
  user: {
    id: 5,
    name: "Friend",
    avatar: { large: "https://example.com/avatar.png" },
  },
  media: { id: 10, type: "ANIME", title: { english: "Example" } },
};
beforeEach(() => {
  jest.clearAllMocks();
});
test("groups anime list updates by stable user IDs, sorts activities, and ignores duplicates and unsafe images", () => {
  const groups = groupStories([
    row,
    { ...row, id: 2, createdAt: 90 },
    {
      ...row,
      id: 3,
      user: { ...row.user, id: 6 },
      media: { ...row.media, type: "MANGA" },
    },
    row,
    { ...row, id: 4, media: { ...row.media, isAdult: true } },
  ]);
  expect(groups).toHaveLength(1);
  expect(groups[0].activities.map((a) => a.id)).toEqual([2, 1]);
  expect(activityLabel(groups[0].activities[1])).toBe("Watched episode 2 - 3");
  expect(
    groupStories([
      {
        ...row,
        user: { ...row.user, avatar: { large: "javascript:alert(1)" } },
      },
    ])[0].user.avatar,
  ).toBeUndefined();
});
test("uses direct AniList requests, verifies account identity, batches ratings and caches per account", async () => {
  (anilistRequest as jest.Mock)
    .mockResolvedValueOnce({ Viewer: { id: 77 }, Page: { activities: [row] } })
    .mockResolvedValueOnce({
      Viewer: { id: 77 },
      u5: { mediaList: [{ mediaId: 10, score: 8 }] },
    });
  const signal = new AbortController().signal;
  const result = await fetchFollowingStories("77", signal);
  expect(result.groups[0].activities[0].score).toBe(8);
  expect(anilistRequest).toHaveBeenCalledWith(
    expect.stringContaining("isFollowing:true"),
    expect.anything(),
    signal,
  );
  await fetchFollowingStories("77", signal);
  expect(anilistRequest).toHaveBeenCalledTimes(2);
  (anilistRequest as jest.Mock).mockRejectedValueOnce(new Error("unavailable"));
  await expect(fetchFollowingStories("88", signal)).rejects.toThrow(
    "unavailable",
  );
});

test("maps AniList auth failures to the existing reconnect message", async () => {
  const signal = new AbortController().signal;
  (anilistRequest as jest.Mock).mockRejectedValueOnce(
    new AniListAuthError("expired"),
  );
  await expect(fetchFollowingStories("99", signal)).rejects.toThrow(
    "Reconnect AniList to view following activity.",
  );
});

test("maps non-auth AniList failures, including rate limits, to the exact unavailable message", async () => {
  (anilistRequest as jest.Mock).mockRejectedValueOnce(
    Object.assign(
      new Error("AniList rate limit reached. Please try again later."),
      { status: 429 },
    ),
  );
  await expect(
    fetchFollowingStories("100", new AbortController().signal),
  ).rejects.toThrow(
    new Error("Following activity is temporarily unavailable."),
  );
});

test("rethrows an aborted request unchanged when the signal is aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  const abortError = Object.assign(new Error("The operation was aborted"), {
    name: "AbortError",
  });
  (anilistRequest as jest.Mock).mockRejectedValueOnce(abortError);
  await expect(fetchFollowingStories("101", controller.signal)).rejects.toBe(
    abortError,
  );
});

test("rethrows an AbortError by name even when the signal is not aborted", async () => {
  const abortError = Object.assign(new Error("The operation was aborted"), {
    name: "AbortError",
  });
  (anilistRequest as jest.Mock).mockRejectedValueOnce(abortError);
  await expect(
    fetchFollowingStories("102", new AbortController().signal),
  ).rejects.toBe(abortError);
});

test("starts at the oldest unseen activity, including unseen activities inside an older user group", () => {
  const groups = groupStories([
    row,
    { ...row, id: 2, createdAt: 200 },
    { ...row, id: 3, createdAt: 300, user: { ...row.user, id: 6 } },
  ]);
  expect(oldestUnseen(groups, [3, 2])).toEqual({ userIndex: 1, index: 0 });
  expect(oldestUnseen(groups, [])).toEqual({ userIndex: 1, index: 0 });
});

test("oldest unseen advances past remembered views and starts at newest when all caught up", () => {
  const groups = groupStories([
    row,
    { ...row, id: 21, createdAt: 210 },
    { ...row, id: 22, createdAt: 220, user: { ...row.user, id: 6 } },
  ]);
  expect(oldestUnseen(groups, [1])).toEqual({ userIndex: 1, index: 1 });
  expect(oldestUnseen(groups, [1, 21])).toEqual({ userIndex: 0, index: 0 });
  expect(oldestUnseen(groups, [1, 21, 22])).toEqual({ userIndex: 0, index: 0 });
});
