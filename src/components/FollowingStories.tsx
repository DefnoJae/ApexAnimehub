import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  Star,
  X,
} from "lucide-react";
import { readAniListToken } from "../utils/anilistAuth";
import {
  activityAge,
  activityLabel,
  fetchFollowingStories,
  readSeenStories,
  oldestUnseen,
  StoryActivity,
  StoryGroup,
} from "../utils/followingStories";
import type { DashboardAnime } from "./HomeDashboard";
import { getDisplayTitle } from "../utils/schedule";
import "./followingStories.css";
function Avatar({ user }: { user: StoryGroup["user"] }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="story-avatar">
      {user.avatar && !failed ? (
        <img src={user.avatar} alt="" onError={() => setFailed(true)} />
      ) : (
        user.name.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
export function FollowingStories({
  identity,
  connected,
  checking = false,
  onConnect,
  onSelect,
  triggerHost,
}: {
  triggerHost?: HTMLElement | null;
  identity?: string;
  connected: boolean;
  checking?: boolean;
  onConnect: () => void;
  onSelect?: (anime: DashboardAnime) => void;
}) {
  const tokenIdentity = readAniListToken()?.identity;
  const effectiveIdentity = tokenIdentity || identity || "";
  const initialSeen = effectiveIdentity ? readSeenStories(effectiveIdentity) : [];
  const [open, setOpen] = useState(false),
    [groups, setGroups] = useState<StoryGroup[]>([]),
    [scope, setScope] = useState("");
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [warning, setWarning] = useState(""),
    [retry, setRetry] = useState(0),
    [seen, setSeen] = useState<number[]>(initialSeen);
  const trigger = useRef<HTMLButtonElement>(null);
  const valid = connected && !!effectiveIdentity && scope === effectiveIdentity;
  useEffect(() => {
    setOpen(false);
    setGroups([]);
    setScope("");
    const nextSeen = effectiveIdentity ? readSeenStories(effectiveIdentity) : [];
    setSeen(nextSeen);
  }, [effectiveIdentity, connected]);
  useEffect(() => {
    if (!connected || !effectiveIdentity || checking) return;
    let active = true;
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 35000);
    setLoading(true);
    setError("");
    void fetchFollowingStories(effectiveIdentity, controller.signal, retry > 0)
      .then((result) => {
        if (active && !controller.signal.aborted) {
          setGroups(result.groups);
          setScope(effectiveIdentity);
          setWarning(result.warning || "");
        }
      })
      .catch((reason) => {
        if (active && !controller.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load following activity.",
          );
        else if (active && reason?.name === "AbortError")
          setError("Following activity took too long to load. Please retry.");
      })
      .finally(() => {
        clearTimeout(timeout);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [effectiveIdentity, connected, checking, retry]);
  useEffect(() => {
    if (open) return;
    const timer = setInterval(() => setRetry((value) => value + 1), 900000);
    return () => clearInterval(timer);
  }, [open]);
  const activeGroups = valid ? groups : [];
  const storedSeen = effectiveIdentity ? readSeenStories(effectiveIdentity) : [];
  const fresh = activeGroups.some((group) =>
    group.activities.some((activity) => !storedSeen.includes(activity.id)),
  );
  const markSeen = (id: number) =>
    setSeen((previous) => {
      if (!effectiveIdentity) return previous;
      const stored = readSeenStories(effectiveIdentity);
      const base =
        previous.length >= stored.length
          ? Array.from(new Set([...stored, ...previous]))
          : Array.from(new Set([...previous, ...stored]));
      if (base.includes(id)) return base;
      const next = [...base, id].slice(-500);
      const key = "apex_stories_seen_v1_" + effectiveIdentity;
      const payload = JSON.stringify(next);
      try {
        localStorage.setItem(key, payload);
      } catch {
        // Quota pressure: evict regenerable caches, then retry. Never drop seen IDs.
        try {
          const evict: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (
              k &&
              (k.startsWith("apex_episode_metadata_v") ||
                k.startsWith("apex_timetable_") ||
                k.startsWith("apex_calendar_"))
            )
              evict.push(k);
          }
          evict
            .sort((a, b) => a.localeCompare(b))
            .slice(0, Math.max(10, Math.floor(evict.length / 2)))
            .forEach((k) => {
              try {
                localStorage.removeItem(k);
              } catch {}
            });
          localStorage.setItem(key, payload);
        } catch {}
      }
      return next;
    });
  const storyButton = (
    <button
      ref={trigger}
      type="button"
      className={"following-stories-trigger" + (fresh ? " has-new" : "")}
      aria-label={
        fresh ? "Following activity, new stories" : "Following activity"
      }
      title="View recent activity from people you follow"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => setOpen(true)}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeDasharray="12 4"
        />
        <circle
          cx="24"
          cy="24"
          r="15"
          fill="none"
          stroke="currentColor"
          strokeOpacity=".3"
          strokeWidth="1"
        />
      </svg>
    </button>
  );
  return (
    <>
      {triggerHost === null
        ? null
        : triggerHost
          ? createPortal(storyButton, triggerHost)
          : storyButton}
      {open &&
        createPortal(
          <StoryViewer
            key={identity || "signed-out"}
            groups={activeGroups}
            seen={seen}
            onSeen={markSeen}
            onSelect={(anime) => {
              setOpen(false);
              onSelect?.(anime);
            }}
            loading={loading || checking || (connected && !identity)}
            error={error}
            warning={warning}
            connected={connected}
            reload={() => setRetry((value) => value + 1)}
            onConnect={() => {
              setOpen(false);
              onConnect();
            }}
            onClose={() => {
              setOpen(false);
              window.setTimeout(() => trigger.current?.focus(), 0);
            }}
          />,
          document.body,
        )}
    </>
  );
}
export function StoryViewer({
  groups,
  seen,
  onSeen,
  loading,
  error,
  warning,
  connected,
  reload,
  onConnect,
  onClose,
  onSelect,
}: {
  groups: StoryGroup[];
  seen: number[];
  onSeen: (id: number) => void;
  loading: boolean;
  error: string;
  warning: string;
  connected: boolean;
  reload: () => void;
  onConnect: () => void;
  onClose: () => void;
  onSelect?: (anime: DashboardAnime) => void;
}) {
  const initial = oldestUnseen(groups, seen);
  const [userIndex, setUserIndex] = useState(initial.userIndex),
    [index, setIndex] = useState(initial.index),
    [paused, setPaused] = useState(false),
    [hidden, setHidden] = useState(document.hidden),
    [elapsed, setElapsed] = useState(0),
    [ended, setEnded] = useState(false);
  const dialog = useRef<HTMLDivElement>(null),
    closeButton = useRef<HTMLButtonElement>(null);
  const [initialized, setInitialized] = useState(groups.length > 0);
  const replay = useRef(
    groups.length > 0 &&
      !groups.some((group) =>
        group.activities.some((activity) => !seen.includes(activity.id)),
      ),
  );
  const replayStart = useRef(initial.userIndex);
  const history = useRef<Array<{ userIndex: number; index: number }>>([]);
  const forward = useRef<Array<{ userIndex: number; index: number }>>([]);
  const group = groups[userIndex],
    activity = initialized ? group?.activities[index] : undefined;
  useEffect(() => {
    if (!initialized && groups.length) {
      const start = oldestUnseen(groups, seen);
      setUserIndex(start.userIndex);
      setIndex(start.index);
      replay.current = !groups.some((group) =>
        group.activities.some((activity) => !seen.includes(activity.id)),
      );
      replayStart.current = start.userIndex;
      setInitialized(true);
    }
  }, [groups, seen, initialized]);
  const activityCount = group?.activities.length ?? 0;
  useEffect(() => {
    if (!groups.length) return;
    setUserIndex((current) => Math.min(current, groups.length - 1));
  }, [groups.length]);
  useEffect(() => {
    if (!activityCount) return;
    setIndex((current) => Math.min(current, activityCount - 1));
  }, [activityCount]);
  const advance = (direction: number) => {
    if (!activity || !group) return;
    let next: { userIndex: number; index: number } | undefined;
    if (direction < 0) {
      next = history.current.pop();
      if (!next && index > 0) next = { userIndex, index: index - 1 };
    } else {
      next = forward.current.pop();
    }
    if (!next && direction > 0) {
      if (index + 1 < group.activities.length) {
        next = { userIndex, index: index + 1 };
      } else if (replay.current) {
        const following = (userIndex + 1) % groups.length;
        if (following !== replayStart.current)
          next = { userIndex: following, index: 0 };
      } else {
        const seenInGroup = [
          ...seen,
          ...group.activities.map((item) => item.id),
        ];
        const following = oldestUnseen(groups, seenInGroup);
        const candidate =
          groups[following.userIndex]?.activities[following.index];
        if (candidate && !seenInGroup.includes(candidate.id)) next = following;
      }
    }
    if (next) {
      if (direction > 0) history.current.push({ userIndex, index });
      else forward.current.push({ userIndex, index });
      setElapsed(0);
      setEnded(false);
      setUserIndex(next.userIndex);
      setIndex(next.index);
    } else if (direction > 0) {
      setEnded(true);
      setPaused(true);
    }
  };
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  const activityId = activity?.id;
  useEffect(() => {
    if (activityId && !hidden && connected) onSeenRef.current(activityId);
  }, [activityId, hidden, connected]);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    setElapsed(0);
    setEnded(false);
  }, [activity?.id]);
  useEffect(() => {
    if (!activity || paused || hidden || ended) return;
    let previous = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = Math.min(now - previous, 250);
      setElapsed((value) => Math.min(6000, value + delta));
      previous = now;
    }, 50);
    return () => clearInterval(timer);
  }, [activity?.id, paused, hidden, ended]);
  useEffect(() => {
    if (elapsed >= 6000 && !ended) advanceRef.current(1);
  }, [elapsed, ended]);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    const previous = document.body.style.overflow;
    const root = document.getElementById("root"),
      wasInert = root?.hasAttribute("inert");
    root?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      if (!wasInert) root?.removeAttribute("inert");
    };
  }, []);
  const keyboardRef = useRef({ onClose, paused });
  keyboardRef.current = { onClose, paused };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        keyboardRef.current.onClose();
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        advanceRef.current(event.key === "ArrowRight" ? 1 : -1);
      }
      if (
        event.key === " " &&
        !(event.target as HTMLElement)?.closest("button,a")
      ) {
        event.preventDefault();
        setPaused((value) => !value);
      }
      if (event.key === "Tab") {
        const nodes = Array.from(
          dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),a[href]",
          ) || [],
        );
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keyboard, true);
    return () => document.removeEventListener("keydown", keyboard, true);
  }, []);
  const choose = (next: number) => {
    if (activity) history.current.push({ userIndex, index });
    forward.current = [];
    replayStart.current = next;
    setUserIndex(next);
    setIndex(oldestUnseen(groups, seen, next).index);
    setElapsed(0);
    setEnded(false);
    setPaused(false);
  };
  return (
    <div
      ref={dialog}
      className="following-story-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Following Activity"
      tabIndex={-1}
    >
      <header className="following-story-heading">
        <div>
          <h2>Following Activity</h2>
          <p>
            {groups.length} {groups.length === 1 ? "person" : "people"} · Recent
            anime activity
          </p>
        </div>
        <div className="following-story-actions">
          {connected && (
            <button
              type="button"
              className="following-story-refresh"
              aria-label="Refresh following activity"
              title="Refresh activity"
              onClick={reload}
              disabled={loading}
              aria-busy={loading}
            >
              <RefreshCw
                size={20}
                className={loading ? "is-spinning" : undefined}
              />
            </button>
          )}
          <button
            type="button"
            className="following-story-close"
            ref={closeButton}
            aria-label="Close following activity"
            onClick={onClose}
          >
            <X size={25} />
          </button>
        </div>
      </header>
      {!connected ? (
        <div className="story-state">
          <h3>Connect AniList</h3>
          <p>See recent anime activity from people you follow.</p>
          <button onClick={onConnect}>Manage accounts</button>
        </div>
      ) : loading && !groups.length ? (
        <p className="story-state" role="status">
          Loading following activity…
        </p>
      ) : error && !groups.length ? (
        <div className="story-state" role="alert">
          <p>{error}</p>
          <button onClick={reload}>Retry</button>
        </div>
      ) : !activity ? (
        <div className="story-state">
          <h3>No recent anime activity</h3>
          <p>
            New list updates from people you follow will appear here. Showing
            the latest 50 updates from the past seven days.
          </p>
          <button onClick={reload}>Refresh activity</button>
        </div>
      ) : (
        <>
          <div className="story-people" aria-label="People you follow">
            {groups.map((item, i) => (
              <button
                key={item.user.id}
                className={i === userIndex ? "is-active" : ""}
                aria-label={"Show stories from " + item.user.name}
                aria-pressed={i === userIndex}
                onClick={() => choose(i)}
              >
                <span
                  className={
                    "story-person-ring" +
                    (item.activities.some((a) => !seen.includes(a.id))
                      ? " has-unseen"
                      : "")
                  }
                >
                  <Avatar user={item.user} />
                  <svg viewBox="0 0 60 60" aria-hidden="true">
                    {item.activities.map((a, j) => {
                      const length =
                        (2 * Math.PI * 27) / item.activities.length;
                      return (
                        <circle
                          key={a.id}
                          cx="30"
                          cy="30"
                          r="27"
                          fill="none"
                          stroke={seen.includes(a.id) ? "#ffffff45" : "#b98aff"}
                          strokeWidth="2.5"
                          strokeDasharray={`${Math.max(1, length - 3)} ${2 * Math.PI * 27 - Math.max(1, length - 3)}`}
                          strokeDashoffset={-j * length}
                          transform="rotate(-90 30 30)"
                        />
                      );
                    })}
                  </svg>
                </span>
                <strong>{item.user.name}</strong>
                <small>
                  {activityAge(
                    Math.max(
                      ...item.activities.map((activity) => activity.createdAt),
                    ),
                  )}
                </small>
              </button>
            ))}
          </div>
          <div className="story-stage">
            <button
              className="story-arrow story-previous"
              aria-label="Previous activity"
              disabled={index === 0 && history.current.length === 0}
              onClick={() => advance(-1)}
            >
              <ChevronLeft />
            </button>
            <article className="following-story-card" key={activity.id}>
              <div className="story-progress" aria-label="Activity progress">
                {group.activities.map((item, i) => (
                  <span key={item.id}>
                    <i
                      style={{
                        transform: `scaleX(${i < index ? 1 : i === index ? elapsed / 6000 : 0})`,
                      }}
                    />
                  </span>
                ))}
              </div>
              <header>
                <a
                  href={"https://anilist.co/user/" + group.user.id}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Avatar user={group.user} />
                  <span>
                    <strong>{group.user.name}</strong>
                    <time
                      dateTime={new Date(
                        activity.createdAt * 1000,
                      ).toISOString()}
                      title={new Date(
                        activity.createdAt * 1000,
                      ).toLocaleString()}
                    >
                      {activityAge(activity.createdAt)}
                    </time>
                  </span>
                </a>
                <button
                  aria-label={paused ? "Resume stories" : "Pause stories"}
                  onClick={() => {
                    if (ended) {
                      setElapsed(0);
                      setEnded(false);
                    }
                    setPaused((value) => !value);
                  }}
                >
                  {paused ? <Play size={18} /> : <Pause size={18} />}
                </button>
              </header>
              <StoryArtwork activity={activity} />
              <div className="story-anime-copy">
                <p>{activityLabel(activity)}</p>
                <h3>
                  <a
                    className="story-anime-title"
                    href={"/anime/" + activity.anime.id}
                    onClick={(event) => {
                      if (
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      )
                        return;
                      event.preventDefault();
                      onSelect?.(activity.anime);
                    }}
                  >
                    {getDisplayTitle(activity.anime)}
                  </a>
                </h3>
                {activity.score !== undefined && (
                  <span className="story-score">
                    <Star size={15} /> {activity.score}/10{" "}
                    <small>Current list rating</small>
                  </span>
                )}
                {ended && (
                  <small className="story-ended">You're all caught up</small>
                )}
              </div>
            </article>
            <button
              className="story-arrow story-next"
              aria-label="Next activity"
              disabled={ended}
              onClick={() => advance(1)}
            >
              <ChevronRight />
            </button>
            <aside className="story-previews" aria-label="More followed users">
              {groups.slice(userIndex + 1, userIndex + 3).map((item, i) => (
                <button
                  key={item.user.id}
                  aria-label={"Preview stories from " + item.user.name}
                  onClick={() => choose(userIndex + i + 1)}
                >
                  <StoryArtwork activity={item.activities[0]} />
                  <span>
                    <Avatar user={item.user} />
                    <strong>{item.user.name}</strong>
                    <small>{activityLabel(item.activities[0])}</small>
                  </span>
                </button>
              ))}
            </aside>
          </div>
          {(warning || error) && (
            <p className="story-warning" role="status">
              {warning || error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
function StoryArtwork({ activity }: { activity: StoryActivity }) {
  const [failed, setFailed] = useState(false),
    url = activity.anime.coverImage?.extraLarge || activity.anime.bannerImage;
  return url && !failed ? (
    <img
      className="story-artwork"
      src={url}
      alt={getDisplayTitle(activity.anime)}
      onError={() => setFailed(true)}
    />
  ) : (
    <div className="story-artwork story-artwork-fallback">
      {getDisplayTitle(activity.anime)}
    </div>
  );
}
