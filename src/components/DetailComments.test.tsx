import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { DetailComments } from "./DetailComments";
import { fetchAnimeReviews } from "../utils/animeReviews";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../utils/animeReviews", () => ({
  fetchAnimeReviews: jest.fn(),
}));

const review = {
  id: 1,
  user: "Reviewer",
  avatar: "https://example.com/avatar.jpg",
  url: "https://anilist.co/review/1",
  score: 8,
  date: "2026-01-01T00:00:00.000Z",
  spoiler: false,
  helpful: 0,
  text: "A complete review body with enough detail to read.",
  summary: "A review summary",
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  (fetchAnimeReviews as jest.Mock).mockResolvedValue({
    reviews: [review],
    pagination: { hasNextPage: false, page: 1 },
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.querySelectorAll(".detail-comment-overlay").forEach((overlay) => overlay.remove());
  jest.clearAllMocks();
});

test("opens the full review in a body-level modal without loading review images", async () => {
  await act(async () => {
    root.render(<DetailComments anilistId={1} />);
  });

  const reviewButton = host.querySelector<HTMLButtonElement>(
    '[aria-label="Open review by Reviewer"]',
  );
  expect(reviewButton).not.toBeNull();

  act(() => reviewButton!.click());

  const dialog = document.body.querySelector<HTMLElement>(".detail-comment-overlay");
  expect(dialog).not.toBeNull();
  expect(host.querySelector(".detail-comment-overlay")).toBeNull();
  expect(dialog?.getAttribute("role")).toBe("dialog");
  expect(dialog?.textContent).toContain(review.text);
  expect(host.querySelectorAll(".detail-comment-avatar img")).toHaveLength(0);
  expect(dialog?.querySelectorAll("img")).toHaveLength(0);
});

test("retries a failed next page instead of skipping ahead", async () => {
  (fetchAnimeReviews as jest.Mock)
    .mockResolvedValueOnce({ reviews: [review], pagination: { hasNextPage: true, page: 1 } })
    .mockRejectedValueOnce(new Error("temporary failure"))
    .mockResolvedValueOnce({
      reviews: [{ ...review, id: 2, user: "Second reviewer" }],
      pagination: { hasNextPage: false, page: 2 },
    });

  await act(async () => {
    root.render(<DetailComments anilistId={2} />);
  });

  const loadMore = host.querySelector<HTMLButtonElement>(".detail-comments-more")!;
  act(() => loadMore.click());
  expect(loadMore.disabled).toBe(true);

  await act(async () => {
    await Promise.resolve();
  });
  expect(loadMore.textContent).toBe("Retry");

  await act(async () => {
    loadMore.click();
    await Promise.resolve();
  });

  expect(fetchAnimeReviews).toHaveBeenNthCalledWith(2, 2, 2, expect.any(AbortSignal));
  expect(fetchAnimeReviews).toHaveBeenNthCalledWith(3, 2, 2, expect.any(AbortSignal));
  expect(host.textContent).toContain("Second reviewer");
});

test("explains when AniList has no reviews for a title", async () => {
  (fetchAnimeReviews as jest.Mock).mockResolvedValue({
    reviews: [],
    pagination: { hasNextPage: false, page: 1 },
  });

  await act(async () => {
    root.render(<DetailComments anilistId={999} />);
  });

  expect(host.textContent).toContain("AniList has no reviews for this anime yet.");
});
