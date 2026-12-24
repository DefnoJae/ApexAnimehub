import { StyledSelect } from "./StyledSelect";
import React, { RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Captions, Sparkles, X } from "lucide-react";
import "./signSync.css";
import { StyledSigns } from "./StyledSigns";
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
} from "../utils/signSyncOffset";
interface Cue {
  start: number;
  end: number;
  text: string;
}
const ROW_HEIGHT = 56;
const OVERSCAN = 4;
interface Track {
  id: string;
  label: string;
  kind?: "signs" | "unverified";
  cues: Cue[];
  ass?: string;
}
interface Transport {
  seekBy(seconds: number): void;
  seek(seconds: number): void;
  togglePlay(): void;
  paused(): boolean;
}
function sourceParts(label: string) {
  const [name = "", release = ""] = label.split(" · ");
  return {
    name,
    group: (release.match(/\[([^\]]+)\]/) || [])[1] || "",
  };
}
function sourceKey(track: Track | undefined) {
  if (!track) return "";
  const { name, group } = sourceParts(track.label);
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/\bs?\d{1,2}e\d{1,2}\b|\bep(?:isode)?\.?\s*\d+\b|\b\d{2,3}p\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${normalize(group)}|${normalize(name)}`;
}
export function SignSync({
  animeId,
  episode,
  language,
  title = "",
  root,
  position,
  transport,
}: {
  animeId: number;
  episode: number;
  language: string;
  title?: string;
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
  const [query, setQuery] = useState("");
  const [selectedCue, setSelectedCue] = useState<Cue | null>(null);
  const [autoScroll, setAutoScroll] = useState<boolean>(
    () => saved().autoScroll !== false,
  );
  const [syncNote, setSyncNote] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const [visible, setVisible] = useState<string[]>([]);
  const button = useRef<HTMLButtonElement>(null),
    close = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLDivElement>(null),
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
  const selectTrack = (id: string) => {
    setSelected(id);
    setStyledFailed(false);
    const key = sourceKey(tracks.find((track) => track.id === id));
    if (!key) return;
    try {
      localStorage.setItem(
        settingKey,
        JSON.stringify({ ...saved(), preferredSource: key }),
      );
    } catch {}
  };
  const cycleTrack = (step: number) => {
    if (!tracks.length) return;
    const ids = ["", ...tracks.map((track) => track.id)];
    const at = ids.indexOf(selected);
    selectTrack(ids[(at + step + ids.length) % ids.length]);
  };
  const search = async () => {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setMessage("Searching this episode’s English Signs & Songs…");
    const url =
      `/api/signsync?id=${animeId}&episode=${episode}` +
      (title ? `&title=${encodeURIComponent(title)}` : "");
    // A single transient upstream failure used to leave the panel with an
    // error until the user clicked "Find subtitles" a second time.
    const fetchWithRetry = async (attempt = 0): Promise<Response> => {
      try {
        const response = await fetch(url, { signal: abort.signal });
        if (
          !response.ok &&
          (response.status === 502 ||
            response.status === 503 ||
            response.status === 504) &&
          attempt === 0 &&
          !abort.signal.aborted
        )
          return fetchWithRetry(1);
        return response;
      } catch (error) {
        if (attempt === 0 && !abort.signal.aborted)
          return fetchWithRetry(1);
        throw error;
      }
    };
    try {
      const response = await fetchWithRetry();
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
      if (valid.length) {
        const preferred = String(saved().preferredSource || "");
        const [preferredGroup] = preferred.split("|");
        const restored =
          valid.find((track) => sourceKey(track) === preferred) ||
          (preferredGroup
            ? valid.find(
                (track) =>
                  sourceParts(track.label).group.toLowerCase() ===
                  preferredGroup,
              )
            : undefined);
        setSelected((restored || valid[0]).id);
      }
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
  const searchRef = useRef(search);
  searchRef.current = search;
  const playbackKey = `${animeId}:${episode}:${language}:${title}`;
  const searchedKey = useRef("");
  useEffect(() => {
    if (!follow) return;
    // Never display the previous episode's signs while the next one loads,
    // and wait until the player has resolved the anime's title before searching.
    if (searchedKey.current !== playbackKey) {
      searchedKey.current = playbackKey;
      request.current?.abort();
      setTracks([]);
      setSelected("");
      setFonts([]);
      setStyledFailed(false);
      setMessage("");
    }
    if (title) void searchRef.current();
    return () => request.current?.abort();
  }, [follow, title, playbackKey]);
  useEffect(() => {
    try {
      localStorage.setItem(
        settingKey,
        JSON.stringify({ ...saved(), follow, autoScroll }),
      );
    } catch {}
  }, [settingKey, follow, autoScroll]);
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
  const manualCues = (selectedTrack?.cues ?? []).filter(
    (cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end),
  );
  const needle = query.trim().toLowerCase();
  const filteredCues = needle
    ? manualCues.filter((cue) =>
        String(cue.text).toLowerCase().includes(needle),
      )
    : manualCues;
  const activeCueIndex = filteredCues.findIndex(
    (cue) => now - delay >= cue.start && now - delay < cue.end,
  );
  const pickedCue = selectedCue ?? undefined;
  const rawOffset = pickedCue
    ? calculateOffset(now, pickedCue.start)
    : null;
  const syncStatus = !pickedCue
    ? ""
    : now <= 0
      ? "Start playback to sync."
      : rawOffset !== null && Math.abs(rawOffset) > OFFSET_LIMIT
        ? "That line is more than 120s from playback."
        : "";
  const canSync =
    !!pickedCue &&
    now > 0 &&
    rawOffset !== null &&
    Math.abs(rawOffset) <= OFFSET_LIMIT;
  const applyLabel =
    canSync && rawOffset !== null
      ? `Sync ${formatOffset(clampOffset(rawOffset))}`
      : "Select a line to sync";
  const windowStart = Math.min(
    Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN),
    Math.max(0, filteredCues.length - 1),
  );
  const windowCount = Math.max(
    8,
    Math.ceil(viewport / ROW_HEIGHT) + OVERSCAN * 2,
  );
  const windowCues = filteredCues.slice(
    windowStart,
    windowStart + windowCount,
  );
  useEffect(() => {
    setSelectedCue(null);
    setSyncNote("");
    setScrollTop(0);
    if (list.current) list.current.scrollTop = 0;
  }, [selected, query, tracks]);
  useEffect(() => {
    if (!open || mode !== "manual") return;
    setScrollTop(0);
    if (list.current) list.current.scrollTop = 0;
  }, [open, mode]);
  useEffect(() => {
    if (!open || mode !== "manual") return;
    const element = list.current;
    if (!element) return;
    const measure = () => setViewport(element.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, mode, filteredCues.length]);
  useEffect(() => {
    if (!autoScroll || activeCueIndex < 0 || mode !== "manual") return;
    const element = list.current;
    if (!element) return;
    const target = Math.max(
      0,
      activeCueIndex * ROW_HEIGHT - element.clientHeight / 2 + ROW_HEIGHT / 2,
    );
    element.scrollTop = target;
    setScrollTop(target);
  }, [autoScroll, activeCueIndex, mode]);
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
        setMode("settings");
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
                          setMode("settings");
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
                          disabled={!transport}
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
                          disabled={!transport}
                          onClick={() => clock.current.transport?.togglePlay()}
                        >
                          {paused ? "Play" : "Pause"}
                        </button>
                        <button
                          type="button"
                          className="signsync-forward"
                          aria-label="Forward 5 seconds"
                          disabled={!transport}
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
                          onClick={() => {
                            setSyncNote("");
                            applyOffset(0);
                          }}
                        >
                          Reset
                        </button>
                      </div>
                      <div className="signsync-cue-tools">
                        <input
                          className="signsync-cue-search"
                          aria-label="Search subtitle lines"
                          placeholder="Search lines"
                          value={query}
                          disabled={!selectedTrack}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                        <label className="signsync-follow-playback">
                          Follow playback
                          <input
                            type="checkbox"
                            checked={autoScroll}
                            onChange={(e) => setAutoScroll(e.target.checked)}
                          />
                        </label>
                      </div>
                      <div
                        className="signsync-cues"
                        ref={list}
                        onScroll={(e) =>
                          setScrollTop(e.currentTarget.scrollTop)
                        }
                      >
                        {filteredCues.length === 0 ? (
                          <div className="signsync-cue-empty">
                            {!selectedTrack
                              ? "Find subtitles first."
                              : manualCues.length === 0
                                ? "This source has no readable lines."
                                : "No lines match your search."}
                          </div>
                        ) : (
                          <div
                            className="signsync-cue-spacer"
                            style={{ height: filteredCues.length * ROW_HEIGHT }}
                          >
                            {windowCues.map((cue, offset) => {
                              const index = windowStart + offset;
                              const isSelected = selectedCue === cue;
                              const isActive = index === activeCueIndex;
                              return (
                                <button
                                  key={`${index}-${cue.start}`}
                                  type="button"
                                  className={`signsync-cue${
                                    isSelected ? " is-selected" : ""
                                  }${isActive ? " is-active" : ""}`}
                                  style={{ top: index * ROW_HEIGHT }}
                                  aria-pressed={isSelected}
                                  onClick={() => {
                                    setSelectedCue(cue);
                                    setSyncNote("");
                                  }}
                                >
                                  <span className="signsync-cue-time">
                                    {formatClock(cue.start)}
                                  </span>
                                  <span className="signsync-cue-text">
                                    {String(cue.text)}
                                  </span>
                                  {delay !== 0 && (
                                    <span className="signsync-cue-adjusted">
                                      {formatClock(cue.start + delay)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="signsync-apply"
                        disabled={!canSync}
                        onClick={() => {
                          const live = clock.current.position();
                          if (
                            !pickedCue ||
                            !Number.isFinite(live) ||
                            live <= 0
                          )
                            return;
                          const raw = calculateOffset(live, pickedCue.start);
                          if (Math.abs(raw) > OFFSET_LIMIT) return;
                          const value = clampOffset(raw);
                          setNow(live);
                          applyOffset(value);
                          setSyncNote(`Synced ${formatOffset(value)}`);
                        }}
                      >
                        {applyLabel}
                      </button>
                      {syncStatus && (
                        <p className="signsync-sync-hint" role="status">
                          {syncStatus}
                        </p>
                      )}
                      {syncNote && (
                        <p className="signsync-sync-note" role="status">
                          {syncNote}
                        </p>
                      )}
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
                      <div className="signsync-sources">
                        <div className="signsync-sources-head">
                          <label htmlFor="signsync-source-select">
                            Try other subtitles
                            <span className="signsync-sources-count">
                              {Math.max(
                                0,
                                tracks.findIndex((track) => track.id === selected) +
                                  1,
                              )}{" "}
                              / {tracks.length}
                            </span>
                          </label>
                          <div className="signsync-cycle">
                            <button
                              type="button"
                              aria-label="Previous subtitle source"
                              disabled={tracks.length < 2}
                              onClick={() => cycleTrack(-1)}
                            >
                              ‹
                            </button>
                            <button
                              type="button"
                              aria-label="Next subtitle source"
                              disabled={tracks.length < 2}
                              onClick={() => cycleTrack(1)}
                            >
                              ›
                            </button>
                          </div>
                        </div>
                        <StyledSelect
                          id="signsync-source-select"
                          aria-label="Try other subtitles"
                          value={selected}
                          onChange={(e) => selectTrack(e.target.value)}
                        >
                          <option value="">Off</option>
                          {tracks.map((track, index) => (
                            <option key={track.id} value={track.id}>
                              {index + 1}. {track.label}
                            </option>
                          ))}
                        </StyledSelect>
                        {selected &&
                          sourceKey(selectedTrack) ===
                            String(saved().preferredSource || "") && (
                            <small className="signsync-saved-source">
                              Saved for this anime
                            </small>
                          )}
                      </div>
                    )}
                    {selectedTrack?.kind === "unverified" && (
                      <small className="signsync-hint">
                        Unverified captions may contain dialogue. Choose
                        another source above for signs and songs only.
                      </small>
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
