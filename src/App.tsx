import React, { useState, useEffect, useCallback, useRef } from "react";
import { Search, X } from "lucide-react";
import {
  HomeDashboard,
  type DashboardAnime,
  FloatingNavigation,
  WatchEntry,
} from "./components/HomeDashboard";
import { fetchAnilist } from "./utils/anilist";
import { searchAnimeTitles } from "./utils/animeSearch";
import { aniPmUrl } from "./utils/anipm";
import { getDisplayTitle } from "./utils/schedule";
import { DubScheduleView } from "./components/DubScheduleView";

import { useAccounts } from "./hooks/useAccounts";
import { useRatingPrompt } from "./hooks/useRatingPrompt";
import { RatingPrompt } from "./components/RatingPrompt";
import { useEpisodeReminderAlerts } from "./hooks/useEpisodeReminderAlerts";
import { EpisodeReminderPrompt } from "./components/EpisodeReminderPrompt";
import { AccountSettings } from "./components/AccountSettings";
import { AnimeDetails, nextDetailEpisode } from "./components/AnimeDetails";
import { sameAnime } from "./hooks/useLibrary";
import { VideoPlayer } from "./components/VideoPlayer";
import { MyList } from "./components/MyList";

import { DiscoveryPage } from "./components/DiscoveryPage";
import { RateLimitBanner } from "./components/RateLimitBanner";
import {
  animePage,
  episodePage,
  preferredPlaybackSource,
  sectionPaths,
  usePageRoute,
  PlaybackSource,
  AudioLanguage,
} from "./hooks/usePageRoute";
import { detailQuery, fetchFallbackAnimeDetails } from "./utils/detailQuery";
import {
  isInWatchLater,
  removeFromWatchLater,
} from "./utils/watchLater";
import { fetchHomeCatalog, HomeRow, pickHeroSlides } from "./utils/homeRows";
import { clearScroll, scrollSection, takeScroll } from "./utils/sectionScroll";

function rememberPlayer(source: PlaybackSource) {
  try {
    localStorage.setItem("apex_playback_source", source);
  } catch {}
}

const THEME_COLOR = "8B5CF6";

export default function App() {
  const accounts = useAccounts();
  const [showAccounts, setShowAccounts] = useState(false);
  const { route, navigate, back, closePlayer } = usePageRoute();
  // Ani.pm is the only source with a mini player. Keeping this session outside
  // the route lets the SDK instance stay mounted while the user browses.
  const [miniPlayback, setMiniPlayback] = useState<{
    anime: any;
    episode: number;
    audio: AudioLanguage;
  } | null>(null);
  const ratingPrompt = useRatingPrompt({
    accounts,
    isWatching: !!route.play || !!miniPlayback,
  });
  const episodeReminders = useEpisodeReminderAlerts(!!route.play || !!miniPlayback || !!ratingPrompt.promptAnime);
  const view = route.view;
  const [watchOrderAnime, setWatchOrderAnime] = useState<DashboardAnime | null>(null);
  const [loading, setLoading] = useState(true);
  const [contentError, setContentError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [discoverVisited, setDiscoverVisited] = useState(false);
  const [myListVisited, setMyListVisited] = useState(false);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DashboardAnime[]>([]);

  const [heroSlides, setHeroSlides] = useState<any[]>([]);

  const [rows, setRows] = useState<HomeRow[]>([]);

  const [selectedAnime, setSelectedAnime] = useState<any>(null);
  const activeEpisode = route.episode || 1;
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailAttempt, setDetailAttempt] = useState(0);
  const previousPage = useRef<string>();
  const previousStudioId = useRef(route.studioId);
  const detailCache = useRef(new Map<number, any>());
  const seeds = useRef(new Map<number, any>());
  const homeRequested = useRef(false);
  const invalidEpisode = !!(
    route.play &&
    selectedAnime?.id === route.animeId &&
    selectedAnime.episodes &&
    activeEpisode > selectedAnime.episodes
  );
  const playbackSource = route.source;
  const streamName =
    playbackSource === "anipm"
      ? `Ani.pm (${route.audio === "dub" ? "Dub" : "Sub"})`
      : playbackSource === "apex"
        ? route.audio === "dub" ? "Apex Player (Dub)" : "Apex Player (Sub)"
        : `${playbackSource === "reanime" ? "ReAnime" : playbackSource === "animeembed" ? "AnimeEmbed" : playbackSource === "cinelite" ? "CineLite" : "MegaPlay"} (${route.audio === "dub" ? "Dub" : "Sub"})`;
  const playingStream =
    route.play &&
    !detailLoading &&
    !detailError &&
    !invalidEpisode &&
    selectedAnime?.id === route.animeId
      ? {
          name: streamName,
          url:
            playbackSource === "anipm"
              ? aniPmUrl(route.animeId!, activeEpisode, route.audio)
              : playbackSource === "apex"
                ? `${route.audio === "dub" && window.location.hostname === "apexanime.pages.dev" ? "https://apexanime.vercel.app" : ""}/api/playback?id=${route.animeId}&episode=${activeEpisode}&audio=${route.audio}&title=${encodeURIComponent(getDisplayTitle(selectedAnime))}`
                : playbackSource === "reanime"
                  ? `/api/reanime-embed?id=${route.animeId}&episode=${activeEpisode}&audio=${route.audio}`
                  : playbackSource === "animeembed"
                  ? `https://animeembed.com/embed/ani/${route.animeId}/${activeEpisode}?track=${route.audio}&autoPlay=1&autoSkip=0&hide=next,audio`
                  : playbackSource === "cinelite"
                  ? `https://embed.cinelite.st/anime/${route.animeId}/${activeEpisode}?t=0&nosuggestionui=true&color=e50914&quality=1080p`
                  : `https://megaplay.buzz/stream/ani/${route.animeId}/${activeEpisode}/${route.audio}?color=${THEME_COLOR}`,
        }
      : null;
  const activePlayer = miniPlayback
    ? {
        anime: miniPlayback.anime,
        episode: miniPlayback.episode,
        audio: miniPlayback.audio,
        stream: {
          name: `Ani.pm (${miniPlayback.audio === "dub" ? "Dub" : "Sub"})`,
          url: aniPmUrl(
            miniPlayback.anime.id,
            miniPlayback.episode,
            miniPlayback.audio,
          ),
        },
        minimized: true,
      }
    : playingStream && selectedAnime
      ? {
          anime: selectedAnime,
          episode: activeEpisode,
          audio: route.audio,
          stream: playingStream,
          minimized: false,
        }
      : null;
  const playerEpisodeCount = activePlayer?.anime?.nextAiringEpisode?.episode
    ? activePlayer.anime.nextAiringEpisode.episode - 1
    : activePlayer?.anime?.episodes;
  const playerCanNext =
    playerEpisodeCount == null ||
    (activePlayer?.episode ?? 0) < playerEpisodeCount;

  const [watchHistory, setWatchHistory] = useState<WatchEntry[]>([]);
  const markWatched = (
    automatic: boolean,
    episode = activeEpisode,
    anime = selectedAnime,
  ) => {
    if (!anime) return Promise.resolve([]);
    const completed = !!anime.episodes && episode >= anime.episodes;
    const syncResult = accounts.sync(
      anime,
      completed ? "completed" : "watching",
      episode,
      automatic,
    );
    return Promise.resolve(syncResult).then(() => {
      if (completed) {
        removeFromWatchLater(anime);
      }
      return syncResult;
    });
  };

  const markCompleted = (episode = activeEpisode, anime = selectedAnime) => {
    if (!anime) return;
    if (!anime.episodes) return;
    if (episode < anime.episodes) return;
    removeFromHistory(anime.id);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("oauth")) {
      setShowAccounts(true);
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
    }
  }, []);

  useEffect(() => {
    const key = `${route.view}:${route.animeId}:${route.episode}:${route.play}`;
    if (previousPage.current !== undefined && previousPage.current !== key)
      setShowAccounts(false);
    previousPage.current = key;
    setIsSearchExpanded(false);
    setNavHidden(false);
  }, [route.view, route.animeId, route.episode, route.play]);

  useEffect(() => {
    if (route.view !== "details" || !route.animeId) return;
    const id = route.animeId;
    const abort = new AbortController();
    setDetailError("");
    const saved = detailCache.current.get(id);
    if (saved) {
      setSelectedAnime(saved);
      setDetailLoading(false);
      return;
    }
    const seed = seeds.current.get(id);
    setSelectedAnime(seed || null);
    setDetailLoading(true);
    void fetchAnilist<{ Media: any }>(detailQuery, { id }, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return;
        if (!data.Media?.id) throw new Error("This anime could not be found.");
        if (detailCache.current.size >= 30)
          detailCache.current.delete(
            detailCache.current.keys().next().value as number,
          );
        detailCache.current.set(id, data.Media);
        setSelectedAnime(data.Media);
      })
      .catch(async (error) => {
        if (abort.signal.aborted || seed) return;
        const fallback = await fetchFallbackAnimeDetails(id, abort.signal).catch(() => null);
        if (abort.signal.aborted) return;
        if (fallback) {
          setSelectedAnime(fallback);
          return;
        }
        if (!abort.signal.aborted)
          setDetailError(
            error instanceof Error
              ? error.message
              : "Could not load this anime.",
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setDetailLoading(false);
      });
    return () => abort.abort();
  }, [route.view, route.animeId, detailAttempt]);

  useEffect(() => {
    const section = {
      all: "Home",
      discover: "Discover",
      "my-list": "My List",
      "dub-releases": "Anime Calendar",
      "not-found": "Page not found",
    };
    const page =
      view === "details"
        ? `${selectedAnime?.id === route.animeId ? getDisplayTitle(selectedAnime) : "Anime"}${route.play ? ` · Episode ${activeEpisode}` : ""}`
        : section[view];
    document.title = `${page} | ApexAnimehub`;
  }, [view, route.animeId, route.play, activeEpisode, selectedAnime]);

  // --- DATA FETCHING ---
  const loadContent = useCallback(async () => {
    setLoading(true);
    setContentError(null);
    try {
      const data = await fetchHomeCatalog();
      // AniList has no transparent title-logo field. Allow an optional local art
      // catalog keyed by AniList ID, with readable text when an asset is missing.
      let logos: Record<string, string> = {};
      try {
        const response = await fetch("/anime-logos.json");
        if (response.ok) logos = await response.json();
      } catch {}
      setHeroSlides(
        pickHeroSlides(data.trending).map((anime) => ({
          ...anime,
          logoImage:
            typeof logos?.[anime.id] === "string" ? logos[anime.id] : undefined,
        })),
      );
      setRows(data.rows);
    } catch (error) {
      setContentError(
        error instanceof Error ? error.message : "Could not load anime",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view === "all" && !homeRequested.current) {
      homeRequested.current = true;
      void loadContent();
    }
  }, [view, loadContent]);

  useEffect(() => {
    try {
      const savedHistory = localStorage.getItem("videasy_history");
      if (savedHistory) {
        const saved = JSON.parse(savedHistory);
        if (Array.isArray(saved)) {
          const cleaned = saved
            .filter((item) => item?.anime?.id && item.episode > 0)
            .map((item: any) => ({ ...item, anime: trimHistoryAnime(item.anime) }));
          setWatchHistory(cleaned);
          // Migrate bloated legacy entries to a compact shape so future writes succeed on quota-limited devices.
          try {
            const compact = JSON.stringify(cleaned);
            if (compact.length < savedHistory.length) {
              localStorage.setItem("videasy_history", compact);
            }
          } catch {
            // If compaction still can't be saved, keep in-memory state; next write will retry with eviction.
          }
        }
      }
    } catch (e) {
      console.error("Failed to read history", e);
    }
  }, []);

  useEffect(() => {
    let previous = window.scrollY;
    let frame: number | undefined;
    const update = () => {
      frame = undefined;
      const current = window.scrollY;
      if (Math.abs(current - previous) > 8) {
        setNavHidden(current > previous && current > 120);
        previous = current;
      }
    };
    const scroll = () => {
      if (frame === undefined) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", scroll);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    // Any studio-filter change (including set -> unset) remounts DiscoveryPage
    // with different data, so its stored offset must not be replayed.
    const studioChanged = previousStudioId.current !== route.studioId;
    previousStudioId.current = route.studioId;
    if (studioChanged || (view === "discover" && route.studioId))
      clearScroll("discover");
  }, [route.studioId, view]);
  useEffect(() => {
    const section = scrollSection(view);
    window.scrollTo({
      top: section ? takeScroll(section) : 0,
      // TS 4.9's DOM lib omits "instant", but browsers accept it for a jump
      // without smooth scrolling (needed to override `scroll-behavior: smooth`).
      behavior: "instant" as ScrollBehavior,
    });
    setNavHidden(false);
  }, [view, route.studioId]);
  useEffect(() => {
    if (view === "discover") setDiscoverVisited(true);
    if (view === "my-list") setMyListVisited(true);
  }, [view]);
  useEffect(() => {
    if (!isSearchExpanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsSearchExpanded(false);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", close);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", close);
    };
  }, [isSearchExpanded]);

  // --- SEARCH ---
  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchLoading(false);
      setSearchResults([]);
      setSearchError(null);
      return;
    }
    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError(null);
    const delay = setTimeout(async () => {
      try {
        const results = await searchAnimeTitles(searchQuery, controller.signal);
        if (!controller.signal.aborted) setSearchResults(results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSearchResults([]);
          setSearchError(
            error instanceof Error ? error.message : "Search failed",
          );
        }
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    }, 400);
    return () => {
      clearTimeout(delay);
      controller.abort();
    };
  }, [searchQuery]);

  // --- WATCH HISTORY MGMT ---
  const trimHistoryAnime = (anime: any) => {
    if (!anime || typeof anime !== "object") return anime;
    const {
      id,
      idMal,
      title,
      coverImage,
      bannerImage,
      format,
      averageScore,
      episodes,
      seasonYear,
      status,
      nextAiringEpisode,
      malScore,
      genres,
    } = anime;
    return {
      id,
      idMal,
      title: title
        ? { english: title.english, romaji: title.romaji, native: title.native }
        : undefined,
      coverImage: coverImage?.extraLarge
        ? { extraLarge: coverImage.extraLarge }
        : undefined,
      bannerImage,
      format,
      averageScore,
      episodes,
      seasonYear,
      status,
      nextAiringEpisode: nextAiringEpisode?.episode
        ? { episode: nextAiringEpisode.episode, airingAt: nextAiringEpisode.airingAt }
        : undefined,
      malScore,
      genres: Array.isArray(genres) ? genres.slice(0, 6) : undefined,
    };
  };
  const saveWatchHistory = (entries: any[]) => {
    const trimmed = entries.map((item) => ({
      ...item,
      anime: trimHistoryAnime(item.anime),
    }));
    const trySave = (value: any[]) => {
      localStorage.setItem("videasy_history", JSON.stringify(value));
    };
    const evictOldCaches = () => {
      try {
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (
            k.startsWith("apex_episode_metadata_v") ||
            k.startsWith("apex_timetable_") ||
            k.startsWith("apex_calendar_")
          ) {
            keys.push(k);
          }
        }
        // Remove oldest-named caches first (timetables/calendars include dates/weeks; metadata keys are stable but large).
        keys
          .sort((a, b) => a.localeCompare(b))
          .slice(0, Math.max(10, Math.floor(keys.length / 2)))
          .forEach((k) => {
            try {
              localStorage.removeItem(k);
            } catch {}
          });
      } catch {}
    };
    try {
      trySave(trimmed);
      return trimmed;
    } catch {
      // Quota pressure (common on laptops with large library/metadata caches): free space then retry.
      evictOldCaches();
      try {
        trySave(trimmed);
        return trimmed;
      } catch {
        // Drop oldest history entries until it fits (no hard cap, but never lose the newest).
        let next = trimmed.slice();
        while (next.length > 1) {
          next = next.slice(0, Math.ceil(next.length * 0.8));
          try {
            trySave(next);
            return next;
          } catch {
            // keep trimming
          }
        }
        try {
          trySave(next.slice(0, 1));
          return next.slice(0, 1);
        } catch {
          return entries;
        }
      }
    }
  };

  const updateHistory = (anime: any, ep: number, streamName: string) => {
    setWatchHistory((prev) => {
      const filtered = prev.filter((h) => h.anime.id !== anime.id);
      const newHistory = [
        {
          ...(prev.find(
            (item) => item.anime.id === anime.id && item.episode === ep,
          ) || {}),
          anime: trimHistoryAnime(anime),
          episode: ep,
          streamName,
          timestamp: Date.now(),
        },
        ...filtered,
      ];
      return saveWatchHistory(newHistory);
    });
  };

  const removeFromHistory = (animeId: number) => {
    setWatchHistory((prev) => {
      const newHistory = prev.filter((h) => h.anime.id !== animeId);
      return saveWatchHistory(newHistory);
    });
  };

  const resumePlayback = (historyItem: any) => {
    onSelectMedia(
      historyItem.anime,
      historyItem.episode,
      historyItem.streamName,
    );
  };

  const onSelectMedia = async (
    anime: any,
    startEpisode: number = 1,
    startStream: string | null = null,
  ) => {
    const releaseEpisode = anime?.releaseEpisode;
    if (releaseEpisode) startEpisode = releaseEpisode;
    if (!anime?.id && anime?.idMal) {
      try {
        const result = await fetchAnilist<{ Media: any }>(
          "query($idMal:Int){Media(idMal:$idMal,type:ANIME){id idMal title{english romaji} coverImage{extraLarge} episodes}}",
          { idMal: anime.idMal },
        );
        anime = result.Media;
      } catch {
        setContentError(
          "Could not match this dub release to its anime details.",
        );
        return;
      }
    }
    if (!anime?.id) {
      setContentError(
        "No confirmed anime details are available for this release.",
      );
      return;
    }
    if (!startStream && startEpisode === 1 && !releaseEpisode) {
      const progress = Math.max(
        0,
        ...accounts.libraryEntries
          .filter((entry) => sameAnime(entry.anime, anime))
          .map((entry) => entry.progress),
      );
      const history = watchHistory.find((entry) =>
        sameAnime(entry.anime, anime),
      );
      startEpisode = nextDetailEpisode(
        anime.episodes || Math.max(progress + 1, history?.episode || 1),
        progress,
        history,
        !!anime.episodes,
      );
    }
    seeds.current.set(anime.id, anime);
    if (seeds.current.size > 30)
      seeds.current.delete(seeds.current.keys().next().value as number);
    if (startStream) {
      const source: PlaybackSource = startStream.startsWith("Ani.pm")
        ? "anipm"
        : startStream.startsWith("Apex Player")
          ? "apex"
          : startStream.startsWith("ReAnime") ? "reanime" : startStream.startsWith("AnimeEmbed") ? "animeembed" : startStream.startsWith("CineLite") ? "cinelite" : "megaplay";
      setMiniPlayback(null);
      rememberPlayer(source);
      navigate(
        episodePage(
          anime.id,
          startEpisode,
          startStream.includes("Dub") ? "dub" : "sub",
          source,
        ),
      );
    } else
      navigate(
        releaseEpisode
          ? `/anime/${anime.id}?episode=${startEpisode}`
          : animePage(anime.id, startEpisode),
      );
  };

  const playEpisode = (
    episode: number,
    audio: AudioLanguage,
    source: PlaybackSource = "anipm",
  ) => {
    if (!selectedAnime || selectedAnime.id !== route.animeId) return;
    setMiniPlayback(null);
    rememberPlayer(source);
    navigate(episodePage(selectedAnime.id, episode, audio, source));
  };
  const changeEpisode = (direction: "next" | "prev") => {
    const episode = activeEpisode + (direction === "next" ? 1 : -1);
    if (episode < 1 || (direction === "next" && !canNextEpisode)) return;
    playEpisode(episode, route.audio, route.source);
  };
  const minimizePlayer = () => {
    if (
      !activePlayer ||
      activePlayer.minimized ||
      !route.play ||
      playbackSource !== "anipm" ||
      selectedAnime?.id !== route.animeId
    )
      return;
    setMiniPlayback({
      anime: selectedAnime,
      episode: activeEpisode,
      audio: route.audio,
    });
    // Replace the watch route with details so the site is immediately usable;
    // the SDK stays mounted through the mini session.
    navigate(animePage(selectedAnime.id, activeEpisode), true);
  };
  const expandMiniPlayer = () => {
    if (!miniPlayback) return;
    const { anime, episode, audio } = miniPlayback;
    setMiniPlayback(null);
    navigate(episodePage(anime.id, episode, audio, "anipm"));
  };
  const closeActivePlayer = () => {
    if (miniPlayback) {
      setMiniPlayback(null);
      return;
    }
    if (!activePlayer) return;
    closePlayer(animePage(activePlayer.anime.id, activePlayer.episode));
  };
  const changeActiveEpisode = (direction: "next" | "prev") => {
    if (!activePlayer) return;
    const episode = activePlayer.episode + (direction === "next" ? 1 : -1);
    if (episode < 1 || (direction === "next" && !playerCanNext)) return;
    if (!miniPlayback) {
      playEpisode(episode, route.audio, route.source);
      return;
    }
    const anime = miniPlayback.anime;
    setMiniPlayback((previous) =>
      previous && previous.anime.id === anime.id
        ? { ...previous, episode }
        : previous,
    );
    updateHistory(anime, episode, activePlayer.stream.name);
  };
  const handlePlayerEpisodeChange = (episode: number, lang: AudioLanguage) => {
    const anime = activePlayer?.anime;
    if (!anime || !Number.isSafeInteger(episode) || episode < 1) return;
    if (miniPlayback) {
      if (
        anime.id !== miniPlayback.anime.id ||
        (episode === miniPlayback.episode && lang === miniPlayback.audio)
      )
        return;
      setMiniPlayback((previous) =>
        previous && previous.anime.id === anime.id
          ? { ...previous, episode, audio: lang }
          : previous,
      );
      updateHistory(anime, episode, `Ani.pm (${lang === "dub" ? "Dub" : "Sub"})`);
      return;
    }
    if (episode === activeEpisode && lang === route.audio) return;
    if (selectedAnime?.id !== route.animeId) return;
    navigate(episodePage(selectedAnime.id, episode, lang, route.source));
  };

  const totalEpisodes = selectedAnime?.episodes
    ? selectedAnime.episodes
    : selectedAnime?.nextAiringEpisode?.episode
      ? selectedAnime.nextAiringEpisode.episode - 1
      : selectedAnime?.fallbackEpisodeCount || 1;

  const availableEpisodes = selectedAnime?.nextAiringEpisode?.episode
    ? selectedAnime.nextAiringEpisode.episode - 1
    : selectedAnime?.episodes;
  const canNextEpisode =
    availableEpisodes == null || activeEpisode < availableEpisodes;

  const recordProgress = (
    position: number,
    duration: number,
    episode = activeEpisode,
    anime = selectedAnime,
  ) => {
    if (!anime) return;
    setWatchHistory((previous) => {
      let changed = false;
      const next = previous.map((item) => {
        if (item.anime.id !== anime.id || item.episode !== episode) return item;
        changed = true;
        return { ...item, position, duration, timestamp: Date.now() };
      });
      if (!changed) return previous;
      return saveWatchHistory(next);
    });
  };
  useEffect(() => {
    if (
      !route.play ||
      detailLoading ||
      detailError ||
      invalidEpisode ||
      selectedAnime?.id !== route.animeId
    )
      return;
    updateHistory(selectedAnime, activeEpisode, streamName);
  }, [
    route.play,
    route.animeId,
    activeEpisode,
    streamName,
    detailLoading,
    detailError,
    invalidEpisode,
    selectedAnime?.id,
  ]);

  return (
    <div className="apex-shell">
      <RateLimitBanner />
      <FloatingNavigation
        accounts={accounts}
        onSelectAnime={onSelectMedia}
        notificationFeed={accounts.notificationFeed}
        view={view}
        hidden={navHidden}
        onView={(next) => {
          navigate(sectionPaths[next] || "/");
          setNavHidden(false);
        }}
        onSearch={() => setIsSearchExpanded(true)}
        onSettings={() => setShowAccounts(true)}
      />
      {showAccounts && (
        <AccountSettings
          accounts={accounts}
          onClose={() => setShowAccounts(false)}
        />
      )}
      {activePlayer && (
        <VideoPlayer
          anime={activePlayer.anime}
          title={getDisplayTitle(activePlayer.anime)}
          episode={activePlayer.episode}
          stream={activePlayer.stream}
          canNext={playerCanNext}
          episodeCount={playerEpisodeCount}
          watchedThrough={Math.max(
            0,
            ...accounts.libraryEntries
              .filter((entry) => sameAnime(entry.anime, activePlayer.anime))
              .map((entry) => entry.progress),
          )}
          audio={activePlayer.audio}
          onPlaybackSource={(source, audio) => {
            setMiniPlayback(null);
            navigate(
              episodePage(activePlayer.anime.id, activePlayer.episode, audio, source),
              true,
            );
          }}
          onPrevious={() => changeActiveEpisode("prev")}
          onNext={() => changeActiveEpisode("next")}
          onWatched={(episode) => void markWatched(true, episode, activePlayer.anime)}
          onCompleted={(episode) => markCompleted(episode, activePlayer.anime)}
          onEpisodeChange={handlePlayerEpisodeChange}
          onClose={closeActivePlayer}
          onMinimize={
            !activePlayer.minimized &&
            activePlayer.stream.url.startsWith("https://ani.pm/")
              ? minimizePlayer
              : undefined
          }
          onExpand={activePlayer.minimized ? expandMiniPlayer : undefined}
          minimized={activePlayer.minimized}
          resume={watchHistory.find(
            (item) =>
              item.anime.id === activePlayer.anime.id &&
              item.episode === activePlayer.episode,
          )}
          onProgress={(position, duration, episode) =>
            recordProgress(position, duration, episode, activePlayer.anime)
          }
          accounts={accounts}
        />
      )}

      {(contentError || searchError) && (
        <div
          role="alert"
          className="fixed top-4 z-[400] bg-slate-900 text-white p-4 rounded-xl"
        >
          {contentError || searchError}{" "}
          {contentError && (
            <button className="text-purple-400 underline" onClick={loadContent}>
              Retry
            </button>
          )}
        </div>
      )}
      {isSearchExpanded && (
        <div
          className="search-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Search anime"
          onKeyDown={(event) => {
            if (event.key !== "Tab") return;
            const controls = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                "input, button:not(:disabled), a[href]",
              ),
            );
            const first = controls[0],
              last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget)
              setIsSearchExpanded(false);
          }}
        >
          <div className="search-panel glass">
            <div className="search-field">
              <Search size={24} />
              <input
                autoFocus
                aria-label="Search anime titles"
                placeholder="Find your next obsession…"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              <button
                aria-label="Close search"
                onClick={() => {
                  setIsSearchExpanded(false);
                  setSearchQuery("");
                }}
              >
                <X size={23} />
              </button>
            </div>
            <div className="search-results">
              {searchResults.map((result) => (
                <button
                  className="search-result"
                  key={result.id}
                  onClick={() => {
                    onSelectMedia(result);
                    setIsSearchExpanded(false);
                    setSearchQuery("");
                  }}
                >
                  <img src={result.coverImage?.extraLarge} alt="" />
                  <span>{getDisplayTitle(result)}</span>
                </button>
              ))}
            </div>
            {!searchResults.length && (
              <p className="search-help" role="status">
                {searchError ||
                  (searchQuery.trim().length < 2
                    ? "Type at least 2 characters to search anime."
                    : searchLoading
                      ? "Searching anime…"
                      : "No matches. Try another title.")}
              </p>
            )}
          </div>
        </div>
      )}
      <main className="apex-main">
        <div
          className={
            "apex-scroll " +
            (view !== "all" && view !== "details" ? "apex-other-view" : "")
          }
        >
          {/* DUB RELEASES VIEW */}
          {view === "not-found" && (
            <section className="row-loading">
              <h1>Page not found</h1>
              <p>This link does not match a page on ApexAnimehub.</p>
              <a
                href="/"
                onClick={(event) => {
                  event.preventDefault();
                  navigate("/");
                }}
              >
                Go Home
              </a>
            </section>
          )}
          {view === "details" &&
            detailLoading &&
            selectedAnime?.id !== route.animeId && (
              <p
                className="row-loading"
                style={{ paddingTop: 130 }}
                role="status"
              >
                Loading anime details…
              </p>
            )}
          {view === "details" && detailError && (
            <section
              className="row-loading"
              style={{ paddingTop: 130 }}
              role="alert"
            >
              <h1>Could not open this anime</h1>
              <p>{detailError}</p>
              <button onClick={() => setDetailAttempt((value) => value + 1)}>
                Try again
              </button>
              <button onClick={() => back()}>Back</button>
            </section>
          )}
          {invalidEpisode && (
            <p role="alert" className="row-loading">
              This episode is outside this anime’s episode count.{" "}
              <button onClick={() => closePlayer(animePage(selectedAnime.id))}>
                Open anime details
              </button>
            </p>
          )}
          {view === "dub-releases" && (
            <DubScheduleView
              onSelectMedia={onSelectMedia}
              accounts={accounts}
            />
          )}

          {(view === "my-list" || myListVisited) && (
            <div
              className={
                "apex-keep-alive" +
                (view === "my-list" ? "" : " apex-section-hidden")
              }
            >
              <MyList
                accounts={accounts}
                onSelect={onSelectMedia}
                onConnect={() => setShowAccounts(true)}
              />
            </div>
          )}
          {(view === "discover" || discoverVisited) && (
            <div
              className={
                "apex-keep-alive" +
                (view === "discover" ? "" : " apex-section-hidden")
              }
            >
              <DiscoveryPage
                key={route.studioId || "all-studios"}
                studioId={route.studioId}
                studioName={route.studioName}
                onClearStudio={() => navigate("/discover")}
                onStudioSelect={(id, name) =>
                  navigate(
                    `/discover?studio=${id}&studioName=${encodeURIComponent(name)}`,
                  )
                }
                accounts={accounts}
                onSelect={onSelectMedia}
              />
            </div>
          )}
          {view === "details" &&
            selectedAnime?.id === route.animeId &&
            !detailError && (
              <AnimeDetails
                onStudio={(id, name) =>
                  navigate(
                    `/discover?studio=${id}&studioName=${encodeURIComponent(name)}`,
                  )
                }
                key={selectedAnime.id}
                watchOrderAnime={watchOrderAnime}
                onWatchOrderChange={setWatchOrderAnime}
                anime={selectedAnime}
                accounts={accounts}
                total={totalEpisodes}
                selected={activeEpisode}
                history={watchHistory.find(
                  (entry) => entry.anime.id === selectedAnime.id,
                )}
                onBack={() => back()}
                onSelect={onSelectMedia}
                onConnect={() => setShowAccounts(true)}
                onEpisode={(episode) =>
                  navigate(animePage(selectedAnime.id, episode), true)
                }
                onPlay={playEpisode}
              />
            )}
          {view === "all" && (
            <>
              {loading && (
                <div
                  className="row-loading"
                  style={{ paddingTop: 130 }}
                  role="status"
                >
                  Loading your next obsession…
                </div>
              )}
              {!loading && !heroSlides.length && (
                <div className="row-loading" style={{ paddingTop: 130 }}>
                  Anime discovery is unavailable. Please retry loading.
                </div>
              )}
              <HomeDashboard
                slides={heroSlides}
                rows={rows}
                history={watchHistory}
                accounts={accounts}
                onSelect={onSelectMedia}
                onWatch={(anime) => {
                  const source = preferredPlaybackSource();
                  void onSelectMedia(
                    anime,
                    1,
                    source === "apex"
                      ? "Apex Player (Sub)"
                      : source === "megaplay"
                        ? "MegaPlay (Sub)"
                        : source === "reanime" ? "ReAnime (Sub)" : source === "animeembed" ? "AnimeEmbed (Sub)" : source === "cinelite" ? "CineLite (Sub)" : "Ani.pm (Sub)",
                  );
                }}
                onResume={resumePlayback}
                onRemove={removeFromHistory}
                onCalendar={() => navigate("/calendar")}
              />
            </>
          )}
        </div>
      </main>
      {ratingPrompt.promptAnime && (
        <RatingPrompt
          anime={ratingPrompt.promptAnime}
          onRate={ratingPrompt.rateAnime}
          onClose={ratingPrompt.hidePrompt}
          onOpenDetails={() => navigate(animePage(ratingPrompt.promptAnime!.id))}
          isSubmitting={ratingPrompt.isSubmitting}
        />
      )}
      <EpisodeReminderPrompt
        alert={episodeReminders.alert}
        queueLength={episodeReminders.queueLength}
        onDismiss={() => episodeReminders.alert && episodeReminders.dismissAlert(episodeReminders.alert.key)}
        onOpen={(alert) => {
          episodeReminders.dismissAlert(alert.key);
          navigate(animePage(alert.animeId));
        }}
      />
    </div>
  );
}
