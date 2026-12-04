import { fetchAnilist } from "./anilist";
import { expandRelatedAnime, relevantRelations } from "./relatedAnime";

jest.mock("./anilist", () => ({ fetchAnilist: jest.fn() }));

const edge = (
  relationType: string,
  node: { id: number; type?: string; format?: string },
) => ({
  relationType,
  node,
});

beforeEach(() => {
  (fetchAnilist as jest.Mock).mockReset();
});

test("keeps only verified sequels, prequels and movies", () => {
  const result = relevantRelations([
    edge("SEQUEL", { id: 2, type: "ANIME" }),
    edge("PREQUEL", { id: 3, type: "ANIME" }),
    edge("SIDE_STORY", { id: 4, type: "ANIME", format: "TV" }),
    edge("SIDE_STORY", { id: 5, type: "ANIME", format: "MOVIE" }),
    edge("CHARACTER", { id: 6, type: "ANIME" }),
    edge("ADAPTATION", { id: 7, type: "MANGA" }),
  ]);
  expect(result.map((item) => item.node.id)).toEqual([2, 3, 5]);
});

test("adds verified relations from direct neighbours and caches the merged list", async () => {
  (fetchAnilist as jest.Mock).mockResolvedValue({
    Page: {
      media: [
        {
          id: 2,
          relations: {
            edges: [
              edge("SEQUEL", { id: 3, type: "ANIME" }),
              edge("SIDE_STORY", { id: 4, type: "ANIME", format: "TV" }),
              edge("SIDE_STORY", { id: 5, type: "ANIME", format: "MOVIE" }),
              edge("CHARACTER", { id: 6, type: "ANIME" }),
              edge("PREQUEL", { id: 300, type: "ANIME" }),
            ],
          },
        },
      ],
    },
  });
  const direct = [edge("SEQUEL", { id: 2, type: "ANIME" })];
  const first = await expandRelatedAnime(
    300,
    direct,
    new AbortController().signal,
  );
  expect(first.map((item) => item.node.id)).toEqual([2, 3, 5]);
  expect(fetchAnilist).toHaveBeenCalledTimes(1);

  const second = await expandRelatedAnime(
    300,
    direct,
    new AbortController().signal,
  );
  expect(second.map((item) => item.node.id)).toEqual([2, 3, 5]);
  expect(fetchAnilist).toHaveBeenCalledTimes(1);
});

test("uses excluded side stories as seeds without displaying them", async () => {
  (fetchAnilist as jest.Mock).mockResolvedValue({
    Page: {
      media: [
        {
          id: 5,
          relations: {
            edges: [
              edge("SEQUEL", { id: 6, type: "ANIME" }),
              edge("SIDE_STORY", { id: 8, type: "ANIME", format: "TV" }),
            ],
          },
        },
      ],
    },
  });
  const seeds = [
    edge("SEQUEL", { id: 2, type: "ANIME" }),
    edge("SIDE_STORY", { id: 5, type: "ANIME", format: "TV" }),
  ];
  const result = await expandRelatedAnime(
    301,
    seeds,
    new AbortController().signal,
  );
  expect(result.map((item) => item.node.id)).toEqual([2, 6]);
  expect(fetchAnilist).toHaveBeenCalledWith(
    expect.stringContaining("RelatedAnime"),
    { ids: [2, 5] },
    expect.any(AbortSignal),
  );
});

test("propagates a rate-limit failure so the caller can keep direct relations", async () => {
  (fetchAnilist as jest.Mock).mockRejectedValue(new Error("429"));
  await expect(
    expandRelatedAnime(
      302,
      [edge("SEQUEL", { id: 2, type: "ANIME" })],
      new AbortController().signal,
    ),
  ).rejects.toThrow("429");
});
