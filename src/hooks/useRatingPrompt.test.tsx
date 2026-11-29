import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { useRatingPrompt } from "./useRatingPrompt";
import type { LibraryAnime } from "./useLibrary";

const SCRUB_KEY = "apex_rating_prompt_last_scrub_v1";
const PROMPTED_KEY = "apex_rating_prompt_prompted_v1";

function makeEntry(
  overrides: Partial<LibraryAnime> & { __score?: number } = {},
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
    checking: false,
    libraryLoading: false,
    connected: { anilist: true, mal: true },
  } as any;
}

let node: HTMLDivElement, root: ReturnType<typeof createRoot>;
let harness: any = null;
function Harness({ accounts, isWatching }: any) {
  harness = useRatingPrompt({ accounts, isWatching });
  return (
    <div>
      <span data-testid="prompt-id">{harness.promptAnime?.id ?? null}</span>
      <button data-testid="hide" onClick={harness.hidePrompt}>
        Hide
      </button>
    </div>
  );
}

beforeEach(() => {
  localStorage.removeItem(SCRUB_KEY);
  localStorage.removeItem(PROMPTED_KEY);
  node = document.createElement("div");
  root = createRoot(node);
  harness = null;
});
afterEach(() => {
  act(() => root.unmount());
});

function promptId(): string {
  return node.querySelector<HTMLElement>('[data-testid="prompt-id"]')
    ?.textContent ?? "";
}

test("finds unrated completed entry and returns it as promptAnime", () => {
  const accounts = makeAccounts([
    makeEntry({ id: 1, __score: 8 }),
    makeEntry({ id: 2, __score: 0 }),
  ]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
});

test("does not prompt while watching", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={true} />));
  expect(promptId()).toBe("");
  expect(accounts.sync).not.toHaveBeenCalled();
});

test("does not re-prompt an anime already prompted this cycle", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  act(() => root.unmount());
  node = document.createElement("div");
  root = createRoot(node);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");
  expect(accounts.sync).not.toHaveBeenCalled();
});

test("does not scrub within 12 hours of the last scrub", () => {
  localStorage.setItem(SCRUB_KEY, String(Date.now()));
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");
});

test("does not record a scrub while the account list is still hydrating", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  accounts.checking = true;
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");
  expect(localStorage.getItem(SCRUB_KEY)).toBeNull();

  accounts.checking = false;
  accounts.libraryEntries = [];
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");
  expect(localStorage.getItem(SCRUB_KEY)).toBeNull();

  accounts.libraryEntries = [
    { anime: makeEntry({ id: 2, __score: 0 }), status: "completed", score: 0 },
  ];
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
});

test("rateAnime calls sync with the score and clears the prompt after animation", async () => {
  const sync = jest.fn().mockResolvedValue([]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  await act(async () => {
    await harness.rateAnime(7);
  });
  expect(sync).toHaveBeenCalledWith(
    expect.objectContaining({ id: 2 }),
    "completed",
    undefined,
    false,
    { scores: { anilist: 7, mal: 7 } },
  );
  expect(promptId()).toBe("");
}, 10000);

test("hides prompt when watching becomes true", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  act(() => root.render(<Harness accounts={accounts} isWatching={true} />));
  expect(promptId()).toBe("");
});

test("hidePrompt clears the prompt without calling sync", () => {
  const sync = jest.fn().mockResolvedValue([]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  const hide = node.querySelector<HTMLElement>('[data-testid="hide"]');
  expect(hide).not.toBeNull();
  act(() => {
    hide!.click();
  });
  expect(harness.promptAnime).toBeNull();
  expect(sync).not.toHaveBeenCalled();
});
