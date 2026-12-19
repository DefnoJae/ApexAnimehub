const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fetchReviews, handler, normalize } = require("./reviews.cjs");

const originalFetch = global.fetch;

test("fetches review pages beyond the old ten-page ceiling", async () => {
  let requestBody;
  global.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      data: {
        Media: {
          id: 900001,
          reviews: {
            pageInfo: { hasNextPage: true, currentPage: 11 },
            nodes: [],
          },
        },
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const result = await fetchReviews(900001, 11);
    assert.equal(requestBody.variables.page, 11);
    assert.equal(requestBody.variables.perPage, 25);
    assert.equal(result.pagination.hasNextPage, true);
  } finally {
    global.fetch = originalFetch;
  }
});

test("retains the upstream error body in the proxy failure for diagnostics", async () => {
  global.fetch = async () => new Response("API temporarily unavailable", { status: 403 });

  try {
    await assert.rejects(
      fetchReviews(900005, 1),
      /AniList reviews unavailable \(403\): API temporarily unavailable/,
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("the review endpoint preserves page numbers above ten", async () => {
  let requestBody;
  global.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      data: {
        Media: {
          id: 900004,
          reviews: {
            pageInfo: { hasNextPage: false, currentPage: 11 },
            nodes: [],
          },
        },
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const response = {
    statusCode: 0,
    headers: {},
    body: "",
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers;
    },
    end(body) {
      this.body = body;
    },
  };

  try {
    await handler({ url: "/api/mal-reviews?anilistId=900004&page=11" }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(requestBody.variables.page, 11);
    assert.equal(JSON.parse(response.body).pagination.page, 11);
  } finally {
    global.fetch = originalFetch;
  }
});

test("treats a GraphQL error as a load failure rather than an empty review list", async () => {
  global.fetch = async () => new Response(JSON.stringify({
    errors: [{ message: "Temporary API failure" }],
    data: { Media: null },
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  try {
    await assert.rejects(fetchReviews(900002, 1), /AniList GraphQL error/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("removes embedded image markdown instead of showing its URL as review text", () => {
  const review = normalize({
    id: 900003,
    body: "Good review\n![poster](https://example.com/poster.jpg)",
    summary: "Summary",
    user: { name: "Reviewer" },
  });

  assert.equal(review.text, "Good review");
  assert.equal("avatar" in review, false);
});
