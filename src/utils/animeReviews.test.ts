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

test("does not send a forbidden AniList response through the blocked Worker proxy", async () => {
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 403 } as Response);

  await expect(fetchAnimeReviews(700003, 1)).rejects.toThrow("Reviews unavailable");
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe("https://graphql.anilist.co");
});

test("surfaces AniList GraphQL errors without retrying through the blocked Worker proxy", async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(jsonResponse({
    errors: [{ message: "Temporarily unavailable" }],
    data: { Media: null },
  }));

  await expect(fetchAnimeReviews(700002, 1)).rejects.toThrow("AniList GraphQL error");
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe("https://graphql.anilist.co");
});
