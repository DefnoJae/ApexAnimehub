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
