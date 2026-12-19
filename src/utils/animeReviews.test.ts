import { fetchAnimeReviews } from "./animeReviews";

jest.mock("./anilistBudget", () => ({
  acquireAniListRequest: jest.fn().mockResolvedValue(undefined),
}));

const originalFetch = global.fetch;

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    json: async () => body,
  } as Response;
}

afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

test("requests a larger review page without imposing a short page ceiling", async () => {
  global.fetch = jest.fn().mockResolvedValue(jsonResponse({
    data: {
      Media: {
        id: 700001,
        reviews: {
          pageInfo: { hasNextPage: true, currentPage: 11 },
          nodes: [],
        },
      },
    },
  }));

  const result = await fetchAnimeReviews(700001, 11);
  const request = (global.fetch as jest.Mock).mock.calls[0];
  const body = JSON.parse(request[1].body);

  expect(body.variables).toEqual({ id: 700001, page: 11, perPage: 25 });
  expect(result.pagination).toEqual({ hasNextPage: true, page: 11 });
});

test("falls back to the same-origin API when AniList returns GraphQL errors", async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(jsonResponse({
      errors: [{ message: "Temporary failure" }],
      data: { Media: null },
    }))
    .mockResolvedValueOnce(jsonResponse({
      reviews: [{ id: 1, user: "Reviewer", text: "Review text", date: "", score: 8 }],
      pagination: { hasNextPage: false, page: 1 },
    }));

  const result = await fetchAnimeReviews(700002, 1);

  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect((global.fetch as jest.Mock).mock.calls[1][0]).toContain("/api/mal-reviews?");
  expect(result.reviews).toHaveLength(1);
});
