// SignSync adapts SeaSubs' episode matching, bounded XZ reader and signs extraction.
const { timingCues, deriveSignsSongsAss } = require("./signsync-text.cjs");
const cache = new Map(),
  pending = new Map(),
  aidCache = new Map();
// AniZip occasionally lacks an AniDB ID for brand-new seasons even though
// AnimeTosho indexes them; these are verified AniDB anime IDs.
const ANIDB_AIDS = { 207329: 19881 };
const LIMIT = 2 * 1024 * 1024;
function allowed(raw) {
  const u = new URL(raw);
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    ((["animetosho.org", "animetosho.net", "storage.animetosho.net"].includes(
      u.hostname,
    ) && /^\/(?:storage\/attach\/|attachments\/|releases\/)/.test(u.pathname)) ||
      ([
        "feed.animetosho.xyz",
        "feed.animetosho.org",
        "feed.animetosho.net",
      ].includes(u.hostname) && /^\/(?:feed\/)?json$/.test(u.pathname)) ||
      (u.hostname === "nyaa.si" && u.pathname === "/") ||
      (u.hostname === "api.ani.zip" && u.pathname === "/mappings"))
  );
}
const failuresBySignal = new WeakMap();
const DONE = Symbol("source settled");
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function recordFailure(signal, err) {
  const list = signal && failuresBySignal.get(signal);
  if (list) list.push(String(err));
}
async function read(url, signal, redirects = 0, timeout = 5000, attempt = 0) {
  if (!allowed(url) || redirects > 2)
    throw new Error("Unsupported subtitle host");
  // Use a cancellable timer instead of AbortSignal.timeout so no timer keeps
  // the Workers request alive after the fetch finishes.
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Source timeout")), timeout);
  let r;
  try {
    r = await fetch(url, {
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (err) {
    if (attempt === 0 && !signal.aborted) {
      await pause(40);
      return read(url, signal, redirects, timeout, 1);
    }
    if (controller.signal.reason !== DONE)
      recordFailure(
        signal,
        controller.signal.aborted && !signal.aborted
          ? new Error("Source timeout")
          : err,
      );
    throw err;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
  if (r.status >= 300 && r.status < 400 && r.headers.get("location"))
    return read(
      new URL(r.headers.get("location"), url).href,
      signal,
      redirects + 1,
      timeout,
      attempt,
    );
  if (RETRYABLE.has(r.status) && attempt === 0 && !signal.aborted) {
    await r.body?.cancel?.().catch(() => {});
    await pause(40);
    return read(url, signal, redirects, timeout, 1);
  }
  if (!r.ok) {
    const err = new Error("Subtitle source unavailable (" + r.status + ")");
    if (RETRYABLE.has(r.status)) recordFailure(signal, err);
    throw err;
  }
  if (Number(r.headers.get("content-length")) > LIMIT)
    throw new Error("Subtitle file too large");
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > LIMIT) {
      await r.body.cancel?.().catch(() => {});
      throw new Error("Subtitle file too large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function json(url, signal, redirects = 0, timeout = 5000) {
  return JSON.parse((await read(url, signal, redirects, timeout)).toString("utf8"));
}
// Try equivalent hosts in parallel and use the first valid answer; a hung
// mirror never delays the result and all temporary failures are recorded.
async function jsonFirst(urls, signal, timeout = 5000) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  if (signal.aborted) controller.abort(signal.reason);
  else signal.addEventListener("abort", onAbort, { once: true });
  const failures = [];
  const tasks = urls.map(async (url) => {
    try {
      const value = await json(url, controller.signal, 0, timeout);
      controller.abort(DONE);
      return value;
    } catch (err) {
      failures.push(err);
      throw err;
    }
  });
  try {
    return await Promise.any(tasks);
  } catch {
    throw (
      failures.find((err) =>
        [...RETRYABLE].some((code) => String(err).includes("(" + code + ")")),
      ) ||
      failures[0] ||
      new Error("Subtitle source unavailable")
    );
  } finally {
    controller.abort(DONE);
    signal.removeEventListener("abort", onAbort);
  }
}
let activeReads = 0;
const waitingReads = [];
async function boundedRead(url, signal) {
  if (activeReads >= 4)
    await new Promise((resolve) => waitingReads.push(resolve));
  activeReads++;
  try {
    return await read(url, signal, 0, 6000);
  } finally {
    activeReads--;
    waitingReads.shift()?.();
  }
}
// SeaSubs' matchesRelease / collectSubtitleAttachments: reject releases whose
// explicit season or episode does not match, and only keep per-file subtitles
// whose file name agrees with the requested episode.
function matchesRelease(value, season, episode) {
  const match = String(value || "").match(
    /(?:^|[^a-z0-9])S(\d{1,2})[ ._-]*E(\d{1,3}(?:\.\d+)?)(?=[ ._[\]-]|$)/i,
  );
  if (!match) return true;
  const range = String(value || "")
    .slice(match.index || 0)
    .match(/S\d{1,2}[ ._-]*E\d{1,3}\s*[-~]\s*E?(\d{1,3})/i);
  return (
    Number(match[1]) === season &&
    (range
      ? episode >= Number(match[2]) && episode <= Number(range[1])
      : Number(match[2]) === episode)
  );
}
function episodeAttachments(torrent, episode, season) {
  const release = String(torrent?.title || torrent?.torrent_name || "");
  if (!matchesRelease(release, season, episode)) return [];
  const files = torrent.files || [];
  const matches = (name, requireNumber) => {
    const match = name.match(
      /(?:^|[^a-z0-9])S(\d{1,2})[ ._-]*E(\d{1,3})(?:v\d+)?(?=[ ._[\]-]|$)/i,
    );
    if (match) return Number(match[1]) === season && Number(match[2]) === episode;
    const ep = name.match(
      /(?:[ _]-[ _]|\bEpisode\s+|\bE)(\d{1,3})(?:v\d+)?(?=[\s[._-]|$)/i,
    );
    return ep ? Number(ep[1]) === episode : !requireNumber;
  };
  if (
    files.length === 1 &&
    !matches(String(files[0].filename || files[0].name || ""), false)
  )
    return [];
  const out = files.length <= 1 ? [...(torrent.attachments || [])] : [];
  for (const file of files)
    if (matches(String(file.filename || file.name || ""), files.length > 1))
      out.push(...(file.attachments || []));
  return [
    ...new Map(
      out.filter((a) => a.type === "subtitle").map((a) => [String(a.id || a.url), a]),
    ).values(),
  ];
}
function animeToshoScore(name, release) {
  const text = (name + " " + release).toLowerCase();
  let score = 0;
  if (/\bsigns?\b|\bsongs?\b|\bforced\b|foreign.?parts/i.test(name)) score += 1000;
  if (/\beng(?:lish)?\b/.test(text)) score += 200;
  if (/sdh|hearing[ ._-]*impaired|closed[ ._-]*captions?|\bcc\b/.test(text)) score -= 200;
  return score;
}
function signsPriority(track) {
  if (track.kind !== "signs") return 0;
  if (track.label.startsWith("Signs & Songs (extracted)")) return 1;
  return /\bforced\b|signs?\s*only|signs?\s*(?:&|\+|and)\s*songs?|lyrics?|karaoke/i.test(
    track.label,
  )
    ? 2
    : 1;
}
function stylingScore(track) {
  const ass = String(track.ass || "");
  if (!ass) return 0;
  const positioned = (ass.match(/\\(?:pos|move)\s*\(/g) || []).length;
  const colored = (ass.match(/&H[0-9A-Fa-f]{6}&/g) || []).length;
  const styles = (ass.match(/^Style:/gm) || []).length;
  return Math.min(positioned, 80) * 3 + Math.min(colored, 120) + styles * 2;
}
function englishScore(track) {
  const step = Math.max(1, Math.floor(track.cues.length / 8));
  const sample = track.cues
    .filter((_, i) => i % step === 0)
    .map((c) => c.text)
    .join(" ");
  const asciiLetters = (sample.match(/[A-Za-z]/g) || []).length;
  const cyrillic = (sample.match(/[\u0400-\u04FF]/g) || []).length;
  const otherNonAscii = Math.max(0, (sample.match(/[^\x00-\x7F]/g) || []).length - cyrillic);
  const englishWords =
    (sample.match(/\b(the|be|to|of|and|a|in|that|have|it|for|not|on|with|he|as|you|do|at|this|but|his|by|from|they|we|say|her|she|or|an|will|my|one|all|would|there|their|what|so|up|out|if|about|who|get|which|go|me|when|make|can|like|time|no|just|him|know|take|people|into|year|your|good|some|could|them|see|other|than|then|now|look|only|come|its|over|think|also|back|after|use|two|how|our|work|first|well|way|even|new|want|because|any|these|give|day|most|us)\b/gi) ||
    []).length;
  return asciiLetters - cyrillic * 3 - otherNonAscii * 2 + englishWords * 5;
}
function makeCues(content, explicitSigns = false) {
  const ass = /\[Events\]/i.test(content);
  const derived = ass ? deriveSignsSongsAss(content) : null;
  const text = explicitSigns ? content : derived?.count ? derived.content : "";
  return timingCues(text)
    .slice(0, 3000)
    .map((c) => ({
      start: c.start,
      end: c.end,
      text: c.text.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&"),
    }))
    .filter(
      (c) =>
        Number.isFinite(c.start) &&
        c.start >= 0 &&
        Number.isFinite(c.end) &&
        c.end > c.start &&
        c.end - c.start <= 180 &&
        c.text.trim(),
    );
}
function styledAss(content, explicitSigns = false) {
  if (!/\[Events\]/i.test(content)) return undefined;
  const derived = deriveSignsSongsAss(content);
  const result = explicitSigns ? content : derived.count ? derived.content : "";
  return result && Buffer.byteLength(result, "utf8") <= 350000 ? result : undefined;
}
function classify(content, explicitSigns) {
  const ass = /\[Events\]/i.test(content);
  const derived = ass ? deriveSignsSongsAss(content) : null;
  const out = [];
  if (explicitSigns) {
    const cues = makeCues(content, true);
    if (cues.length)
      out.push({ suffix: "", kind: "signs", cues, ass: styledAss(content, true) });
    return out;
  }
  if (derived?.count) {
    const cues = makeCues(content, false);
    if (cues.length) {
      out.push({ suffix: "", kind: "signs", cues, ass: styledAss(content, false) });
      const full = makeCues(content, true);
      if (full.length >= 5 && full.length > cues.length)
        out.push({
          suffix: "-captions",
          kind: "unverified",
          cues: full,
          ass: styledAss(content, true),
        });
      return out;
    }
  }
  const cues = makeCues(content, true);
  if (cues.length)
    out.push({
      suffix: "",
      kind: "unverified",
      cues,
      ass: styledAss(content, true),
    });
  return out;
}
async function torrentTracks(torrent, episode, season, signal, release, prefix) {
  const candidates = [];
  for (const a of episodeAttachments(torrent, episode, season)) {
    const meta = a.info || {},
      name = String(meta.name || meta.title || ""),
      label = name || "English",
      lang = String(meta.lang || meta.language_code || meta.language || ""),
      isNonEnglish = lang && !/^(eng|en|english)$/i.test(lang);
    if (isNonEnglish && !/\benglish\b/i.test(name)) continue;
    const n = Number(a.id);
    if (!Number.isSafeInteger(n) || n <= 0) continue;
    const explicit =
      !/\bdialogue\b/i.test(label) &&
      (/signs?|songs?|lyrics?|karaoke|forced/i.test(label) || meta.forced === true);
    const type = String(meta.codec || meta.format || "ass").toLowerCase();
    if (!explicit && !/ass|ssa|srt|vtt|subrip|webvtt/.test(type)) continue;
    candidates.push({
      a,
      n,
      label,
      explicit,
      score: animeToshoScore(label, String(release || "")) + (meta.forced ? 1200 : 0),
    });
  }
  // SeaSubs' direct score puts Signs & Songs / forced tracks first, so XZ
  // decompression is spent on the tracks users actually want.
  candidates.sort((x, y) => y.score - x.score);
  // Attachments are fetched in parallel with a bounded concurrency: one slow
  // download must not stall the other subtitle tracks in the same release.
  const loaded = await Promise.allSettled(
    candidates.slice(0, 5).map(async ({ a, n }) => {
      const url =
        a.url ||
        "https://animetosho.org/storage/attach/" +
          ("00000000" + n.toString(16)).slice(-8) +
          "/subtitle.ass.xz";
      const bytes = await boundedRead(url, signal);
      return bytes.subarray(0, 6).toString("hex") === "fd377a585a00"
        ? require("./seasubs-xz.cjs").decode(bytes)
        : bytes.toString("utf8");
    }),
  );
  const out = [];
  for (let i = 0; i < loaded.length; i++) {
    if (loaded[i].status !== "fulfilled") continue;
    const { n, label, explicit } = candidates[i];
    for (const item of classify(loaded[i].value, explicit)) {
      const title = String(release || "Subtitle release").slice(0, 180);
      out.push({
        id: String(n) + item.suffix,
        kind: item.kind,
        label:
          (explicit
            ? label
            : item.kind === "signs"
              ? "Signs & Songs (extracted)"
              : "Unverified captions") + " · " + (prefix || "") + title,
        cues: item.cues,
        ass: item.ass,
      });
    }
    if (out.length >= 4) break;
  }
  if (out.some((track) => track.ass)) {
    const fonts = releaseFonts(torrent);
    if (fonts.length) out[0].fonts = fonts;
  }
  return out;
}
function decodeXml(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, n) => {
      const code = n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
function matchesEpisode(name, episode) {
  const seasonEpisode = name.match(
    /\bS(\d{1,2})[ ._-]*E(\d{1,3})(?:\s*[-~]\s*E?(\d{1,3}))?(?=[\s[._(-]|$)/i,
  );
  const range =
    seasonEpisode ||
    name.match(
      /(?:[ _]-[ _]|\bEpisode\s+|\bE)(\d{1,3})(?:\s*[-~]\s*(\d{1,3}))?(?=[\s[._(]|$)/i,
    );
  if (!range) return true;
  const first = Number(seasonEpisode ? range[2] : range[1]);
  const last = Number((seasonEpisode ? range[3] : range[2]) || first);
  return episode >= first && episode <= last;
}
function parseNyaaRss(xml, episode) {
  if (xml.length > 1000000 || !/<rss\b/i.test(xml)) return [];
  const out = [],
    seen = new Set();
  for (const item of xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || []) {
    const title = decodeXml(
      item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "",
    );
    const id = Number(
      item.match(/<guid\b[^>]*>https:\/\/nyaa\.si\/view\/(\d+)<\/guid>/i)?.[1] || 0,
    );
    const hash =
      item
        .match(/<nyaa:infoHash>([0-9a-f]{40})<\/nyaa:infoHash>/i)?.[1]
        ?.toLowerCase() || "";
    if (!id || !hash || !title || seen.has(id)) continue;
    if (!matchesEpisode(title, episode)) continue;
    seen.add(id);
    out.push({ id, title, hash });
  }
  return out;
}
function selectRows(rows, title, episode) {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 2);
  const seen = new Set();
  return rows
    .filter((row) => {
      if (
        !Number.isSafeInteger(row.id) ||
        !row.hash ||
        !row.title ||
        !matchesEpisode(row.title, episode) ||
        seen.has(row.id)
      )
        return false;
      const haystack = row.title.toLowerCase().replace(/[^a-z0-9]+/g, " ");
      if (!words.every((word) => haystack.split(" ").includes(word))) return false;
      seen.add(row.id);
      return true;
    })
    .sort(
      (a, b) =>
        Number(/dual|multi.?audio|signs|songs/i.test(b.title)) -
        Number(/dual|multi.?audio|signs|songs/i.test(a.title)),
    )
    .slice(0, 5);
}
async function feedSearchRows(title, episode, season, signal) {
  const query =
    title +
    " S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0");
  const feed = await jsonFirst(
    ["feed.animetosho.net", "feed.animetosho.xyz"].map(
      (host) => "https://" + host + "/feed/json?q=" + encodeURIComponent(query),
    ),
    signal,
    6000,
  );
  if (!Array.isArray(feed)) throw new Error("Invalid subtitle response");
  const aid = Number(feed.find((entry) => entry.anidb_aid)?.anidb_aid);
  return {
    aid: Number.isSafeInteger(aid) && aid > 0 ? aid : 0,
    rows: feed.map((entry) => ({
      id: Number(entry.nyaa_id),
      hash: String(entry.info_hash || "").toLowerCase(),
      title: String(entry.title || ""),
    })),
  };
}
async function nyaaTracks(title, episode, season, signal, onAid) {
  if (!title) return [];
  let rows = [];
  try {
    const xml = (await read(
      "https://nyaa.si/?page=rss&c=1_2&f=0&q=" + encodeURIComponent(title),
      signal,
    )).toString("utf8");
    rows = parseNyaaRss(xml, episode);
  } catch (err) {
    console.error("SignSync Nyaa RSS failed", String(err));
  }
  if (!rows.length) {
    try {
      const found = await feedSearchRows(title, episode, season, signal);
      rows = found.rows;
      if (found.aid) onAid?.(found.aid);
    } catch (err) {
      if (!String(err).includes("(404)")) console.error("SignSync AnimeTosho search failed", String(err));
    }
  }
  rows = selectRows(rows, title, episode);
  const results = await Promise.allSettled(
    rows.map(async (row) => {
      const detail = await jsonFirst(
        ["feed.animetosho.net", "feed.animetosho.xyz"].map(
          (host) =>
            "https://" + host + "/json?show=torrent&nyaa_id=" + row.id,
        ),
        signal,
      );
      if (Number(detail?.nyaa_id) !== row.id) return [];
      if (String(detail?.info_hash || "").toLowerCase() !== row.hash) return [];
      return torrentTracks(
        detail,
        episode,
        season,
        signal,
        row.title,
        "Nyaa · ",
      );
    }),
  );
  return results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
}
const fontCache = new Map();
let warmingFonts = 0;
function fontUrls(torrent) {
  const files = [
    ...(torrent.attachments || []),
    ...(torrent.files || []).flatMap((file) => file.attachments || []),
  ];
  return files
    .filter((a) => a.type === "font" && a.url && allowed(a.url))
    .map((a) => a.url)
    .slice(0, 6);
}
// Font downloads are strictly best-effort and never awaited by a search:
// subtitle tracks are returned immediately, and cached fonts are attached to
// later requests for the same release.
function warmFont(url) {
  if (fontCache.has(url) || warmingFonts >= 3) return;
  warmingFonts++;
  void (async () => {
    const r = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok || Number(r.headers.get("content-length")) > 250000) return;
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 250000) return;
    const magic = bytes.subarray(0, 4).toString("hex");
    if (
      !["00010000", "4f54544f", "774f4646", "774f4632", "74746366"].includes(magic)
    )
      return;
    if (fontCache.size >= 16) fontCache.delete(fontCache.keys().next().value);
    fontCache.set(url, "data:font/ttf;base64," + bytes.toString("base64"));
  })()
    .catch(() => {})
    .finally(() => {
      warmingFonts--;
    });
}
function releaseFonts(torrent) {
  const fonts = [];
  let size = 0;
  for (const url of fontUrls(torrent)) {
    const font = fontCache.get(url);
    if (font && size + font.length <= 700000) {
      fonts.push(font);
      size += font.length;
    } else if (!font) warmFont(url);
  }
  return fonts;
}
// Fix: always attempt Nyaa fallback when no tracks found, regardless of reached state
async function search(id, episode, preferredTitle) {
  const clientTitle =
    typeof preferredTitle === "string"
      ? preferredTitle.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200)
      : "",
    key = id + ":" + episode + ":" + clientTitle.toLowerCase(),
    saved = cache.get(key);
  // If cache hit within 5 minutes AND the cached result has tracks, return it
  if (saved && Date.now() - saved.at < 300000 && saved.value.tracks.length > 0)
    return saved.value;
  if (pending.has(key)) return pending.get(key);
  const controller = new AbortController();
  const signal = controller.signal;
  const searchTimer = setTimeout(
    () => controller.abort(new Error("Search timed out")),
    12000,
  );
  const work = (async () => {
    const failures = [];
    failuresBySignal.set(signal, failures);
    let mapping = null;
    try {
      const found = await json(
        "https://api.ani.zip/mappings?anilist_id=" + id,
        signal,
      );
      if (Number(found?.mappings?.anilist_id) !== id) {
        if (!clientTitle) throw new Error("Anime identity could not be verified");
      } else mapping = found;
    } catch (err) {
      if (!String(err).includes("(404)")) console.error("SignSync ani.zip lookup failed", id, String(err));
      if (signal.aborted) throw err;
    }
    const info = mapping?.episodes?.[String(episode)],
      season = Number(info?.seasonNumber) || 1;
    let eid = Number(info?.anidbEid);
    let title =
      clientTitle ||
      String(
        mapping?.titles?.en || mapping?.titles?.["x-jat"] || mapping?.titles?.ja || "",
      ).trim();
    const mappedAid = Number(mapping?.mappings?.anidb_id);
    const aid =
      (Number.isSafeInteger(mappedAid) && mappedAid > 0 ? mappedAid : 0) ||
      aidCache.get(id) ||
      ANIDB_AIDS[id] ||
      0;
    if (aid > 0 && !eid) {
      try {
        const byAid = await json(
          "https://api.ani.zip/mappings?anidb_id=" + aid,
          signal,
        );
        if (Number(byAid?.mappings?.anidb_id) === aid) {
          const byAidEp = byAid.episodes?.[String(episode)];
          eid = Number(byAidEp?.anidbEid);
          if (!title)
            title = String(
              byAid.titles?.en || byAid.titles?.["x-jat"] || byAid.titles?.ja || "",
            ).trim();
        }
      } catch (err) {
        if (!String(err).includes("(404)")) console.error("SignSync AniDB lookup failed", id, aid, String(err));
      }
    }
    const tracks = [];
    let reached = Boolean(mapping);
    // Always try AniDB episode mapping sources first
    if (Number.isSafeInteger(eid) && eid > 0) {
      try {
        const feed = await jsonFirst(
          ["feed.animetosho.net", "feed.animetosho.xyz"].map(
            (host) =>
              "https://" +
              host +
              (host.endsWith(".xyz") ? "/feed/json" : "/json") +
              "?eid=" +
              eid,
          ),
          signal,
        );
        if (!Array.isArray(feed)) throw new Error("Invalid subtitle response");
        reached = true;
        const entries = feed
          .filter(
            (e) =>
              Number(e.anidb_eid) === eid &&
              (!e.status || e.status === "complete" || e.status === "unknown"),
          )
          .sort(
            (a, b) =>
              Number(/dual|dub|multi.?audio/i.test(b.title || "")) -
              Number(/dual|dub|multi.?audio/i.test(a.title || "")),
          )
          .slice(0, 6);
        // Keep scanning releases for alternative sources, but bound the work
        // so slow or malformed releases cannot exhaust the Worker's CPU budget.
        for (let offset = 0; offset < entries.length && tracks.length < 4; offset += 2) {
          const results = await Promise.allSettled(
            entries.slice(offset, offset + 2).map(async (entry) => {
              if (!Number.isSafeInteger(Number(entry.id))) return [];
              const torrent = await jsonFirst(
                ["feed.animetosho.net", "feed.animetosho.xyz"].map(
                  (host) =>
                    "https://" + host + "/json?show=torrent&id=" + entry.id,
                ),
                signal,
              );
              return torrentTracks(
                torrent,
                episode,
                season,
                signal,
                entry.title,
                "",
              );
            }),
          );
          for (const result of results)
            if (result.status === "fulfilled") tracks.push(...result.value);
          if (tracks.length >= 4) break;
        }
      } catch {
        if (signal.aborted) throw new Error("Search timed out");
      }
    }
    // Always attempt Nyaa fallback when no tracks found, regardless of reached state
    if (!tracks.length && title) {
      try {
        const fallback = await nyaaTracks(title, episode, season, signal, (found) => aidCache.set(id, found));
        tracks.push(...fallback);
      } catch (err) {
        console.error("SignSync Nyaa fallback failed", id, episode, String(err));
      }
    }
    if (!tracks.length) {
      if (failures.length)
        return {
          fonts: [],
          tracks: [],
          unavailable: true,
          message:
            "Subtitle sources are temporarily unavailable. Please try again shortly.",
        };
      const hasMapping = Number.isSafeInteger(eid) && eid > 0;
      return {
        fonts: [],
        tracks: [],
        message: !hasMapping && !title
          ? "No episode mapping is available for subtitle search."
          : "No readable English subtitle track was found for this episode. Try regenerating.",
      };
    }
    const fonts = [];
    let fontBytes = 0;
    for (const track of tracks) {
      for (const font of track.fonts || []) {
        if (!fonts.includes(font) && fontBytes + font.length <= 1000000) {
          fonts.push(font);
          fontBytes += font.length;
        }
      }
      delete track.fonts;
    }
    const deduped = [...new Map(tracks.map((track) => [track.id, track])).values()];
    // Prefer explicit signs-only / forced / signs & songs tracks, favouring
    // richly styled ASS signs (colours, positions) over plain forced text, then derived signs, then full captions; within a tier prefer real English.
    deduped.sort(
      (a, b) =>
        signsPriority(b) - signsPriority(a) ||
        stylingScore(b) - stylingScore(a) ||
        Number(b.kind === "signs") - Number(a.kind === "signs") ||
        englishScore(b) - englishScore(a),
    );
    const value = {
      fonts,
      tracks: deduped.slice(0, 8),
      message:
        deduped.some((track) => track.kind === "signs")
          ? "Timing is unverified. Adjust it to match this video."
          : deduped.length
            ? "Unverified captions may contain dialogue. Adjust the timing to match this video."
            : "No readable English subtitle track was found for this episode.",
    };
    if (cache.size >= 50) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => {
    clearTimeout(searchTimer);
    pending.delete(key);
  });
  pending.set(key, work);
  return work;
}
async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }
  const u = new URL(req.url, "http://localhost"),
    id = Number(u.searchParams.get("id")),
    episode = Number(u.searchParams.get("episode")),
    title = u.searchParams.get("title") || "";
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !Number.isSafeInteger(episode) ||
    episode < 1 ||
    episode > 10000
  ) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: "Invalid anime or episode" }));
    return;
  }
  try {
    const result = await search(id, episode, title);
    if (result.unavailable) res.statusCode = 503;
    res.end(JSON.stringify(result));
  } catch (err) {
    console.error("SignSync search failed", id, episode, String(err));
    res.statusCode = 502;
    res.end(
      JSON.stringify({
        error: "Subtitle search is unavailable. Please try again later.",
      }),
    );
  }
}
module.exports = {
  handler,
  search,
  makeCues,
  styledAss,
  episodeAttachments,
  allowed,
  englishScore,
};