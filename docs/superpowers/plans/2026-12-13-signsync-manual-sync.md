# SignSync Manual Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a right-side manual sync overlay to SignSync that aligns the selected Signs & Songs track to the real player clock with one click.

**Architecture:** Extend the existing `SignSync` overlay with a second "manual" mode. A small pure-logic utility owns offset math, formatting, and storage keys. Both players pass a `transport` prop (seek/play/pause) into `SignSync`; rendering, ASS/libass, and `/api/signsync` stay unchanged.

**Tech Stack:** React 18 + TypeScript, react-scripts/Jest, existing libass-wasm renderer, localStorage, Cloudflare Pages/Worker deployment.

**Spec:** `docs/superpowers/specs/2026-12-13-signsync-manual-sync-design.md`

## Global Constraints

- No new npm dependencies.
- Offset clamp: `-120` to `+120` seconds; positive = subtitles later.
- The offset is absolute: `offset = playbackTime - cue.start`, never additive.
- Original cue timestamps and durations never change; only the applied offset changes.
- Persist per `animeId + episode + language + trackId`; one episode/source/track must not affect another.
- Opening manual sync must not pause, seek, reload, or reflow playback.
- Do not change dialogue subtitles, the player's own caption track, `/api/signsync`, or `StyledSigns`.
- Keys: `apex_signsync_offset_v1_<animeId>_<episode>_<lang>_<trackId>`, legacy `apex_signsync_v1_<animeId>_<lang>`.
- No video streaming during verification; all checks are local.

## Review Focus

- **Stale/zero player clock:** clicking Sync before Ani.pm reports time must not compute a bogus offset. Expect the action disabled until `now > 0`.
- **Wrong line selected:** a cue more than 120s from playback must not silently clamp to ±120. Expect a disabled action with an explanation.
- **Track switching:** changing source must load that source's saved offset without writing the previous offset over it.
- **Fullscreen:** the settings panel still closes, but the manual overlay stays usable.
- **Legacy migration:** an old per-anime delay is migrated once, then later episodes/sources start at 0.
- **Filtered follow:** with a search active, follow must not scroll to a row hidden by the filter.

---

### Task 1: Offset utilities

**Files:**
- Create: `src/utils/signSyncOffset.ts`
- Test: `src/utils/signSyncOffset.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `OFFSET_LIMIT: 120`
  - `clampOffset(value: number): number`
  - `calculateOffset(playbackSeconds: number, cueStartSeconds: number): number`
  - `formatClock(seconds: number): string`
  - `formatOffset(seconds: number): string`
  - `offsetStorageKey(animeId: number, episode: number, language: string, trackId: string): string`
  - `readSavedOffset(key: string): number`
  - `writeSavedOffset(key: string, value: number): void`
  - `clearSavedOffset(key: string): void`

- [ ] **Step 1: Write the failing test**

```ts
import {
  OFFSET_LIMIT,
  calculateOffset,
  clampOffset,
  clearSavedOffset,
  formatClock,
  formatOffset,
  offsetStorageKey,
  readSavedOffset,
  writeSavedOffset,
} from "./signSyncOffset";

beforeEach(() => localStorage.clear());

test("clamps offsets to the supported range", () => {
  expect(clampOffset(6.3)).toBe(6.3);
  expect(clampOffset(999)).toBe(OFFSET_LIMIT);
  expect(clampOffset(-999)).toBe(-OFFSET_LIMIT);
  expect(clampOffset(Number.NaN)).toBe(0);
});

test("click offset uses playback minus cue start", () => {
  expect(calculateOffset(122.4, 116.1)).toBeCloseTo(6.3);
  expect(calculateOffset(100, 106)).toBeCloseTo(-6);
  expect(calculateOffset(Number.NaN, 10)).toBe(0);
});

test("formats playback clocks and offsets", () => {
  expect(formatClock(122.4)).toBe("02:02.4");
  expect(formatClock(3722.1)).toBe("1:02:02.1");
  expect(formatOffset(6.3)).toBe("+6.3s");
  expect(formatOffset(-4)).toBe("-4.0s");
  expect(formatOffset(0)).toBe("0.0s");
  expect(formatOffset(-0.001)).toBe("0.0s");
});

test("stores, reads, clamps and clears offsets per track", () => {
  const key = offsetStorageKey(1, 2, "sub", "987");
  expect(key).toBe("apex_signsync_offset_v1_1_2_sub_987");
  writeSavedOffset(key, 6.3);
  expect(readSavedOffset(key)).toBe(6.3);
  writeSavedOffset(key, 500);
  expect(readSavedOffset(key)).toBe(120);
  writeSavedOffset(key, 0);
  expect(localStorage.getItem(key)).toBeNull();
  clearSavedOffset(key);
  expect(readSavedOffset(key)).toBe(0);
  expect(readSavedOffset("missing")).toBe(0);
  localStorage.setItem(key, "not-a-number");
  expect(readSavedOffset(key)).toBe(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:ci -- --testPathPattern=signSyncOffset`
Expected: FAIL — cannot resolve `./signSyncOffset`.

- [ ] **Step 3: Implement the utility**

Implement the exported names above. Rules:

- `clampOffset` returns `0` for non-finite input, otherwise `Math.max(-120, Math.min(120, value))`.
- `calculateOffset` returns `0` when either input is non-finite, else `playbackSeconds - cueStartSeconds` (unclamped; callers clamp).
- `formatClock` rounds to one decimal, uses `mm:ss.s`, and adds `h:` only when hours > 0.
- `formatOffset` rounds to one decimal, normalizes `-0` to `0`, prints `0.0s` without a sign.
- `readSavedOffset` parses `localStorage`, accepts only finite numbers, clamps them.
- `writeSavedOffset` clamps; a clamped value of 0 removes the key.
- All storage access is wrapped in `try/catch`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:ci -- --testPathPattern=signSyncOffset`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/utils/signSyncOffset.ts src/utils/signSyncOffset.test.ts docs/superpowers/specs/2026-12-13-signsync-manual-sync-design.md docs/superpowers/plans/2026-12-13-signsync-manual-sync.md
git commit -m "feat: add signsync offset utilities"
```

---

### Task 2: Manual mode shell, transport, offset and persistence

**Files:**
- Modify: `src/components/SignSync.tsx`
- Modify: `src/components/signSync.css`
- Test: `src/components/SignSync.test.tsx`

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `SignSync` accepts
  ```ts
  transport?: {
    seekBy(seconds: number): void;
    seek(seconds: number): void;
    togglePlay(): void;
    paused(): boolean;
  };
  ```
  The manual view exposes `data-testid="signsync-manual"`, `.signsync-clock`,
  `.signsync-offset-value`, `.signsync-apply`, `.signsync-reset`, and
  `.signsync-rewind` / `.signsync-play` / `.signsync-forward`.

- [ ] **Step 1: Write the failing tests**

Add this harness and tests to `src/components/SignSync.test.tsx` (keep the existing test intact):

```tsx
const ONE_TRACK = {
  tracks: [
    {
      id: "1",
      label: "Signs A",
      cues: [{ start: 116.1, end: 120, text: "Song lyric line" }],
    },
  ],
  message: "Timing is unverified.",
};

function mountSignSync(
  options: { tracks?: unknown; clear?: boolean } = {},
) {
  const { tracks = ONE_TRACK, clear = true } = options;
  if (clear) localStorage.clear();
  jest.useFakeTimers();
  const before = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => tracks,
  });
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const transport = {
    seekBy: jest.fn(),
    seek: jest.fn(),
    togglePlay: jest.fn(),
    paused: () => false,
  };
  let time = 122.4;
  function Harness({ episode }: { episode: number }) {
    const host = useRef<HTMLDivElement>(null);
    return (
      <div ref={host} className="apex-native-player">
        <div className="native-player-header">
          <SignSync
            animeId={1}
            episode={episode}
            language="dub"
            root={host}
            position={() => time}
            transport={transport}
          />
        </div>
      </div>
    );
  }
  const render = (episode: number) =>
    act(() => root.render(<Harness episode={episode} />));
  render(2);
  return {
    node,
    transport,
    setTime(value: number) {
      time = value;
      act(() => jest.advanceTimersByTime(200));
    },
    rerender: render,
    cleanup() {
      act(() => root.unmount());
      node.remove();
      global.fetch = before;
      jest.useRealTimers();
      localStorage.clear();
    },
  };
}

async function openManual(node: HTMLElement) {
  act(() =>
    (node.querySelector(".signsync-trigger") as HTMLButtonElement).click(),
  );
  await act(async () =>
    (node.querySelector(".signsync-find") as HTMLButtonElement).click(),
  );
  act(() =>
    (node.querySelector(".signsync-manual-open") as HTMLButtonElement).click(),
  );
}

test("manual sync opens without touching playback and shows the real clock", async () => {
  const app = mountSignSync();
  try {
    await openManual(app.node);
    expect(app.node.querySelector("[data-testid=signsync-manual]")).not.toBeNull();
    expect(app.node.querySelector(".signsync-clock")?.textContent).toContain(
      "02:02.4",
    );
    expect(app.transport.seekBy).not.toHaveBeenCalled();
    expect(app.transport.togglePlay).not.toHaveBeenCalled();
  } finally {
    app.cleanup();
  }
});

test("transport buttons use the real player", async () => {
  const app = mountSignSync();
  try {
    await openManual(app.node);
    act(() =>
      (app.node.querySelector(".signsync-rewind") as HTMLButtonElement).click(),
    );
    act(() =>
      (app.node.querySelector(".signsync-forward") as HTMLButtonElement).click(),
    );
    act(() =>
      (app.node.querySelector(".signsync-play") as HTMLButtonElement).click(),
    );
    expect(app.transport.seekBy).toHaveBeenNthCalledWith(1, -5);
    expect(app.transport.seekBy).toHaveBeenNthCalledWith(2, 5);
    expect(app.transport.togglePlay).toHaveBeenCalledTimes(1);
  } finally {
    app.cleanup();
  }
});

test("fine tuning and reset update and persist the offset per track", async () => {
  const app = mountSignSync();
  const key = "apex_signsync_offset_v1_1_2_dub_1";
  try {
    await openManual(app.node);
    act(() =>
      (
        app.node.querySelector("[data-step='0.5']") as HTMLButtonElement
      ).click(),
    );
    act(() =>
      (
        app.node.querySelector("[data-step='0.1']") as HTMLButtonElement
      ).click(),
    );
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+0.6s",
    );
    expect(localStorage.getItem(key)).toBe("0.6");
    act(() =>
      (app.node.querySelector(".signsync-reset") as HTMLButtonElement).click(),
    );
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "0.0s",
    );
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    app.cleanup();
  }
});

test("the legacy per-anime delay migrates once to the first track", async () => {
  localStorage.setItem(
    "apex_signsync_v1_1_dub",
    JSON.stringify({ delay: 4.2, follow: false }),
  );
  const app = mountSignSync({ clear: false });
  try {
    await openManual(app.node);
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+4.2s",
    );
    expect(localStorage.getItem("apex_signsync_offset_v1_1_2_dub_1")).toBe(
      "4.2",
    );
    expect(
      JSON.parse(localStorage.getItem("apex_signsync_v1_1_dub")!).delayMigrated,
    ).toBe(true);
    app.rerender(3);
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "0.0s",
    );
  } finally {
    app.cleanup();
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:ci -- --testPathPattern=SignSync`
Expected: FAIL — no manual trigger/view.

- [ ] **Step 3: Implement the shell and offset state**

In `SignSync.tsx`:

- Add `transport` to props (optional).
- Add state: `mode` (`"settings" | "manual"`), `now`, `paused`, `autoScroll`.
- Poll `position()` and `transport?.paused()` every 150 ms only while `mode === "manual"`; clear on unmount/close.
- Add `applyOffset(next: number)` that clamps, sets `delay`, and persists to `offsetStorageKey(...)` only when a track is selected (`writeSavedOffset` for non-zero, `clearSavedOffset` for zero).
- On `selected`, `episode`, or `language` change: clear offset, then load
  `readSavedOffset`. If absent and the legacy
  `apex_signsync_v1_<animeId>_<lang>` has a finite non-zero `delay` and
  `delayMigrated` is not true, apply it, save it for this track, and set
  `delayMigrated: true` in the legacy object.
- Stop writing `delay` into the legacy object; keep `{ follow, autoScroll, delayMigrated }` there.
- Settings view: add `<button className="signsync-manual-open">Manual sync</button>` under "Find subtitles". Manual view: header with back (`‹`, returns to settings), title "Manual sync", and the existing X close. Transport row with `.signsync-rewind`, `.signsync-play` (label from `paused`), `.signsync-forward`, `.signsync-clock`. Offset block `.signsync-offset-value` using `formatOffset`. Fine-tune row with `data-step` buttons `-0.5,-0.1,0.1,0.5` that call `applyOffset(delay + step)`, plus `.signsync-reset` calling `applyOffset(0)`. A `.signsync-apply` footer button can render disabled until Task 3.
- In the fullscreen listener, close only when `mode === "settings"`.
- In `signSync.css`, add `.signsync-manual` as a right-side overlay:
  ```css
  .signsync-manual {
    top: 16px; right: 16px; bottom: 16px; left: auto;
    width: min(420px, calc(100vw - 32px));
    max-height: none; display: flex; flex-direction: column; overflow: hidden;
  }
  @media (max-width: 720px) {
    .signsync-manual { top: 8px; right: 8px; bottom: 8px; width: calc(100vw - 16px); }
  }
  ```
  Exclude manual mode from the fullscreen hide rule:
  `.apex-native-player:fullscreen .signsync-panel:not(.signsync-manual)`.
  Style the manual pieces with existing purple tokens; do not restyle shared panel parts.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:ci -- --testPathPattern=SignSync`
Expected: PASS (existing test + 4 new).

- [ ] **Step 5: Commit**

```bash
git add src/components/SignSync.tsx src/components/signSync.css src/components/SignSync.test.tsx
git commit -m "feat: add signsync manual mode with transport and saved offsets"
```

---

### Task 3: Cue list, search, follow and click-to-sync

**Files:**
- Modify: `src/components/SignSync.tsx`
- Modify: `src/components/signSync.css`
- Test: `src/components/SignSync.test.tsx`

**Interfaces:**
- Consumes: Task 1 utilities, Task 2 state/props.
- Produces: cue rows `.signsync-cue`, selected `.is-selected`, active `.is-active`,
  search `.signsync-cue-search`, follow `.signsync-follow-playback`,
  empty state `.signsync-cue-empty`.

- [ ] **Step 1: Write the failing tests**

Add this cue data and helpers, then the tests:

```tsx
const TWO_TRACKS = {
  tracks: [
    {
      id: "1",
      label: "Signs A",
      cues: [
        { start: 116.1, end: 120, text: "Song lyric line" },
        { start: 300, end: 305, text: "Later sign" },
        { start: 400, end: 405, text: "Door sign" },
      ],
    },
    {
      id: "2",
      label: "Signs B",
      cues: [{ start: 50, end: 55, text: "Other source" }],
    },
  ],
  message: "Timing is unverified.",
};

function cueRow(node: HTMLElement, text: string) {
  return [...node.querySelectorAll(".signsync-cue")].find((row) =>
    row.textContent?.includes(text),
  ) as HTMLElement | undefined;
}

function setSearch(node: HTMLElement, value: string) {
  const input = node.querySelector(".signsync-cue-search") as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
    input,
    value,
  );
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

function chooseTrack(node: HTMLElement, label: string) {
  act(() =>
    (node.querySelector(".styled-select-trigger") as HTMLButtonElement).click(),
  );
  const option = [...document.querySelectorAll(".styled-select-option")].find(
    (item) => item.textContent?.includes(label),
  ) as HTMLElement;
  act(() => option.click());
}

test("click to sync applies playback minus cue start, absolutely", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    const apply = app.node.querySelector(".signsync-apply") as HTMLButtonElement;
    expect(apply.textContent).toBe("Sync +6.3s");
    act(() => apply.click());
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+6.3s",
    );
    app.setTime(128.4);
    act(() => apply.click());
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+12.3s",
    );
  } finally {
    app.cleanup();
  }
});

test("click to sync supports negative offsets", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    app.setTime(100);
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    expect(app.node.querySelector(".signsync-apply")?.textContent).toBe(
      "Sync -16.1s",
    );
  } finally {
    app.cleanup();
  }
});

test("a cue beyond the 120s limit cannot be applied", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    act(() => cueRow(app.node, "Later sign")!.click());
    expect(
      (app.node.querySelector(".signsync-apply") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(app.node.textContent).toContain("120s");
  } finally {
    app.cleanup();
  }
});

test("sync stays disabled until playback time is known", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    app.setTime(0);
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    expect(
      (app.node.querySelector(".signsync-apply") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(app.node.textContent).toContain("Start playback");
  } finally {
    app.cleanup();
  }
});

test("search filters cue rows and reports no matches", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    setSearch(app.node, "door");
    expect(app.node.querySelectorAll(".signsync-cue")).toHaveLength(1);
    expect(cueRow(app.node, "Door sign")).toBeTruthy();
    setSearch(app.node, "zzz");
    expect(app.node.querySelectorAll(".signsync-cue")).toHaveLength(0);
    expect(app.node.querySelector(".signsync-cue-empty")).not.toBeNull();
  } finally {
    app.cleanup();
  }
});

test("follow highlights the active cue and never scrolls when filtered out", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    app.setTime(117);
    await openManual(app.node);
    expect(cueRow(app.node, "Song lyric line")!.className).toContain("is-active");
    setSearch(app.node, "door");
    const list = app.node.querySelector(".signsync-cues") as HTMLElement;
    list.scrollTop = 77;
    app.setTime(118);
    expect(list.scrollTop).toBe(77);
  } finally {
    app.cleanup();
  }
});

test("offsets are isolated by source and episode and restored", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    act(() =>
      (app.node.querySelector(".signsync-apply") as HTMLButtonElement).click(),
    );
    chooseTrack(app.node, "Signs B");
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "0.0s",
    );
    chooseTrack(app.node, "Signs A");
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+6.3s",
    );
    app.rerender(3);
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "0.0s",
    );
  } finally {
    app.cleanup();
  }
});

test("the manual overlay stays open in fullscreen", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: app.node.firstChild,
    });
    act(() => document.dispatchEvent(new Event("fullscreenchange")));
    expect(app.node.querySelector("[data-testid=signsync-manual]")).not.toBeNull();
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });
  } finally {
    app.cleanup();
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:ci -- --testPathPattern=SignSync`
Expected: FAIL — no cue rows/search/apply.

- [ ] **Step 3: Implement the cue list and sync action**

In `SignSync.tsx` manual view:

- `cues = selectedTrack?.cues ?? []` (filter out non-finite start/end).
- Search: case-insensitive substring on `text`; empty query shows all.
- Selection state `selectedCue: number | null` stores the original cue index; clicking a row selects it (click again keeps it selected). Reset selection when the track or query changes.
- Virtualize with `ROW_HEIGHT = 56`: track `scrollTop` and viewport height; render `filtered.slice(start, end)` inside a spacer of `filtered.length * ROW_HEIGHT`. Keep a `.signsync-cue-empty` row when nothing matches or no track is selected.
- Row shows `formatClock(cue.start)`, text (clamped 2 lines), and when `delay !== 0` the adjusted `formatClock(cue.start + delay)` as secondary text.
- Active cue: `at = now - delay`; the row where `start <= at < end` gets `.is-active`.
- Follow: `.signsync-follow-playback` checkbox (default true, persisted as `autoScroll`). When on and the active cue exists in `filtered`, set `list.scrollTop = max(0, index*ROW_HEIGHT - viewport/2)`. When off, never change scroll.
- Footer: compute `raw = calculateOffset(now, selectedCue.start)`. If `now <= 0`, disable with "Start playback to sync." If `Math.abs(raw) > OFFSET_LIMIT`, disable with "That line is more than 120s from playback." Otherwise the button reads `Sync ${formatOffset(clampOffset(raw))}`; clicking calls `applyOffset(clampOffset(raw))` and sets a `role="status"` note `Synced ${formatOffset(...)}`.
- Reset clears the selection note and calls `applyOffset(0)`.
- CSS: row grid (`time | text | state`), selected outline `#b58aff`, active left bar `#ffcc66`, sticky footer, scrollable list `flex: 1; min-height: 0`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:ci -- --testPathPattern=SignSync`
Expected: PASS (all SignSync tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/SignSync.tsx src/components/signSync.css src/components/SignSync.test.tsx
git commit -m "feat: add cues, search, follow and click-to-sync"
```

---

### Task 4: Wire both players

**Files:**
- Modify: `src/components/AniPmPlayer.tsx`
- Modify: `src/components/NativeVideoPlayer.tsx`
- Test: existing `AniPmPlayer.test.tsx` / `NativeVideoPlayer.test.tsx` must still pass.

**Interfaces:**
- Consumes: `transport` from Task 2.
- Produces: live transport in both players.

- [ ] **Step 1: Add Ani.pm transport**

In the `<SignSync ... />` at `AniPmPlayer.tsx` (around line 448), pass:

```tsx
transport={{
  seekBy: (seconds) => { void command((player) => player.seekBy(seconds)); },
  seek: (seconds) => { void command((player) => player.seek(seconds)); },
  togglePlay: () => { void command((player) => player.togglePlay()); },
  paused: () => instance.current?.state?.paused ?? false,
}}
```

`command` already queues SDK calls until the embed is ready, so no new state is needed.

- [ ] **Step 2: Add native transport**

In the `<SignSync ... />` at `NativeVideoPlayer.tsx` (around line 623), pass:

```tsx
transport={{
  seekBy: (seconds) => seek((video.current?.currentTime || 0) + seconds),
  seek,
  togglePlay: toggle,
  paused: () => video.current?.paused ?? true,
}}
```

- [ ] **Step 3: Run typecheck and player tests**

Run: `npm run typecheck`
Expected: PASS.

Run: `npm run test:ci -- --testPathPattern="(AniPmPlayer|NativeVideoPlayer)"`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/components/AniPmPlayer.tsx src/components/NativeVideoPlayer.tsx
git commit -m "feat: connect signsync transport to both players"
```

---

### Task 5: Full verification and deploy

**Files:**
- No source changes expected unless a gate fails.

- [ ] **Step 1: Run all gates**

```bash
npm run typecheck
npm run test:server
npm run test:ci
npm run build
```

Expected: all pass; build emits the new `main.<hash>.js`.

- [ ] **Step 2: Commit any gate fixes**

If a gate required a fix:

```bash
git add <fixed files>
git commit -m "fix: <what the gate caught>"
```

- [ ] **Step 3: Push**

```bash
git push origin anilist-browser-token
```

- [ ] **Step 4: Deploy Worker, then Pages**

```bash
npx wrangler deploy --config wrangler.jsonc
npx wrangler pages deploy ./build --project-name apexanime --branch=main --commit-dirty=true
```

Record both deployment URLs/versions.

- [ ] **Step 5: Verify live without streaming video**

```bash
curl.exe -s -o - -w "\n---HTTP:%{http_code}---\n" "https://apexanime.pages.dev/api/accounts"
curl.exe -s -I "https://apexanime.pages.dev/"
```

Expected: `/api/accounts` JSON with both providers `configured:true`; the HTML
references the new bundle hash. Confirm the new SignSync code is in that bundle.

- [ ] **Step 6: Report and hand live playback checks to the user**

Summarize files changed, the offset formula, persistence keys, gate results, and
both deploy targets. Ask the user to run their 8 playback scenarios on Wi‑Fi
(no streaming from here).

---

## Self-Review Notes

- Spec coverage: manual button, right-side overlay, transport, offset display,
  fine tuning, reset, search, follow, click-to-sync, per-episode/source
  persistence, isolation, seeking/pause resilience, fullscreen behavior, tests
  and deploy are all covered.
- Finder reliability is intentionally out of scope per the user's decision.
- No new dependency; no server or API changes.
