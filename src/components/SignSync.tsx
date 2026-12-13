import { StyledSelect } from "./StyledSelect";
import React, { RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Captions, Sparkles, X } from "lucide-react";
import "./signSync.css";
import { StyledSigns } from "./StyledSigns";
import {
  OFFSET_LIMIT,
  clampOffset,
  clearSavedOffset,
  formatClock,
  formatOffset,
  offsetStorageKey,
  readSavedOffset,
  writeSavedOffset,
} from "../utils/signSyncOffset";
interface Cue {
  start: number;
  end: number;
  text: string;
}
interface Track {
  id: string;
  label: string;
  cues: Cue[];
  ass?: string;
}
interface Transport {
  seekBy(seconds: number): void;
  seek(seconds: number): void;
  togglePlay(): void;
  paused(): boolean;
}
export function SignSync({
  animeId,
  episode,
  language,
  root,
  position,
  transport,
}: {
  animeId: number;
  episode: number;
  language: string;
  root: RefObject<HTMLDivElement>;
  position: () => number;
  transport?: Transport;
}) {
  const settingKey = `apex_signsync_v1_${animeId}_${language}`;
  const saved = () => {
    try {
      const value = JSON.parse(localStorage.getItem(settingKey) || "{}");
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  };
  const [fonts, setFonts] = useState<string[]>([]);
  const [styledFailed, setStyledFailed] = useState(false);
  const [open, setOpen] = useState(false),
    [tracks, setTracks] = useState<Track[]>([]),
    [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [delay, setDelay] = useState(0);
  const [follow, setFollow] = useState<boolean>(() => saved().follow === true);
  const [mode, setMode] = useState<"settings" | "manual">("settings");
  const [now, setNow] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState<string[]>([]);
  const button = useRef<HTMLButtonElement>(null),
    close = useRef<HTMLButtonElement>(null),
    request = useRef<AbortController>();
  const currentPosition = useRef(position);
  currentPosition.current = position;
  const clock = useRef({ position, transport });
  clock.current = { position, transport };
  const activeKey = selected
    ? offsetStorageKey(animeId, episode, language, selected)
    : "";
  const applyOffset = (value: number) => {
    const next = clampOffset(value);
    setDelay(next);
    if (!activeKey) return;
    if (next === 0) clearSavedOffset(activeKey);
    else writeSavedOffset(activeKey, next);
  };
  const search = async () => {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setMessage("Searching this episode’s English Signs & Songs…");
    try {
      const response = await fetch(
        `/api/signsync?id=${animeId}&episode=${episode}`,
        { signal: abort.signal },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Subtitle search failed.");
      if (abort.signal.aborted) return;
      const valid: Track[] = (
        Array.isArray(data.tracks) ? data.tracks : []
      ).filter(
        (track: Track) =>
          track &&
          typeof track.id === "string" &&
          typeof track.label === "string" &&
          Array.isArray(track.cues),
      );
      setFonts(
        Array.isArray(data.fonts)
          ? data.fonts
              .filter(
                (font: unknown) =>
                  typeof font === "string" &&
                  /^data:font\/ttf;base64,[A-Za-z0-9+/=]+$/.test(font),
              )
              .slice(0, 6)
          : [],
      );
      setStyledFailed(false);
      setTracks(valid);
      if (valid.length) setSelected(valid[0].id);
      setMessage(data.message || "No matching subtitles found.");
    } catch (error) {
      if (!abort.signal.aborted)
        setMessage(
          error instanceof Error ? error.message : "Subtitle search failed.",
        );
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  useEffect(() => {
    if (follow) void search();
    return () => request.current?.abort();
    // Each player mounts a new instance for the exact episode and audio language.
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(settingKey, JSON.stringify({ ...saved(), follow }));
    } catch {}
  }, [settingKey, follow]);
  useEffect(() => {
    if (!selected) {
      setDelay(0);
      return;
    }
    const key = offsetStorageKey(animeId, episode, language, selected);
    const stored = readSavedOffset(key);
    if (stored !== 0) {
      setDelay(stored);
      return;
    }
    const legacy = saved();
    const legacyDelay = Number(legacy.delay);
    if (
      legacy.delayMigrated !== true &&
      Number.isFinite(legacyDelay) &&
      legacyDelay !== 0
    ) {
      const migrated = clampOffset(legacyDelay);
      writeSavedOffset(key, migrated);
      try {
        localStorage.setItem(
          settingKey,
          JSON.stringify({ ...legacy, delayMigrated: true }),
        );
      } catch {}
      setDelay(migrated);
      return;
    }
    setDelay(0);
  }, [selected, episode, language, animeId, settingKey, tracks]);
  useEffect(() => {
    if (!open || mode !== "manual") return;
    const tick = () => {
      const time = clock.current.position();
      setNow(Number.isFinite(time) ? time : 0);
      setPaused(clock.current.transport?.paused() ?? false);
    };
    tick();
    const timer = window.setInterval(tick, 150);
    return () => clearInterval(timer);
  }, [open, mode]);
  const selectedTrack = tracks.find((track) => track.id === selected);
  const styled =
    typeof selectedTrack?.ass === "string" &&
    selectedTrack.ass.length > 0 &&
    !styledFailed;
  useEffect(() => {
    const cues = tracks.find((track) => track.id === selected)?.cues;
    if (!cues || styled) {
      setVisible([]);
      return;
    }
    const tick = () => {
      const time = currentPosition.current() - delay;
      const next = cues
        .filter(
          (c) =>
            Number.isFinite(c.start) &&
            Number.isFinite(c.end) &&
            time >= c.start &&
            time < c.end,
        )
        .slice(0, 4)
        .map((c) => String(c.text));
      setVisible((prev) => (prev.join("\n") === next.join("\n") ? prev : next));
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [selected, tracks, delay, styled]);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    const fullscreen = () => {
      if (document.fullscreenElement && mode === "settings") setOpen(false);
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("fullscreenchange", fullscreen);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, [open, mode]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="player-header-icon signsync-trigger"
        aria-label="SignSync subtitle tools"
        title="SignSync · Signs & Songs"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Captions size={19} aria-hidden="true" />
        <Sparkles className="signsync-sparkle" size={9} aria-hidden="true" />
      </button>
      {root.current &&
        createPortal(
          <>
            {styled && selectedTrack?.ass && (
              <StyledSigns
                ass={selectedTrack.ass}
                fonts={fonts}
                root={root}
                position={position}
                delay={delay}
                onFailure={() => {
                  setStyledFailed(true);
                  setMessage(
                    "Styled rendering is unavailable. Showing plain text for this track.",
                  );
                }}
              />
            )}
            {visible.length > 0 && (
              <div
                className="signsync-captions"
                aria-label="SignSync subtitles"
              >
                {visible.map((text, i) => (
                  <div key={i}>{text}</div>
                ))}
              </div>
            )}
            {open && (
              <section
                className={`signsync-panel${
                  mode === "manual" ? " signsync-manual" : ""
                }`}
                role="dialog"
                aria-label={
                  mode === "manual"
                    ? "SignSync manual sync"
                    : "SignSync subtitle tools"
                }
                data-testid={mode === "manual" ? "signsync-manual" : undefined}
              >
                {mode === "manual" ? (
                  <>
                    <header>
                      <button
                        type="button"
                        aria-label="Back to SignSync settings"
                        onClick={() => setMode("settings")}
                      >
                        ‹
                      </button>
                      <h2>Manual sync</h2>
                      <button
                        ref={close}
                        type="button"
                        aria-label="Close SignSync"
                        onClick={() => {
                          setOpen(false);
                          button.current?.focus();
                        }}
                      >
                        <X size={18} />
                      </button>
                    </header>
                    <div className="signsync-manual-body">
                      <div className="signsync-transport">
                        <button
                          type="button"
                          className="signsync-rewind"
                          aria-label="Rewind 5 seconds"
                          onClick={() => clock.current.transport?.seekBy(-5)}
                        >
                          −5s
                        </button>
                        <button
                          type="button"
                          className="signsync-play"
                          aria-label={
                            paused ? "Resume playback" : "Pause playback"
                          }
                          onClick={() => clock.current.transport?.togglePlay()}
                        >
                          {paused ? "Play" : "Pause"}
                        </button>
                        <button
                          type="button"
                          className="signsync-forward"
                          aria-label="Forward 5 seconds"
                          onClick={() => clock.current.transport?.seekBy(5)}
                        >
                          +5s
                        </button>
                        <span className="signsync-clock" aria-live="off">
                          {formatClock(now)}
                        </span>
                      </div>
                      <div className="signsync-offset-block">
                        <small>Offset</small>
                        <div className="signsync-offset-value">
                          {formatOffset(delay)}
                        </div>
                      </div>
                      <div className="signsync-fine">
                        {[-0.5, -0.1, 0.1, 0.5].map((step) => (
                          <button
                            key={step}
                            type="button"
                            data-step={String(step)}
                            onClick={() => applyOffset(delay + step)}
                          >
                            {step > 0 ? "+" : ""}
                            {step.toFixed(1)}s
                          </button>
                        ))}
                        <button
                          type="button"
                          className="signsync-reset"
                          onClick={() => applyOffset(0)}
                        >
                          Reset
                        </button>
                      </div>
                      <button
                        type="button"
                        className="signsync-apply"
                        disabled
                      >
                        Select a line to sync
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <header>
                      <h2>SignSync</h2>
                      <button
                        ref={close}
                        type="button"
                        aria-label="Close SignSync"
                        onClick={() => {
                          setOpen(false);
                          button.current?.focus();
                        }}
                      >
                        <X size={18} />
                      </button>
                    </header>
                    <p>English · Signs &amp; Songs</p>
                    <button
                      className="signsync-find"
                      disabled={busy}
                      onClick={() => void search()}
                    >
                      {busy ? "Searching…" : "Find subtitles"}
                    </button>
                    <button
                      className="signsync-manual-open"
                      onClick={() => setMode("manual")}
                    >
                      Manual sync
                    </button>
                    {message && <p role="status">{message}</p>}
                    {tracks.length > 0 && (
                      <label>
                        Subtitle source
                        <StyledSelect
                          value={selected}
                          onChange={(e) => {
                            setSelected(e.target.value);
                            setStyledFailed(false);
                          }}
                        >
                          <option value="">Off</option>
                          {tracks.map((track) => (
                            <option key={track.id} value={track.id}>
                              {track.label}
                            </option>
                          ))}
                        </StyledSelect>
                      </label>
                    )}
                    <label>
                      Timing{" "}
                      <input
                        aria-label="SignSync timing in seconds"
                        type="number"
                        min={-120}
                        max={120}
                        step={0.1}
                        value={delay}
                        onChange={(e) =>
                          applyOffset(Number(e.target.value) || 0)
                        }
                      />
                    </label>
                    <input
                      aria-label="Adjust SignSync timing"
                      type="range"
                      min={-10}
                      max={10}
                      step={0.1}
                      value={Math.max(-10, Math.min(10, delay))}
                      onChange={(e) => applyOffset(Number(e.target.value))}
                    />
                    <small>
                      Positive seconds show text later.{" "}
                      <button type="button" onClick={() => applyOffset(0)}>
                        Reset
                      </button>
                    </small>
                    <label className="signsync-follow">
                      Follow next episode
                      <input
                        type="checkbox"
                        checked={follow}
                        onChange={(e) => setFollow(e.target.checked)}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        request.current?.abort();
                        setSelected("");
                        setFollow(false);
                        setBusy(false);
                        setMessage(
                          "SignSync is off. Original player subtitles are unchanged.",
                        );
                      }}
                    >
                      Turn SignSync off
                    </button>
                    <small>
                      Use the player’s CC menu for dialogue. SignSync displays
                      additional text with the source’s ASS styling when
                      available. Missing fonts use a fallback typeface.
                    </small>
                  </>
                )}
              </section>
            )}
          </>,
          root.current,
        )}
    </>
  );
}
