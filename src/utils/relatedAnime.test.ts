import { fetchAnilist } from "./anilist";
import { expandRelatedAnime, relevantRelations } from "./relatedAnime";

jest.mock("./anilist", () => ({ fetchAnilist: jest.fn() }));

const edge = (relationType: string, node: { id: number; type?: string }) => ({
  relationType,
  node,
});

beforeEach(() => {
  (fetchAnilist as jest.Mock).mockReset();
});

test("keeps only anime franchise relations", () => {
  const result = relevantRelations([
    edge("SEQUEL", { id: 2, type: "ANIME" }),
    edge("CHARACTER", { id: 3, type: "ANIME" }),
    edge("ADAPTATION", { id: 4, type: "MANGA" }),
    edge("SIDE_STORY", { id: 5, type: "ANIME" }),
  ]);
  expect(result.map((item) => item.node.id)).toEqual([2, 5]);
});

test("adds relations from direct neighbours and caches the merged list", async () => {
  (fetchAnilist as jest.Mock).mockResolvedValue({
    Page: {
      media: [
        {
          id: 2,
          relations: {
            edges: [
              edge("SEQUEL", { id: 3, type: "ANIME" }),
              edge("SIDE_STORY", { id: 4, type: "ANIME" }),
              edge("CHARACTER", { id: 6, type: "ANIME" }),
              edge("PREQUEL", { id: 200, type: "ANIME" }),
            ],
          },
        },
      ],
    },
  });
  const direct = [edge("SEQUEL", { id: 2, type: "ANIME" })];
  const first = await expandRelatedAnime(
    200,
    direct,
    new AbortController().signal,
  );
  expect(first.map((item) => item.node.id)).toEqual([2, 3, 4]);
  expect(fetchAnilist).toHaveBeenCalledTimes(1);

  const second = await expandRelatedAnime(
    200,
    direct,
    new AbortController().signal,
  );
  expect(second.map((item) => item.node.id)).toEqual([2, 3, 4]);
  expect(fetchAnilist).toHaveBeenCalledTimes(1);
});

test("propagates a rate-limit failure so the caller can keep direct relations", async () => {
  (fetchAnilist as jest.Mock).mockRejectedValue(new Error("429"));
  await expect(
    expandRelatedAnime(
      201,
      [edge("SEQUEL", { id: 2, type: "ANIME" })],
      new AbortController().signal,
    ),
  ).rejects.toThrow("429");
});
