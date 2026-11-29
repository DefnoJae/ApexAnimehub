import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { useRatingPrompt } from "./useRatingPrompt";
import type { LibraryAnime } from "./useLibrary";

function makeEntry(
  overrides: Partial<LibraryAnime> & { score?: number } = {},
): LibraryAnime {
  return {
    id: overrides.id ?? 1,
    idMal: overrides.idMal,
    title: { english: overrides.title?.english ?? "Test" },
    coverImage: { extraLarge: "https://example.com/cover.jpg" },
    ...overrides,
  } as LibraryAnime;
}

function makeAccounts(entries: LibraryAnime[], sync?: jest.Mock) {
  return {
    libraryEntries: entries.map((anime) => ({
      anime,
      status: "completed",
      progress: 0,
      score: (anime as any).__score ?? 0,
      updatedAt: Date.now(),
    })),
    sync: sync ?? (jest.fn().mockResolvedValue([]) as any),
  } as any;
}

let node: HTMLDivElement, root: ReturnType<typeof createRoot>;
let captured: any = null;
function Harness({ accounts, isWatching }: any) {
  captured = useRatingPrompt({ accounts, isWatching });
  return <span data-testid="prompt-id">{captured.promptAnime?.id ?? null}</span>;
}

beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers();
  node = document.createElement("div");
  root = createRoot(node);
  captured = null;
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

test("finds unrated completed entry and returns it as promptAnime", () => {
  const accounts = makeAccounts([
    makeEntry({ id: 1, __score: 8 }),
    makeEntry({ id: 2, __score: 0 }),
  ]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("2");
});

test("does not prompt while watching", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={true} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("");
  expect(accounts.sync).not.toHaveBeenCalled();
});

test("does not re-prompt an anime already prompted this cycle", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("2");
  act(() => root.unmount());
  // Fresh root for the second render; prompted state persists in localStorage.
  node = document.createElement("div");
  root = createRoot(node);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("");
  expect(accounts.sync).not.toHaveBeenCalled();
});

test("does not scrub within 12 hours of the last scrub", () => {
  const now = Date.now();
  jest.setSystemTime(now);
  localStorage.setItem("apex_rating_prompt_last_scrub_v1", String(now));
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("");
});

test("rateAnime calls sync with the score and clears the prompt", async () => {
  const sync = jest.fn().mockResolvedValue([]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(captured.promptAnime?.id).toBe(2);
  await act(async () => {
    await captured.rateAnime(7);
  });
  expect(sync).toHaveBeenCalledWith(
    expect.objectContaining({ id: 2 }),
    "completed",
    undefined,
    undefined,
    { score: 7 },
  );
  expect(captured.promptAnime).toBeNull();
});

test("hides prompt when watching becomes true", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("2");
  act(() => root.render(<Harness accounts={accounts} isWatching={true} />));
  expect(
    node.querySelector<HTMLElement>('[data-testid="prompt-id"]')?.textContent,
  ).toBe("");
});

test("hidePrompt clears the prompt without calling sync", () => {
  const sync = jest.fn().mockResolvedValue([]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  act(() => {
    captured.hidePrompt();
  });
  expect(captured.promptAnime).toBeNull();
  expect(sync).not.toHaveBeenCalled();
});
