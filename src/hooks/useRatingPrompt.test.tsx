import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import {
  PROMPTED_KEY,
  SCRUB_KEY,
  useRatingPrompt,
} from "./useRatingPrompt";
import type { LibraryAnime } from "./useLibrary";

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
      <span data-testid="submitting">{String(harness.isSubmitting)}</span>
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
  jest.useRealTimers();
});

function promptId(): string {
  return node.querySelector<HTMLElement>('[data-testid="prompt-id"]')
    ?.textContent ?? "";
}

function remount(accounts: any, isWatching = false) {
  act(() => root.unmount());
  node = document.createElement("div");
  root = createRoot(node);
  act(() => root.render(<Harness accounts={accounts} isWatching={isWatching} />));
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

test("does not scrub within 2 hours of the last scrub", () => {
  localStorage.setItem(SCRUB_KEY, String(Date.now()));
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");
});

test("scrubs again once 2 hours have passed", () => {
  localStorage.setItem(SCRUB_KEY, String(Date.now() - (2 * 60 * 60 * 1000 + 1000)));
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
});

test("shows the next prompt when the cooldown expires without a refresh", () => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => "visible",
  });
  jest.useFakeTimers("modern");
  jest.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  localStorage.setItem(
    SCRUB_KEY,
    String(Date.now() - (2 * 60 * 60 * 1000 - 5 * 60 * 1000)),
  );
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");

  act(() => {
    jest.advanceTimersByTime(5 * 60 * 1000 + 1000);
  });
  expect(promptId()).toBe("2");
});

test("re-checks after 2 hours when the page becomes visible", () => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => "visible",
  });
  localStorage.setItem(SCRUB_KEY, String(Date.now()));
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("");

  localStorage.setItem(SCRUB_KEY, String(Date.now() - (2 * 60 * 60 * 1000 + 1000)));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(promptId()).toBe("2");
});

test("dismissing a prompt skips that anime and picks another later", () => {
  const accounts = makeAccounts([
    makeEntry({ id: 2, __score: 0 }),
    makeEntry({ id: 3, __score: 0 }),
  ]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  act(() => {
    node.querySelector<HTMLElement>('[data-testid="hide"]')!.click();
  });
  expect(promptId()).toBe("");

  localStorage.removeItem(SCRUB_KEY);
  remount(accounts);
  expect(promptId()).toBe("3");
});

test("no new prompt within 2 hours of a dismissal, even after refresh", () => {
  const accounts = makeAccounts([
    makeEntry({ id: 2, __score: 0 }),
    makeEntry({ id: 3, __score: 0 }),
  ]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  act(() => {
    node.querySelector<HTMLElement>('[data-testid="hide"]')!.click();
  });
  remount(accounts);
  expect(promptId()).toBe("");
});

test("a successfully rated anime is not prompted again even if local cache lags", async () => {
  const sync = jest.fn().mockResolvedValue([{ success: true }]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  await act(async () => {
    await harness.rateAnime(7);
  });
  localStorage.removeItem(SCRUB_KEY);
  remount(accounts);
  expect(promptId()).toBe("");
  expect(sync).toHaveBeenCalledTimes(1);
});

test("rateAnime calls sync with the score and clears the prompt", async () => {
  const sync = jest.fn().mockResolvedValue([{ success: true }]);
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

test("ignores repeated rating clicks while a submission is in flight", async () => {
  const sync = jest.fn().mockResolvedValue([{ success: true }]);
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })], sync);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  await act(async () => {
    await Promise.all([harness.rateAnime(7), harness.rateAnime(9)]);
  });
  expect(sync).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalledWith(
    expect.anything(),
    "completed",
    undefined,
    false,
    { scores: { anilist: 7, mal: 7 } },
  );
}, 10000);

test("keeps an open prompt when watching becomes true", () => {
  const accounts = makeAccounts([makeEntry({ id: 2, __score: 0 })]);
  act(() => root.render(<Harness accounts={accounts} isWatching={false} />));
  expect(promptId()).toBe("2");
  act(() => root.render(<Harness accounts={accounts} isWatching={true} />));
  expect(promptId()).toBe("2");
});
