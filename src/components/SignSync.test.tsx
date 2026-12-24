import React, { useRef } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { SignSync } from "./SignSync";
test("SignSync loads timed text, keeps source captions untouched, and closes its panel for fullscreen", async () => {
  localStorage.clear();
  jest.useFakeTimers();
  const before = global.fetch;
  global.fetch = jest
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        tracks: [
          {
            id: "1",
            label: "English Signs",
            cues: [{ start: 10, end: 15, text: "Street sign" }],
          },
        ],
        message: "Timing is unverified.",
      }),
    });
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  let time = 11;
  function Player() {
    const host = useRef<HTMLDivElement>(null);
    return (
      <div ref={host} className="apex-native-player">
        <div className="native-player-header">
          <SignSync
            animeId={1}
            episode={2}
            language="dub"
            root={host}
            position={() => time}
          />
          <button>Fullscreen</button>
          <button>Close</button>
        </div>
      </div>
    );
  }
  try {
    await act(async () => root.render(<Player />));
    act(() =>
      (node.querySelector(".signsync-trigger") as HTMLButtonElement).click(),
    );
    expect(node.querySelector(".signsync-panel")).not.toBeNull();
    await act(async () =>
      (node.querySelector(".signsync-find") as HTMLButtonElement).click(),
    );
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/signsync?id=1&episode=2",
      expect.anything(),
    );
    expect(node.querySelector(".signsync-captions")?.textContent).toBe(
      "Street sign",
    );
    time = 16;
    act(() => jest.advanceTimersByTime(100));
    expect(node.querySelector(".signsync-captions")).toBeNull();
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: node.firstChild,
    });
    act(() => document.dispatchEvent(new Event("fullscreenchange")));
    expect(node.querySelector(".signsync-panel")).toBeNull();
    expect(
      node.querySelector(".native-player-header .signsync-trigger")
        ?.nextElementSibling?.textContent,
    ).toBe("Fullscreen");
  } finally {
    act(() => root.unmount());
    node.remove();
    global.fetch = before;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });
    jest.useRealTimers();
    localStorage.clear();
  }
});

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

function mountSignSync(options: { tracks?: unknown; clear?: boolean } = {}) {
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
    setTimeSilently(value: number) {
      time = value;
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
    expect(localStorage.getItem("apex_signsync_offset_v1_1_2_dub_1")).toBe("4.2");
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
  return Array.from(node.querySelectorAll(".signsync-cue")).find((row) =>
    row.textContent?.includes(text),
  ) as HTMLElement | undefined;
}

function setSearch(node: HTMLElement, value: string) {
  const input = node.querySelector(".signsync-cue-search") as HTMLInputElement;
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

function goToSettings(node: HTMLElement) {
  act(() =>
    (
      node.querySelector(
        "[aria-label='Back to SignSync settings']",
      ) as HTMLButtonElement
    ).click(),
  );
}

function chooseTrack(node: HTMLElement, label: string) {
  act(() =>
    (node.querySelector(".styled-select-trigger") as HTMLButtonElement).click(),
  );
  const option = Array.from(
    document.querySelectorAll(".styled-select-option"),
  ).find((item) => item.textContent?.includes(label)) as HTMLElement;
  act(() => option.click());
}

test("click to sync applies playback minus cue start, absolutely", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    const apply = app.node.querySelector(
      ".signsync-apply",
    ) as HTMLButtonElement;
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

test("sync reads the live player clock at click time", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    await openManual(app.node);
    act(() => cueRow(app.node, "Song lyric line")!.click());
    app.setTimeSilently(122.9);
    act(() =>
      (
        app.node.querySelector(".signsync-apply") as HTMLButtonElement
      ).click(),
    );
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+6.8s",
    );
  } finally {
    app.cleanup();
  }
});

test("a filtered row syncs its own cue, not its filtered position", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    app.setTime(402);
    await openManual(app.node);
    setSearch(app.node, "door");
    act(() => cueRow(app.node, "Door sign")!.click());
    expect(app.node.querySelector(".signsync-apply")?.textContent).toBe(
      "Sync +2.0s",
    );
    act(() =>
      (
        app.node.querySelector(".signsync-apply") as HTMLButtonElement
      ).click(),
    );
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "+2.0s",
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
    expect(cueRow(app.node, "Song lyric line")!.className).toContain(
      "is-active",
    );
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
      (
        app.node.querySelector(".signsync-apply") as HTMLButtonElement
      ).click(),
    );
    goToSettings(app.node);
    chooseTrack(app.node, "Signs B");
    act(() =>
      (
        app.node.querySelector(".signsync-manual-open") as HTMLButtonElement
      ).click(),
    );
    expect(app.node.querySelector(".signsync-offset-value")?.textContent).toBe(
      "0.0s",
    );
    goToSettings(app.node);
    chooseTrack(app.node, "Signs A");
    act(() =>
      (
        app.node.querySelector(".signsync-manual-open") as HTMLButtonElement
      ).click(),
    );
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
    expect(
      app.node.querySelector("[data-testid=signsync-manual]"),
    ).not.toBeNull();
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });
  } finally {
    app.cleanup();
  }
});

test("SignSync forwards the anime title and retries a transient search failure once", async () => {
  localStorage.clear();
  jest.useFakeTimers();
  const before = global.fetch;
  const title = "The Laid-Off Cheat-Granting Mage Enjoys a Second Lease on Life";
  const responses = [
    { ok: false, status: 502, json: async () => ({ error: "Subtitle search is unavailable. Please try again later." }) },
    {
      ok: true,
      status: 200,
      json: async () => ({
        tracks: [
          {
            id: "3818183",
            label: "English Signs",
            cues: [{ start: 10, end: 15, text: "Street sign" }],
          },
        ],
        message: "Timing is unverified.",
      }),
    },
  ];
  global.fetch = jest.fn(async () =>
    responses.shift() || responses[responses.length - 1],
  ) as unknown as typeof fetch;
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  function Player() {
    const host = useRef<HTMLDivElement>(null);
    return (
      <div ref={host} className="apex-native-player">
        <SignSync
          animeId={207329}
          episode={5}
          language="sub"
          title={title}
          root={host}
          position={() => 11}
        />
      </div>
    );
  }
  try {
    await act(async () => root.render(<Player />));
    await act(async () =>
      (node.querySelector(".signsync-trigger") as HTMLButtonElement).click(),
    );
    await act(async () =>
      (node.querySelector(".signsync-find") as HTMLButtonElement).click(),
    );
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      "/api/signsync?id=207329&episode=5&title=" + encodeURIComponent(title),
    );
    expect(node.querySelector(".signsync-captions")?.textContent).toBe(
      "Street sign",
    );
  } finally {
    act(() => root.unmount());
    node.remove();
    global.fetch = before;
    jest.useRealTimers();
    localStorage.clear();
  }
});

test("with follow on, SignSync waits for the title, re-searches on every episode change, and clears old subtitles", async () => {
  localStorage.clear();
  localStorage.setItem(
    "apex_signsync_v1_207329_sub",
    JSON.stringify({ follow: true }),
  );
  const before = global.fetch;
  const title = "The Laid-Off Cheat-Granting Mage Enjoys a Second Lease on Life";
  const calls: string[] = [];
  const pending = new Map<number, (value: Response) => void>();
  global.fetch = jest.fn(async (url: string) => {
    calls.push(url);
    const episode = Number(new URL(url, "http://localhost").searchParams.get("episode"));
    return new Promise<Response>((resolve) => pending.set(episode, resolve));
  }) as unknown as typeof fetch;
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  function Harness({ episode, animeTitle }: { episode: number; animeTitle: string }) {
    const host = useRef<HTMLDivElement>(null);
    return (
      <div ref={host} className="apex-native-player">
        <SignSync
          animeId={207329}
          episode={episode}
          language="sub"
          title={animeTitle}
          root={host}
          position={() => 11}
        />
      </div>
    );
  }
  const respond = (episode: number, text: string) =>
    pending.get(episode)!({
      ok: true,
      status: 200,
      json: async () => ({
        tracks: [
          {
            id: String(episode),
            label: "English Signs",
            cues: [{ start: 10, end: 15, text }],
          },
        ],
        message: "Timing is unverified.",
      }),
    } as unknown as Response);
  try {
    await act(async () => root.render(<Harness episode={5} animeTitle="" />));
    expect(calls).toHaveLength(0);
    await act(async () => root.render(<Harness episode={5} animeTitle={title} />));
    expect(calls).toEqual([
      "/api/signsync?id=207329&episode=5&title=" + encodeURIComponent(title),
    ]);
    await act(async () => {
      respond(5, "Episode 5 sign");
      await Promise.resolve();
    });
    expect(node.querySelector(".signsync-captions")?.textContent).toBe(
      "Episode 5 sign",
    );
    await act(async () => root.render(<Harness episode={6} animeTitle={title} />));
    expect(node.querySelector(".signsync-captions")).toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("episode=6");
    await act(async () => {
      respond(6, "Episode 6 sign");
      await Promise.resolve();
    });
    expect(node.querySelector(".signsync-captions")?.textContent).toBe(
      "Episode 6 sign",
    );
  } finally {
    act(() => root.unmount());
    node.remove();
    global.fetch = before;
    localStorage.clear();
  }
});

test("Try other subtitles lists every source, cycles, and saves the choice for the anime", async () => {
  const app = mountSignSync({ tracks: TWO_TRACKS });
  try {
    act(() =>
      (app.node.querySelector(".signsync-trigger") as HTMLButtonElement).click(),
    );
    await act(async () =>
      (app.node.querySelector(".signsync-find") as HTMLButtonElement).click(),
    );
    const panel = app.node.querySelector(".signsync-panel")!;
    expect(panel.textContent).toContain("Try other subtitles");
    expect(panel.querySelector(".signsync-sources-count")?.textContent).toContain(
      "1 / 2",
    );
    act(() =>
      (
        panel.querySelector(".styled-select-trigger") as HTMLButtonElement
      ).click(),
    );
    const options = Array.from(
      document.querySelectorAll(".styled-select-option"),
    ).map((item) => item.textContent);
    expect(options).toHaveLength(3);
    expect(options[1]).toContain("Signs A");
    expect(options[2]).toContain("Signs B");
    const menu = document.querySelector('[role="listbox"]');
    expect(panel.contains(menu)).toBe(false);
    act(() =>
      (
        panel.querySelector(
          "[aria-label='Next subtitle source']",
        ) as HTMLButtonElement
      ).click(),
    );
    expect(panel.querySelector(".signsync-sources-count")?.textContent).toContain(
      "2 / 2",
    );
    expect(panel.textContent).toContain("Saved for this anime");
    expect(
      JSON.parse(localStorage.getItem("apex_signsync_v1_1_dub")!).preferredSource,
    ).toBe("|signs b");
    app.setTime(52);
    expect(app.node.querySelector(".signsync-captions")?.textContent).toBe(
      "Other source",
    );
    app.rerender(3);
    expect(
      app.node.querySelector(".signsync-sources-count")?.textContent,
    ).toContain("2 / 2");
    app.setTime(52);
    expect(app.node.querySelector(".signsync-captions")?.textContent).toBe(
      "Other source",
    );
  } finally {
    app.cleanup();
  }
});

