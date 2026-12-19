import { preferredPlaybackSource, type PlaybackSource } from "../hooks/usePageRoute";
import { StyledSelect } from "./StyledSelect";
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Clock,
  ListOrdered,
  Play,
  Star,
} from "lucide-react";
import type { DashboardAnime, WatchEntry } from "./HomeDashboard";
import type { ListStatus, useAccounts } from "../hooks/useAccounts";
import { sameAnime } from "../hooks/useLibrary";
import { getDisplayTitle } from "../utils/schedule";
import { FriendsActivityDock } from "./FriendsActivityDock";
import { StudioLogos } from "./StudioLogos";
import { TrailerButton } from "./TrailerButton";
import { DetailTitle } from "./DetailTitle";
import { HeroBackdrop } from "./HeroBackdrop";
import { PosterPersonalRating } from "./PosterPersonalRating";
import { AnimeBadges } from "./AnimeBadges";
import { DetailComments } from "./DetailComments";
import { fetchAnimeReviews } from "../utils/animeReviews";
import { PosterCaption } from "./PosterCaption";
import { DetailEpisodes } from "./DetailEpisodes";
import { QuickList } from "./HomeDashboard";
import { ListEntryEditor } from "./ListEntryEditor";
import {
  isInWatchLater,
  removeFromWatchLater,
  toggleWatchLater,
} from "../utils/watchLater";
import { getDubIndex, getCachedMalTrailer, getMalTrailer } from "../utils/animeMetadata";
import { expandRelatedAnime, relevantRelations } from "../utils/relatedAnime";
import "./animeDetails.css";
import "./watchOrder.css";
const WatchOrder = lazy(() => import("./WatchOrder"));
type CatalogAnime = DashboardAnime & {
  type?: string;
  isAdult?: boolean;
  seasonYear?: number;
  format?: string;
};
export interface DetailAnime extends DashboardAnime {
  trailer?: { id?: string | null; site?: string | null } | null;
  seasonYear?: number;
  format?: string;
  status?: string;
  genres?: string[];
  recommendations?: {
    nodes: Array<{
      mediaRecommendation?: CatalogAnime | null;
    }>;
  };
  studios?: {
    nodes: Array<{ id: number; name: string; isAnimationStudio: boolean }>;
  };
  relations?: {
    edges: Array<{
      relationType: string;
      node: CatalogAnime;
    }>;
  };
}
type RelatedEdge = NonNullable<DetailAnime["relations"]>["edges"][number];
const labels: Record<ListStatus, string> = {
  planning: "Planning",
  watching: "Watching",
  completed: "Completed",
  paused: "On hold",
  dropped: "Dropped",
};
export function descriptionText(html?: string) {
  if (!html) return "";
  const document = new DOMParser().parseFromString(
    html.replace(/<br\s*\/?\s*>/gi, "\n"),
    "text/html",
  );
  document
    .querySelectorAll("script,style")
    .forEach((element) => element.remove());
  return document.body.textContent?.trim() || "";
}
export function nextDetailEpisode(
  total: number,
  progress: number,
  history?: WatchEntry,
  knownTotal = true,
) {
  if (knownTotal && progress >= total) return 1;
  return Math.max(
    1,
    Math.min(total, Math.max(progress + 1, history?.episode || 1)),
  );
}
export function AnimeDetails({
  anime,
  accounts,
  total,
  selected,
  history,
  onEpisode,
  onPlay,
  onBack,
  onSelect,
  onConnect,
  onStudio,
  watchOrderAnime,
  onWatchOrderChange,
}: {
  anime: DetailAnime;
  accounts: ReturnType<typeof useAccounts>;
  total: number;
  selected: number;
  history?: WatchEntry;
  onEpisode: (episode: number) => void;
  onPlay: (
    episode: number,
    audio: "sub" | "dub",
    source?: PlaybackSource,
  ) => void;
  onBack: () => void;
  onSelect: (anime: DashboardAnime) => void;
  onConnect: () => void;
  watchOrderAnime?: DashboardAnime | null;
  onWatchOrderChange?: (anime: DashboardAnime | null) => void;
  onStudio?: (id: number, name: string) => void;
}) {
  const [tab, setTab] = useState<
    "episodes" | "related" | "recommendations" | "comments"
  >("episodes");
  const detailTabsRef = useRef<HTMLElement>(null);
  const detailTabIndicatorRef = useRef<HTMLDivElement>(null);
  const playbackAudioRef = useRef<HTMLDivElement>(null);
  const playbackAudioIndicatorRef = useRef<HTMLDivElement>(null);
  const [expandedRelated, setExpandedRelated] = useState<{
    id: number;
    edges: RelatedEdge[];
  } | null>(null);
  const [relatedLoadingFor, setRelatedLoadingFor] = useState<number | null>(
    null,
  );
  const attemptedRelated = useRef(new Set<number>());
  const seedRelated = useMemo(
    () => anime.relations?.edges || [],
    [anime.relations],
  );
  const directRelated = useMemo(
    () => relevantRelations(seedRelated),
    [seedRelated],
  );
  const related =
    expandedRelated?.id === anime.id ? expandedRelated.edges : directRelated;
  const relatedLoading = relatedLoadingFor === anime.id;
  const [expanded, setExpanded] = useState(false);
  const [localWatchOrder, setLocalWatchOrder] = useState<DashboardAnime | null>(null);
  const orderAnime = watchOrderAnime === undefined ? localWatchOrder : watchOrderAnime;
  const setOrderAnime = onWatchOrderChange ?? setLocalWatchOrder;
  const [source, setSource] = useState<PlaybackSource>(
    preferredPlaybackSource,
  );
  const [preferredAudio, setAudio] = useState<"sub" | "dub">(() => {
    try {
      return localStorage.getItem("apex_episode_language") === "dub"
        ? "dub"
        : "sub";
    } catch {
      return "sub";
    }
  });
  const [providerHasDub, setProviderHasDub] = useState(false);
  const [indexedDubId, setIndexedDubId] = useState<number | null>(null);
  const [malTrailer, setMalTrailer] = useState<DetailAnime["trailer"]>(null);
  useEffect(() => {
    if (!anime.idMal) return;
    const idMal = anime.idMal;
    let active = true;
    void getDubIndex().then(({ dubbed, partial }) => {
      if (active) setIndexedDubId(dubbed.includes(idMal) || partial.includes(idMal) ? idMal : null);
    }).catch(() => {});
    return () => { active = false; };
  }, [anime.idMal]);
  useEffect(() => {
    if (!anime.idMal) {
      setMalTrailer(null);
      return;
    }
    const idMal = anime.idMal;
    const cached = getCachedMalTrailer(idMal);
    if (cached) {
      setMalTrailer(cached);
      return;
    }
    let active = true;
    setMalTrailer(null);
    void getMalTrailer(idMal).then((value) => {
      if (active) setMalTrailer(value);
    });
    return () => { active = false; };
  }, [anime.idMal]);
  const relatedAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (tab !== "related" || expandedRelated?.id === anime.id) return;
    if (!seedRelated.length || attemptedRelated.current.has(anime.id)) return;
    attemptedRelated.current.add(anime.id);
    const controller = new AbortController();
    relatedAbort.current = controller;
    setRelatedLoadingFor(anime.id);
    void expandRelatedAnime(anime.id, seedRelated, controller.signal)
      .then((edges) => {
        if (!controller.signal.aborted)
          setExpandedRelated({ id: anime.id, edges });
      })
      .catch(() => {
        // Keep the direct relations if AniList is rate limited or unavailable.
      })
      .finally(() => {
        if (!controller.signal.aborted)
          setRelatedLoadingFor((current) =>
            current === anime.id ? null : current,
          );
      });
  }, [tab, anime.id, seedRelated, expandedRelated]);
  useEffect(() => () => relatedAbort.current?.abort(), [anime.id]);
  const hasDub = providerHasDub || (indexedDubId !== null && indexedDubId === anime.idMal);
  const audio = hasDub ? preferredAudio : "sub";

  useEffect(() => {
    // Prefetch AniList reviews through the shared AniList budget so the tab feels instant
    // without creating extra rate-limit pressure.
    const controller = new AbortController();
    void fetchAnimeReviews(anime.id, 1, controller.signal).catch(() => {});
    return () => controller.abort();
  }, [anime.id]);

  useLayoutEffect(() => {
    const nav = detailTabsRef.current;
    const indicator = detailTabIndicatorRef.current;
    const active = nav?.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-selected="true"]',
    );
    if (!nav || !indicator || !active) return;
    const navRect = nav.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    indicator.style.width = `${rect.width}px`;
    indicator.style.transform = `translateX(${rect.left - navRect.left + nav.scrollLeft}px)`;
  }, [tab, related.length, anime.recommendations?.nodes?.length ?? 0, total]);

  useLayoutEffect(() => {
    const group = playbackAudioRef.current;
    const indicator = playbackAudioIndicatorRef.current;
    const active = group?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!group || !indicator || !active) {
      if (indicator) indicator.style.opacity = "0";
      return;
    }
    const groupRect = group.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    indicator.style.opacity = "1";
    indicator.style.width = `${rect.width}px`;
    indicator.style.height = `${rect.height}px`;
    indicator.style.transform = `translate(${rect.left - groupRect.left}px, ${rect.top - groupRect.top}px)`;
  }, [audio, hasDub]);
  const matches = accounts.libraryEntries.filter((entry) =>
    sameAnime(entry.anime, anime),
  );
  const progress = Math.min(
    total,
    Math.max(0, ...matches.map((entry) => entry.progress)),
  );
  const continueEpisode = nextDetailEpisode(
    total,
    progress,
    history,
    !!anime.episodes,
  );
  const finished = !!anime.episodes && progress >= total;
  const savedStatus = accounts.getListStatus(anime);
  const inWatchLater = isInWatchLater(anime);
  const [watchLater, setWatchLater] = useState(inWatchLater);
  const synopsis = descriptionText(anime.description);
  const recommendations =
    anime.recommendations?.nodes
      .map((node) => node.mediaRecommendation)
      .filter(
        (node): node is CatalogAnime =>
          !!node && node.type === "ANIME" && !node.isAdult,
      ) || [];
  const changeAudio = (value: "sub" | "dub") => {
    setAudio(value);
    try {
      localStorage.setItem("apex_episode_language", value);
    } catch {}
  };
  const changeStatus = (status: string) => {
    if (!status) return;
    if (!accounts.connected.anilist && !accounts.connected.mal) {
      onConnect();
      return;
    }
    if (status === "remove") {
      void accounts.remove(anime);
      removeFromWatchLater(anime);
      setWatchLater(false);
      return;
    }
    const syncResult = accounts.sync(
      anime,
      status as ListStatus,
      status === "completed" && anime.episodes ? anime.episodes : undefined,
    );
    Promise.resolve(syncResult).then(() => {
      if (status === "completed") {
        removeFromWatchLater(anime);
        setWatchLater(false);
      }
    });
  };
  return (
    <article className="anime-detail-page">
      <FriendsActivityDock
        animeId={anime.id}
        connected={accounts.connected.anilist}
        checking={accounts.checking}
        identity={accounts.lists?.anilist?.identity}
      />
      <div className="detail-ambient" aria-hidden="true">
        <HeroBackdrop anime={anime} />
      </div>
      <header className="detail-hero">
        <div className="detail-header-art" aria-hidden="true">
          <HeroBackdrop anime={anime} />
          <div className="detail-hero-shade" />
        </div>
        <div className="detail-hero-content">
          <button className="detail-back" onClick={onBack}>
            <ArrowLeft size={18} /> Back
          </button>
          <p className="detail-full-title">{getDisplayTitle(anime)}</p>
          <div className="detail-identity">
            <img
              className="detail-cover"
              src={anime.coverImage?.extraLarge}
              alt={getDisplayTitle(anime) + " poster"}
            />
            <div className="detail-intro">
              <DetailTitle id={anime.id} title={getDisplayTitle(anime)} />
              <div className="detail-metadata">
                <span>{anime.seasonYear || "Year TBA"}</span>
                <span>{anime.format?.replace(/_/g, " ") || "Anime"}</span>
                <span>
                  {anime.episodes
                    ? anime.episodes + " episodes"
                    : "Episode count TBA"}
                </span>
                {anime.genres?.slice(0, 4).map((genre) => (
                  <span className="detail-genre" key={genre}>
                    {genre}
                  </span>
                ))}
              </div>
              <div className="detail-rating-line">
                <AnimeBadges
                  showRatingBrand
                  id={anime.id}
                  idMal={anime.idMal}
                  averageScore={anime.averageScore}
                />
                <ListEntryEditor
                  anime={anime}
                  accounts={accounts}
                  onConnect={onConnect}
                  afterEdit={
                    <TrailerButton
                      trailer={anime.trailer || malTrailer}
                      title={getDisplayTitle(anime)}
                    />
                  }
                />
                <StudioLogos
                  studios={anime.studios?.nodes || []}
                  onSelect={onStudio}
                />
              </div>
              <div className="detail-synopsis">
                <p
                  className={
                    expanded || synopsis.length <= 140 ? "" : "is-collapsed"
                  }
                >
                  {synopsis || "Synopsis not available yet."}
                </p>
                {synopsis.length > 140 && (
                  <button
                    aria-expanded={expanded}
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? "Read less" : "Read more"}
                  </button>
                )}
              </div>
              <div className="detail-actions">
                <button
                  className="detail-continue"
                  onClick={() => onPlay(selected, audio, source)}
                >
                  <Play size={18} fill="currentColor" />
                  {selected !== continueEpisode
                    ? "Watch Episode " + selected
                    : finished
                      ? "Watch again"
                      : progress || history
                        ? "Continue Episode " + continueEpisode
                        : "Watch Episode 1"}
                </button>
                <label className="detail-list-status glass">
                  <Bookmark size={16} />
                  <span className="sr-only">List status</span>
                  <StyledSelect
                    aria-label="List status"
                    value={savedStatus || ""}
                    disabled={accounts.busy || accounts.checking}
                    onChange={(event) => changeStatus(event.target.value)}
                  >
                    <option value="">Add to list</option>
                    {Object.entries(labels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                    {matches.length > 0 && (
                      <option value="remove">Remove from lists</option>
                    )}
                  </StyledSelect>
                </label>
                <button
                  className="detail-watch-order-toggle"
                  aria-label="Watch Order"
                  title="Watch Order"
                  aria-expanded={!!orderAnime}
                  aria-controls="anime-watch-order"
                  onClick={() => setOrderAnime(orderAnime ? null : anime)}
                >
                  <ListOrdered size={21} aria-hidden="true" />
                </button>
                <button
                  className={`detail-watch-later${watchLater ? " enabled" : ""}`}
                  aria-label={
                    watchLater
                      ? "Remove from Watch Later"
                      : "Add to Watch Later"
                  }
                  title={
                    watchLater
                      ? "Remove from Watch Later"
                      : "Add to Watch Later"
                  }
                  onClick={() => {
                    const next = toggleWatchLater(anime);
                    setWatchLater(
                      next.some(
                        (entry) =>
                          (anime.id && entry.id && anime.id === entry.id) ||
                          (anime.idMal &&
                            entry.idMal &&
                            anime.idMal === entry.idMal),
                      ),
                    );
                  }}
                >
                  <Clock size={20} />
                </button>
              </div>
              <div className="detail-account-status">
                {(["anilist", "mal"] as const).map((provider) => {
                  const entry = matches.find(
                    (item) => item.provider === provider,
                  );
                  return (
                    <span key={provider}>
                      <CheckCircle2
                        size={13}
                        className={entry ? "has-entry" : ""}
                      />
                      {provider === "mal" ? "MAL" : "AniList"}:{" "}
                      {entry
                        ? labels[entry.status] +
                          " · " +
                          entry.progress +
                          " watched"
                        : accounts.connected[provider]
                          ? "Connected"
                          : "Not connected"}
                    </span>
                  );
                })}
                <button onClick={onConnect}>Manage accounts</button>
              </div>
            </div>
          </div>
        </div>
      </header>
      {orderAnime && (
        <div className="detail-watch-order-wrap">
          <Suspense fallback={<p role="status">Loading Watch Order…</p>}>
            <WatchOrder
              anime={orderAnime}
              activeAnimeId={anime.id}
              accounts={accounts}
              onSelect={onSelect}
              onClose={() => setOrderAnime(null)}
            />
          </Suspense>
        </div>
      )}
      <nav
        ref={detailTabsRef}
        className="detail-section-tabs"
        aria-label="Anime sections"
        role="tablist"
      >
        <div ref={detailTabIndicatorRef} className="detail-tab-indicator" aria-hidden="true" />
        {(
          [
            ["episodes", "Episodes", total],
            ["related", "Related", related.length],
            ["recommendations", "More Like This", recommendations.length],
            ["comments", "Comments", null],
          ] as const
        ).map(([value, label, count]) => (
          <button
            key={value}
            id={"detail-tab-" + value}
            role="tab"
            aria-selected={tab === value}
            aria-controls={"detail-panel-" + value}
            onClick={() => setTab(value)}
          >
            {label}
            {count !== null ? <span>{count}</span> : null}
          </button>
        ))}
      </nav>
      <div className="detail-body">
        <div className="detail-primary-column">
          {tab === "episodes" && (
            <div
              role="tabpanel"
              id="detail-panel-episodes"
              aria-labelledby="detail-tab-episodes"
              className="detail-episodes-panel glass"
            >
              <div className="detail-progress-heading">
                <span>
                  {progress} of {total} watched
                </span>
                <progress
                  aria-label="Watched episode progress"
                  value={progress}
                  max={total}
                />
                <span className="detail-watched-legend">
                  <CheckCircle2 size={14} />
                  Watched
                </span>
              </div>
              <DetailEpisodes
                anime={anime}
                total={total}
                selected={selected}
                accounts={accounts}
                onSelect={onEpisode}
                onPlay={(episode) => onPlay(episode, audio, source)}
                onLanguage={changeAudio}
                onDubAvailability={setProviderHasDub}
              />
            </div>
          )}
          {tab === "comments" && (
            <section
              role="tabpanel"
              id="detail-panel-comments"
              aria-labelledby="detail-tab-comments"
              className="detail-comments-panel glass"
            >
              <DetailComments anilistId={anime.id} />
            </section>
          )}
          {(tab === "related" || tab === "recommendations") && (
            <section
              className="detail-catalog-panel"
              role="tabpanel"
              id={"detail-panel-" + tab}
              aria-labelledby={"detail-tab-" + tab}
            >
              {tab === "related" && relatedLoading && (
                <p className="detail-related-status" role="status">
                  Finding more related titles…
                </p>
              )}
              <div className="detail-poster-grid">
                {(tab === "related"
                  ? related.map((edge) => edge.node)
                  : recommendations
                ).map((item) => (
                  <article className="poster-card" key={item.id}>
                    <div className="poster-art">
                      <button
                        className="poster-open"
                        onClick={() => onSelect(item)}
                        aria-label={"View details: " + getDisplayTitle(item)}
                      >
                        <img
                          loading="lazy"
                          src={item.coverImage?.extraLarge}
                          alt=""
                        />
                      </button>
                      <PosterCaption
                        title={getDisplayTitle(item)}
                        year={item.seasonYear}
                        format={item.format}
                        episodes={item.episodes}
                      />
                      <PosterPersonalRating anime={item} accounts={accounts} />
                      <QuickList anime={item} accounts={accounts} />
                    </div>
                    <div className="detail-related-badges">
                      <AnimeBadges
                        id={item.id}
                        idMal={item.idMal}
                        averageScore={item.averageScore}
                      />
                    </div>
                  </article>
                ))}
              </div>
              {!(tab === "related"
                ? related.length
                : recommendations.length) && (
                <p>
                  {tab === "related"
                    ? "No verified sequels, prequels, or movies available."
                    : "No recommendations available for this anime yet."}
                </p>
              )}
            </section>
          )}
        </div>
        <aside className="detail-sidebar">
          <section className="detail-playback glass" aria-label="Playback">
            <header>
              <h2>Playback</h2>
              <span>Selected: Episode {selected}</span>
            </header>
            <div
              ref={playbackAudioRef}
              className="detail-audio"
              role="group"
              aria-label="Playback language"
            >
              <div ref={playbackAudioIndicatorRef} className="detail-audio-indicator" aria-hidden="true" />
              {(hasDub ? ["sub", "dub"] as const : ["sub"] as const).map((value) => (
                <button
                  key={value}
                  aria-pressed={audio === value}
                  onClick={() => changeAudio(value)}
                >
                  {value === "sub" ? "Sub" : "Dub"}
                </button>
              ))}
            </div>
            <label className="detail-source">
              Source
              <StyledSelect
                aria-label="Playback source"
                value={source}
                onChange={(e) =>
                  setSource(e.target.value as PlaybackSource)
                }
              >
                <option value="anipm">Ani.pm ({hasDub ? "Sub & Dub" : "Sub"})</option>
                <option value="reanime">ReAnime ({hasDub ? "Sub & Dub" : "Sub"})</option>
                <option value="animeembed">AnimeEmbed ({hasDub ? "Sub & Dub" : "Sub"})</option>
                <option value="cinelite">CineLite (Embed)</option>
                <option value="megaplay">MegaPlay</option>
                <option value="apex">Apex Player ({hasDub ? "Sub & Dub" : "Sub"})</option>
              </StyledSelect>
            </label>
          </section>
        </aside>
      </div>
    </article>
  );
}
