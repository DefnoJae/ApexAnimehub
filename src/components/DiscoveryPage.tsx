import { StyledSelect } from "./StyledSelect";
import { fetchAnilist } from "../utils/anilist";
import React, { useEffect, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  Landmark,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  defaultFilters,
  DiscoveryFilters,
  DiscoveryAnime,
  fetchDiscovery,
  fetchDiscoveryOptions,
  matchesListStatus,
} from "../utils/discovery";
import type { useAccounts } from "../hooks/useAccounts";
import { QuickList } from "./HomeDashboard";
import { PosterPersonalRating } from "./PosterPersonalRating";
import { AnimeBadges } from "./AnimeBadges";
import { PosterCaption } from "./PosterCaption";
import "./discovery.css";
const currentYear = new Date().getFullYear();
const discoveryYears = Array.from(
  { length: currentYear - 1900 + 1 },
  (_, index) => currentYear - index,
);
const statuses = [
  ["", "Any list status"],
  ["planning", "Planning"],
  ["watching", "Watching"],
  ["completed", "Completed"],
  ["paused", "Paused"],
  ["dropped", "Dropped"],
  ["not-listed", "Not in My List"],
];
function savedFilters(): DiscoveryFilters {
  try {
    const saved = JSON.parse(
      localStorage.getItem("apex_discovery_v2") || "null",
    );
    if (saved)
      return {
        ...defaultFilters,
        ...saved,
        from: Number(saved.from) > currentYear ? "" : saved.from ?? defaultFilters.from,
        to: Number(saved.to) > currentYear ? "" : saved.to ?? defaultFilters.to,
        studioId: undefined,
        genres: Array.isArray(saved.genres)
          ? saved.genres.filter(
              (v: unknown) => typeof v === "string" && v.startsWith("name:"),
            )
          : [],
        tags: Array.isArray(saved.tags)
          ? saved.tags.filter((v: unknown) => typeof v === "string")
          : [],
      };
  } catch {}
  return { ...defaultFilters, sort: "trending" };
}
function useDropdownMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [shift, setShift] = useState(0);
  const align = () => {
    const el = ref.current;
    if (!el?.open) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(250, window.innerWidth - 24);
    setShift(
      Math.min(
        0,
        Math.max(
          12 - rect.left,
          window.innerWidth - 12 - (rect.left + width),
        ),
      ),
    );
  };
  useEffect(() => {
    if (!ref.current?.open) return;
    align();
    window.addEventListener("resize", align);
    return () => window.removeEventListener("resize", align);
  });
  return { ref, shift, align };
}
function Choices({
  label,
  icon,
  options,
  selected,
  onChange,
}: {
  label: string;
  icon: React.ReactNode;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const menu = useDropdownMenu();
  return (
    <details
      className="discovery-choice"
      ref={menu.ref}
      onToggle={menu.align}
    >
      <summary>
        {icon}
        <span>
          {label}
          {selected.length ? " +" + selected.length : ""}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div
        className="discovery-choice-menu"
        style={menu.shift ? { left: `${menu.shift}px` } : undefined}
      >
        <input
          aria-label={"Find " + label.toLowerCase()}
          placeholder={"Find " + label.toLowerCase() + "..."}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div>
          {options
            .filter((name) => name.toLowerCase().includes(search.toLowerCase()))
            .map((name) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={selected.includes(name)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? [...selected, name]
                        : selected.filter((v) => v !== name),
                    )
                  }
                />
                {name}
              </label>
            ))}
        </div>
      </div>
    </details>
  );
}
export function DiscoveryPage({
  accounts,
  onSelect,
  studioId,
  studioName,
  onClearStudio,
  onStudioSelect,
}: {
  studioId?: number;
  studioName?: string;
  onClearStudio?: () => void;
  onStudioSelect?: (id: number, name: string) => void;
  accounts: ReturnType<typeof useAccounts>;
  onSelect: (anime: DiscoveryAnime) => void;
}) {
  const initialFilters = () =>
    studioId
      ? { ...defaultFilters, sort: "popularity", studioId }
      : savedFilters();
  const [draft, setDraft] = useState(initialFilters),
    [applied, setApplied] = useState(initialFilters);
  const [options, setOptions] = useState<{ genres: string[]; tags: string[] }>({
      genres: [],
      tags: [],
    }),
    [optionError, setOptionError] = useState("");
  const [items, setItems] = useState<DiscoveryAnime[]>([]),
    [page, setPage] = useState(1),
    [nextPage, setNextPage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const [studioQuery, setStudioQuery] = useState(""),
    [studioMatches, setStudioMatches] = useState<{ id: number; name: string }[]>(
      [],
    ),
    [studioSearching, setStudioSearching] = useState(false);
  const listUnavailable =
    !!draft.listStatus &&
    draft.listStatus !== "not-listed" &&
    !accounts.connected.anilist &&
    !accounts.connected.mal;
  const sentinel = useRef<HTMLDivElement>(null),
    loadLock = useRef(false);
  useEffect(() => {
    const q = studioQuery.trim();
    const searching = q.length >= 2;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setStudioSearching(true);
      // AniList rejects the Worker's egress IP, but browser reads already work
      // for Discovery. Keep the public studio list on that same transport.
      void fetchAnilist<{
        Page: {
          studios:
            | { id: number; name: string; isAnimationStudio: boolean }[]
            | {
                nodes: {
                  id: number;
                  name: string;
                  isAnimationStudio: boolean;
                }[];
              };
        } | null;
      }>(
        "query($page:Int,$search:String){Page(page:$page,perPage:30){studios(search:$search,sort:FAVOURITES_DESC){id name isAnimationStudio}}}",
        { page: 1, search: searching ? q : undefined },
        controller.signal,
      )
        .then((data) => {
          if (controller.signal.aborted) return;
          const studios = data.Page?.studios;
          const nodes = Array.isArray(studios) ? studios : studios?.nodes || [];
          setStudioMatches(
            nodes
              .filter(
                (studio) =>
                  studio &&
                  Number.isSafeInteger(studio.id) &&
                  studio.id > 0 &&
                  studio.isAnimationStudio &&
                  typeof studio.name === "string",
              )
              .slice(0, 20)
              .map((studio) => ({ id: studio.id, name: studio.name })),
          );
        })
        .catch(() => {
          if (!controller.signal.aborted) setStudioMatches([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setStudioSearching(false);
        });
    }, searching ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [studioQuery]);
  useEffect(() => {
    const controller = new AbortController();
    void fetchDiscoveryOptions(controller.signal)
      .then(setOptions)
      .catch(() => {
        if (!controller.signal.aborted)
          setOptionError("Genre and tag choices are temporarily unavailable.");
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(applied)) return;
    const timer = setTimeout(() => {
      loadLock.current = true;
      setApplied(draft);
      setItems([]);
      setNextPage(null);
      setPage(1);
      setError("");
      try {
        if (!studioId)
          localStorage.setItem("apex_discovery_v2", JSON.stringify(draft));
      } catch {}
    }, 350);
    return () => clearTimeout(timer);
  }, [draft, applied, studioId]);
  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const timer = setTimeout(() => controller.abort(), 30000);
    loadLock.current = true;
    setLoading(true);
    setError("");
    void fetchDiscovery(applied, page, controller.signal, "anilist")
      .then((result) => {
        if (disposed || controller.signal.aborted) return;
        setItems((previous) =>
          Array.from(
            new Map(
              (page === 1 ? result.items : [...previous, ...result.items]).map(
                (item) => [
                  item.idMal ? "mal-" + item.idMal : "ani-" + item.id,
                  item,
                ],
              ),
            ).values(),
          ),
        );
        setNextPage(result.nextPage);
      })
      .catch((reason) => {
        if (!disposed)
          setError(
            controller.signal.aborted
              ? "Discovery timed out. Please retry."
              : reason instanceof Error
                ? reason.message
                : "Could not load anime.",
          );
      })
      .finally(() => {
        clearTimeout(timer);
        if (!disposed) {
          loadLock.current = false;
          setLoading(false);
        }
      });
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [applied, page, retry]);
  useEffect(() => {
    if (
      listUnavailable ||
      !sentinel.current ||
      loading ||
      error ||
      !nextPage ||
      JSON.stringify(draft) !== JSON.stringify(applied)
    )
      return;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          !loadLock.current
        ) {
          loadLock.current = true;
          debounce = setTimeout(() => setPage(nextPage), 600);
        }
      },
      { rootMargin: "160px 0px" },
    );
    observer.observe(sentinel.current);
    return () => {
      if (debounce) clearTimeout(debounce);
      observer.disconnect();
    };
  }, [loading, error, nextPage, draft, applied, listUnavailable]);
  const change = (key: keyof DiscoveryFilters, value: string) =>
    setDraft((p) => ({ ...p, [key]: value }));
  const visible = items.filter((anime) =>
    matchesListStatus(anime, accounts.libraryEntries, applied.listStatus),
  );
  const genres = draft.genres.map((id) => id.replace(/^name:/, ""));
  const chips = [
    ...genres.map((name) => ({
      label: name,
      remove: () =>
        setDraft((p) => ({
          ...p,
          genres: p.genres.filter((v) => v !== "name:" + name),
        })),
    })),
    ...(draft.tags || []).map((name) => ({
      label: name,
      remove: () =>
        setDraft((p) => ({ ...p, tags: p.tags?.filter((v) => v !== name) })),
    })),
  ];
  const select = (
    label: string,
    key: keyof DiscoveryFilters,
    choices: string[][],
    {
      icon,
      prefix,
      shortAny = false,
    }: {
      icon?: React.ReactNode;
      prefix?: string;
      shortAny?: boolean;
    } = {},
  ) => {
    const value = String(draft[key] || "");
    const text =
      choices.find(([choice]) => choice === value)?.[1] || "Choose an option";
    const display = shortAny && text.startsWith("Any") ? "Any" : text;
    const lead =
      icon || prefix ? (
        <span className="discovery-pill-lead">
          {icon}
          {prefix && <span className="discovery-pill-prefix">{prefix}</span>}
        </span>
      ) : undefined;
    return (
      <label className="discovery-inline-filter">
        <StyledSelect
          aria-label={prefix ? `${prefix}: ${display}` : `${label}: ${display}`}
          className="discovery-pill-select"
          leadingIcon={lead}
          displayValue={display}
          value={value}
          onChange={(e) => change(key, e.target.value)}
        >
          {choices.map(([choice, text]) => (
            <option key={choice} value={choice}>
              {text}
            </option>
          ))}
        </StyledSelect>
      </label>
    );
  };
  const studioMenu = useDropdownMenu();
  const yearMenu = useDropdownMenu();
  const clearAll = () => {
    const reset = { ...defaultFilters, sort: "trending" };
    setDraft(reset);
    setStudioQuery("");
    try {
      localStorage.setItem("apex_discovery_v2", JSON.stringify(reset));
    } catch {}
    if (studioId) onClearStudio?.();
  };
  return (
    <section className="discovery-page discovery-refresh">
      <header className="discovery-heading">
        <div>
          <h1 className="discovery-title">Discover Anime</h1>
          <p>{visible.length} anime loaded</p>
        </div>
      </header>
      <div className="discovery-toolbar">
        <label className="discovery-inline-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Search discovery"
            placeholder="Search anime..."
            value={draft.search}
            onChange={(e) => change("search", e.target.value)}
          />
        </label>
        {select("Sort anime", "sort", [
          ["trending", "Trending"],
          ["popularity", "Popular"],
          ["score", "Top rated"],
          ["start_date", "Newest"],
          ["title", "A-Z"],
        ], { prefix: "Sort" })}
        <button
          type="button"
          className="discovery-clear"
          onClick={clearAll}
        >
          <Trash2 size={14} aria-hidden="true" />
          <span>Clear all</span>
        </button>
        <div className="discovery-filter-row">
          <Choices
            label="Genres"
            icon={<Sparkles size={14} aria-hidden="true" />}
            options={options.genres}
            selected={genres}
            onChange={(names) =>
              setDraft((p) => ({
                ...p,
                genres: names.map((name) => "name:" + name),
              }))
            }
          />
          <details
            className="discovery-choice discovery-studio-choice"
            ref={studioMenu.ref}
            onToggle={studioMenu.align}
          >
            <summary>
              <Landmark size={14} aria-hidden="true" />
              <span>Studio{studioId ? " +1" : ""}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div
              className="discovery-choice-menu"
              style={
                studioMenu.shift
                  ? { left: `${studioMenu.shift}px` }
                  : undefined
              }
            >
              <input
                aria-label="Find studio"
                placeholder="Find studio..."
                value={studioQuery}
                onChange={(e) => setStudioQuery(e.target.value)}
              />
              <div className="discovery-studio-results">
                {studioSearching && <p role="status">Loading studios...</p>}
                {!studioSearching && studioMatches.length === 0 && (
                  <p role="status">No studios found.</p>
                )}
                {studioMatches.map((studio) => (
                  <button
                    key={studio.id}
                    type="button"
                    className="discovery-studio-option"
                    onClick={() => {
                      onStudioSelect?.(studio.id, studio.name);
                      setStudioQuery("");
                    }}
                  >
                    {studio.name}
                  </button>
                ))}
              </div>
            </div>
          </details>
          <Choices
            label="Tags"
            icon={<Tag size={14} aria-hidden="true" />}
            options={options.tags}
            selected={draft.tags || []}
            onChange={(tags) => setDraft((p) => ({ ...p, tags }))}
          />
          <details
            className="discovery-choice"
            ref={yearMenu.ref}
            onToggle={yearMenu.align}
          >
            <summary>
              <Calendar size={14} aria-hidden="true" />
              <span>Year</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div
              className="discovery-choice-menu discovery-years"
              style={
                yearMenu.shift ? { left: `${yearMenu.shift}px` } : undefined
              }
            >
              {(["from", "to"] as const).map((key) => (
                <label key={key}>
                  <span>{key === "from" ? "From" : "To"}</span>
                  <StyledSelect
                    aria-label={key + " year"}
                    value={draft[key]}
                    onChange={(e) => change(key, e.target.value)}
                  >
                    <option value="">Any year</option>
                    {discoveryYears.map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </StyledSelect>
                </label>
              ))}
            </div>
          </details>
          {select("Season", "season", [
            ["", "Any season"],
            ...["winter", "spring", "summer", "fall"].map((v) => [v, v]),
          ], { prefix: "Season", shortAny: true })}
          {select("Format", "format", [
            ["", "Any format"],
            ...["TV", "Movie", "OVA", "ONA", "Special"].map((v) => [
              v.toLowerCase(),
              v,
            ]),
          ], { prefix: "Format", shortAny: true })}
          {select("Airing status", "status", [
            ["", "Any status"],
            ["airing", "Airing"],
            ["complete", "Finished"],
            ["upcoming", "Upcoming"],
          ], { prefix: "Status", shortAny: true })}
          {select("Language", "audio", [
            ["any", "Sub & Dub"],
            ["sub", "Sub"],
            ["dub", "English dub"],
          ], { prefix: "Language" })}
          {select("Minimum rating", "score", [
            ["0", "Any rating"],
            ...[5, 6, 7, 8, 9].map((v) => [String(v), v + "+ / 10"]),
          ], {
            icon: <Star size={14} aria-hidden="true" />,
            prefix: "Rating",
            shortAny: true,
          })}
          {select("My list status", "listStatus", statuses, {
            prefix: "My list",
            shortAny: true,
          })}
        </div>
      </div>
      <div className="discovery-active-filters">
        {studioId && (
          <button onClick={onClearStudio} aria-label="Remove studio filter">
            Studio: {studioName || studioId} <X size={12} />
          </button>
        )}
        {chips.map((chip) => (
          <button key={chip.label} onClick={chip.remove}>
            {chip.label}
            <X size={12} />
          </button>
        ))}
      </div>
      {listUnavailable && (
        <p role="status">
          Connect AniList or MyAnimeList in account settings to browse your
          saved lists.
        </p>
      )}
      {draft.listStatus &&
        (accounts.libraryLoading ||
          Object.keys(accounts.libraryErrors || {}).length > 0) && (
          <p role="status">
            Your imported lists are incomplete; list-filtered results may change
            as accounts refresh.
          </p>
        )}
      {optionError && <p role="status">{optionError}</p>}
      {error && (
        <p role="alert">
          {error} <button onClick={() => setRetry((v) => v + 1)}>Retry</button>
        </p>
      )}
      <div className="discovery-grid" aria-busy={loading}>
        {visible.map((anime) => (
          <article
            className="poster-card"
            key={anime.idMal ? "mal-" + anime.idMal : "ani-" + anime.id}
          >
            <div className="poster-art">
              <button
                className="poster-open"
                aria-label={
                  "View details: " + (anime.title.english || anime.title.romaji)
                }
                onClick={() => onSelect(anime)}
              >
                <img loading="lazy" src={anime.coverImage?.extraLarge} alt="" />
              </button>
              <PosterPersonalRating anime={anime} accounts={accounts} />
              <QuickList anime={anime} accounts={accounts} />
              <PosterCaption
                title={anime.title.english || anime.title.romaji || ""}
                year={anime.year}
                format={anime.format}
                episodes={anime.episodes}
              />
            </div>
            <AnimeBadges
              showRating
              id={anime.id}
              idMal={anime.idMal}
              averageScore={
                anime.anilistScore == null ? undefined : anime.anilistScore * 10
              }
              anilistScoreKnown={anime.anilistScore !== undefined}
              providedScore={anime.malScore}
            />
          </article>
        ))}
      </div>
      {loading && (
        <p role="status">
          {page === 1 ? "Finding your next anime..." : "Loading more anime..."}
        </p>
      )}
      {!loading && !error && !visible.length && (
        <p>
          No matches
          {nextPage
            ? " in this batch. Checking more results as you scroll..."
            : ". Try broader filters."}
        </p>
      )}
      <div ref={sentinel} className="discovery-sentinel" aria-hidden="true" />
      {!nextPage && !loading && !error && visible.length > 0 && (
        <p className="discovery-end">
          You have reached the end of these results.
        </p>
      )}
    </section>
  );
}
