import React from "react";
import { createRoot, Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import {
  AnimeDetails,
  DetailAnime,
  descriptionText,
  nextDetailEpisode,
} from "./AnimeDetails";
import { fetchEpisodeMetadata } from "../utils/episodeMetadata";
import { fetchEpisodeAvailability } from "../utils/episodeAvailability";
import { getDubIndex } from "../utils/animeMetadata";
import { fetchAnilist } from "../utils/anilist";
import type { useAccounts } from "../hooks/useAccounts";
jest.mock("../utils/episodeAvailability");
jest.mock("../utils/anilist", () => ({
  ...jest.requireActual("../utils/anilist"),
  fetchAnilist: jest.fn(),
}));
jest.mock("../utils/animeMetadata", () => ({
  ...jest.requireActual("../utils/animeMetadata"),
  getDubIndex: jest.fn().mockResolvedValue({ dubbed: [], partial: [] }),
}));
jest.mock("../utils/episodeMetadata", () => ({
  fetchEpisodeMetadata: jest.fn().mockResolvedValue({}),
}));
jest.mock("./HeroBackdrop", () => ({ HeroBackdrop: () => null }));
jest.mock("./AnimeBadges", () => ({ AnimeBadges: () => null }));
let node: HTMLDivElement, root: Root;
const anime: DetailAnime = {
  id: 1,
  idMal: 11,
  title: { english: "Example" },
  episodes: 12,
  description: "<b>A story</b> " + "about a journey. ".repeat(30),
  averageScore: 85,
  genres: ["Fantasy"],
  seasonYear: 2026,
  format: "TV",
};
beforeEach(() => {
  (getDubIndex as jest.Mock).mockResolvedValue({ dubbed: [], partial: [] });
  (fetchEpisodeMetadata as jest.Mock).mockResolvedValue({});
  (fetchEpisodeAvailability as jest.Mock).mockResolvedValue({ sub: [1], dub: [] });
  (fetchAnilist as jest.Mock).mockReset();
  (fetchAnilist as jest.Mock).mockResolvedValue({ Page: { media: [] } });
  node = document.createElement("div");
  document.body.appendChild(node);
  root = createRoot(node);
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
});
test("episode cards immediately play with selected language and source without changing watched progress", async () => {
  (fetchEpisodeAvailability as jest.Mock).mockResolvedValue({ sub: [1], dub: [5, 6] });
  const play = jest.fn(),
    episode = jest.fn(),
    sync = jest.fn();
  const accounts = {
    connected: { anilist: true, mal: false },
    getListStatus: () => "watching",
    libraryEntries: [
      { anime, provider: "anilist", status: "watching", progress: 4 },
    ],
    libraryLoading: false,
    busy: false,
    checking: false,
    sync,
  } as unknown as ReturnType<typeof useAccounts>;
  await act(async () =>
    root.render(
      <AnimeDetails
        anime={anime}
        accounts={accounts}
        total={12}
        selected={5}
        onEpisode={episode}
        onPlay={play}
        onBack={jest.fn()}
        onSelect={jest.fn()}
        onConnect={jest.fn()}
      />,
    ),
  );
  expect(node.querySelector(".detail-full-title")?.textContent).toBe("Example");
  expect(node.querySelectorAll(".is-watched")).toHaveLength(4);
  expect(node.textContent).toContain("Continue Episode 5");
  expect(node.textContent).not.toContain("MAL synced");
  expect(node.querySelectorAll(".detail-playback")).toHaveLength(1);
  act(() =>
    Array.from(node.querySelectorAll("button"))
      .find((b) => b.textContent === "Dub")!
      .click(),
  );
  act(() =>
    Array.from(node.querySelectorAll("button"))
      .find((b) => b.textContent === "Continue Episode 5")!
      .click(),
  );
  expect(play).toHaveBeenCalledWith(5, "dub", "anipm");
  expect(localStorage.getItem("apex_episode_language")).toBe("dub");
  act(() =>
    (
      node.querySelector(
        '[aria-label="Episode 6, not marked watched"]',
      ) as HTMLButtonElement
    ).click(),
  );
  expect(play).toHaveBeenLastCalledWith(6, "dub", "anipm");
  expect(episode).not.toHaveBeenCalled();
  expect(node.querySelector(".detail-playback .detail-play")).toBeNull();
  expect(node.textContent).not.toContain(
    "Stream availability is checked by the player.",
  );
  const source = node.querySelector<HTMLSelectElement>(
    ".detail-source select",
  )!;
  act(() => {
    source.value = "megaplay";
    source.dispatchEvent(new Event("change", { bubbles: true }));
  });
  act(() =>
    node
      .querySelector<HTMLButtonElement>('[aria-label="Episode 3, watched"]')!
      .click(),
  );
  expect(play).toHaveBeenLastCalledWith(3, "dub", "megaplay");
  expect(sync).not.toHaveBeenCalled();
  expect(node.querySelectorAll(".is-watched")).toHaveLength(4);
  act(() =>
    Array.from(node.querySelectorAll("button"))
      .find((b) => b.textContent === "Read more")!
      .click(),
  );
  expect(node.querySelector(".detail-synopsis .is-collapsed")).toBeNull();
  const status = node.querySelector(
    '[aria-label="List status"]',
  ) as HTMLSelectElement;
  act(() => {
    status.value = "completed";
    status.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(sync).toHaveBeenCalledWith(anime, "completed", 12);
});
test("a sub-only title ignores the saved dub preference without overwriting it", async () => {
  localStorage.setItem("apex_episode_language", "dub");
  const onPlay = jest.fn();
  const accounts = {
    connected: {},
    libraryEntries: [],
    getListStatus: () => null,
  } as unknown as ReturnType<typeof useAccounts>;
  await act(async () => {
    root.render(<AnimeDetails anime={anime} accounts={accounts} total={12} selected={1}
      onEpisode={jest.fn()} onPlay={onPlay} onBack={jest.fn()} onSelect={jest.fn()} onConnect={jest.fn()} />);
  });
  expect(node.querySelector(".detail-audio")?.textContent).toBe("Sub");
  act(() => node.querySelector<HTMLButtonElement>('[aria-label="Episode 1, not marked watched"]')!.click());
  expect(onPlay).toHaveBeenCalledWith(1, "sub", "anipm");
  expect(localStorage.getItem("apex_episode_language")).toBe("dub");
});
test("continue targets the next unwatched episode, honors unfinished local history, and restarts completed series", () => {
  expect(nextDetailEpisode(12, 4)).toBe(5);
  expect(nextDetailEpisode(12, 4, { episode: 7 } as never)).toBe(7);
  expect(nextDetailEpisode(12, 12)).toBe(1);
  expect(
    descriptionText(
      "<img src=x onerror=bad()>Hello &amp; goodbye<script>bad()</script>",
    ),
  ).toBe("Hello & goodbye");
});

test("detail navigation contains only episodes, related anime and recommendations", async () => {
  const select = jest.fn();
  const details = {
    ...anime,
    relations: {
      edges: [
        {
          relationType: "SEQUEL",
          node: {
            id: 2,
            type: "ANIME",
            title: { english: "Sequel" },
            seasonYear: 2020,
            format: "MOVIE",
            episodes: 1,
          },
        },
      ],
    },
    recommendations: {
      nodes: [
        {
          mediaRecommendation: {
            id: 3,
            type: "ANIME",
            title: { english: "Similar anime" },
            seasonYear: 2009,
            format: "TV",
            episodes: 175,
          },
        },
      ],
    },
  };
  const accounts = {
    connected: { anilist: false, mal: false },
    getListStatus: () => undefined,
    libraryEntries: [],
    libraryLoading: false,
  } as unknown as ReturnType<typeof useAccounts>;
  await act(async () =>
    root.render(
      <AnimeDetails
        anime={details}
        accounts={accounts}
        total={12}
        selected={1}
        onEpisode={jest.fn()}
        onPlay={jest.fn()}
        onBack={jest.fn()}
        onSelect={select}
        onConnect={jest.fn()}
      />,
    ),
  );
  expect(
    Array.from(node.querySelectorAll('[role="tab"]')).map((t) => t.textContent),
  ).toEqual(["Episodes12", "Related1", "More Like This1", "Comments"]);
  await act(async () =>
    (node.querySelector("#detail-tab-related") as HTMLButtonElement).click(),
  );
  expect(node.querySelector('[role="tabpanel"]')?.textContent).toContain(
    "Sequel",
  );
  expect(
    node.querySelector(".detail-poster-grid .poster-caption small")?.textContent,
  ).toBe("2020 · MOVIE · 1eps");
  expect(node.querySelector(".detail-poster-grid .poster-title")).toBeNull();
  act(() =>
    (
      node.querySelector("#detail-tab-recommendations") as HTMLButtonElement
    ).click(),
  );
  expect(node.querySelector('[role="tabpanel"]')?.textContent).toContain(
    "Similar anime",
  );
  expect(
    node.querySelector(".detail-poster-grid .poster-caption small")?.textContent,
  ).toBe("2009 · TV · 175eps");
  expect(node.querySelector(".detail-poster-grid .poster-title")).toBeNull();
  act(() =>
    (
      node.querySelector(
        '[aria-label="View details: Similar anime"]',
      ) as HTMLButtonElement
    ).click(),
  );
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
  expect(node.querySelector(".detail-info")).toBeNull();
});
test("related tab expands franchise relations from direct neighbours", async () => {
  (fetchAnilist as jest.Mock).mockResolvedValue({
    Page: {
      media: [
        {
          id: 2,
          relations: {
            edges: [
              {
                relationType: "SEQUEL",
                node: {
                  id: 3,
                  type: "ANIME",
                  title: { english: "Season Three" },
                  seasonYear: 2024,
                  format: "TV",
                  episodes: 12,
                },
              },
              {
                relationType: "SIDE_STORY",
                node: {
                  id: 4,
                  type: "ANIME",
                  title: { english: "Franchise Movie" },
                  seasonYear: 2023,
                  format: "MOVIE",
                  episodes: 1,
                },
              },
              {
                relationType: "CHARACTER",
                node: {
                  id: 9,
                  type: "ANIME",
                  title: { english: "Cameo" },
                },
              },
            ],
          },
        },
      ],
    },
  });
  const details: DetailAnime = {
    ...anime,
    id: 77,
    relations: {
      edges: [
        {
          relationType: "SEQUEL",
          node: {
            id: 2,
            type: "ANIME",
            title: { english: "Season Two" },
            seasonYear: 2022,
            format: "TV",
            episodes: 12,
          },
        },
        {
          relationType: "CHARACTER",
          node: {
            id: 9,
            type: "ANIME",
            title: { english: "Cameo" },
          },
        },
        {
          relationType: "SIDE_STORY",
          node: {
            id: 8,
            type: "ANIME",
            title: { english: "Side Story OVA" },
            seasonYear: 2022,
            format: "TV",
            episodes: 1,
          },
        },
      ],
    },
  };
  const accounts = {
    connected: { anilist: false, mal: false },
    getListStatus: () => undefined,
    libraryEntries: [],
    libraryLoading: false,
  } as unknown as ReturnType<typeof useAccounts>;
  await act(async () =>
    root.render(
      <AnimeDetails
        anime={details}
        accounts={accounts}
        total={12}
        selected={1}
        onEpisode={jest.fn()}
        onPlay={jest.fn()}
        onBack={jest.fn()}
        onSelect={jest.fn()}
        onConnect={jest.fn()}
      />,
    ),
  );
  await act(async () =>
    (node.querySelector("#detail-tab-related") as HTMLButtonElement).click(),
  );
  const panel = node.querySelector('[role="tabpanel"]');
  expect(panel?.textContent).toContain("Season Two");
  expect(panel?.textContent).toContain("Season Three");
  expect(panel?.textContent).toContain("Franchise Movie");
  expect(panel?.textContent).not.toContain("Cameo");
  expect(panel?.textContent).not.toContain("Side Story OVA");
  expect(node.querySelector("#detail-tab-related")?.textContent).toContain("3");
  expect(fetchAnilist).toHaveBeenCalledWith(
    expect.stringContaining("RelatedAnime"),
    { ids: [2, 8] },
    expect.any(AbortSignal),
  );
});
