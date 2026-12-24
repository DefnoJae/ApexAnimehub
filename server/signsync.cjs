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
    ) &&
      /^\/(?:storage\/attach\/|attachments\/|releases\/)/.test(u.pathname)) ||
      ([
        "feed.animetosho.xyz",
        "feed.animetosho.org",
        "feed.animetosho.net",
      ].includes(u.hostname) &&
        /^\/(?:feed\/)?json$/.test(u.pathname)) ||
      (u.hostname === "nyaa.si" && u.pathname === "/") ||
      (u.hostname === "api.ani.zip" && u.pathname === "/mappings"))
  );
}
async function read(url, signal, redirects = 0, timeout = 6000) {
  if (!allowed(url) || redirects > 2)
    throw new Error("Unsupported subtitle host");
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
  });
  if (r.status >= 300 && r.status < 400 && r.headers.get("location"))
    return read(
      new URL(r.headers.get("location"), url).href,
      signal,
      redirects + 1,
    );
  if (!r.ok) throw new Error("Subtitle source unavailable (" + r.status + ")");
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
async function json(url, signal, redirects = 0, timeout = 6000) {
  return JSON.parse((await read(url, signal, redirects, timeout)).toString("utf8"));
}
let activeReads = 0;
const waitingReads = [];
async function boundedRead(url, signal) {
  if (activeReads >= 8)
    await new Promise((resolve) => waitingReads.push(resolve));
  activeReads++;
  try {
    return await read(url, signal, 0, 8000);
  } finally {
    activeReads--;
    waitingReads.shift()?.();
  }
}
function episodeAttachments(torrent, episode, season) {
  const files = torrent.files || [];
  const matches = (name, requireNumber) => {
    const match = name.match(
      /S(\d{1,2})[ ._-]*E(\d{1,3})(?:v\d+)?(?=[\s[._-]|$)/i,
    );
    if (match)
      return Number(match[1]) === season && Number(match[2]) === episode;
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
      out.filter((a) => a.type === "subtitle").map((a) => [a.id, a]),
    ).values(),
  ];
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
  // Stylized signs releases carry positioned dialogue lines, colour overrides,
  // and many named ASS styles; prefer those over plain-looking forced tracks.
  const ass = String(track.ass || "");
  if (!ass) return 0;
  const positioned = (ass.match(/\\(?:pos|move)\s*\(/g) || []).length;
  const colored = (ass.match(/&H[0-9A-Fa-f]{6}&/g) || []).length;
  const styles = (ass.match(/^Style:/gm) || []).length;
  return Math.min(positioned, 80) * 3 + Math.min(colored, 120) + styles * 2;
}
function englishScore(track) {
  // Sample cues spread across the whole track so title-card English at the
  // start doesn't mask non-English body text (e.g. Russian/Signs tracks).
  const step = Math.max(1, Math.floor(track.cues.length / 8));
  const sample = track.cues
    .filter((_, i) => i % step === 0)
    .map((c) => c.text)
    .join(" ");
  const asciiLetters = (sample.match(/[A-Za-z]/g) || []).length;
  const cyrillic = (sample.match(/[\u0400-\u04FF]/g) || []).length;
  const otherNonAscii = Math.max(
    0,
    (sample.match(/[^\x00-\x7F]/g) || []).length - cyrillic,
  );
  const englishWords =
    (sample.match(
      /\b(the|be|to|of|and|a|in|that|have|it|for|not|on|with|he|as|you|do|at|this|but|his|by|from|they|we|say|her|she|or|an|will|my|one|all|would|there|their|what|so|up|out|if|about|who|get|which|go|me|when|make|can|like|time|no|just|him|know|take|people|into|year|your|good|some|could|them|see|other|than|then|now|look|only|come|its|over|think|also|back|after|use|two|how|our|work|first|well|way|even|new|want|because|any|these|give|day|most|us)\b/gi,
    ) || []).length;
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
      text: c.text
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .slice(0, 1000),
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
  return result && Buffer.byteLength(result, "utf8") <= 350000
    ? result
    : undefined;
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
      // Big mixed tracks are useful as full captions too; tiny sign-only
      // tracks would only duplicate what is already displayed.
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
  for (const a of episodeAttachments(torrent, episode, season).slice(0, 8)) {
    const meta = a.info || {},
      name = String(meta.name || meta.title || ""),
      label = name || "English",
      lang = String(meta.lang || meta.language_code || meta.language || ""),
      isNonEnglish = lang && !/^(eng|en|english)$/i.test(lang);
    if (isNonEnglish && !/\benglish\b/i.test(name)) continue;
    const n = Number(a.id);
    if (!Number.isSafeInteger(n) || n <= 0) continue;
    // "Dialogue & Signs" mixes full dialogue with on-screen text; derive
    // signs-only cues from it instead of treating the whole track as signs.
    const explicit =
      !/\bdialogue\b/i.test(label) &&
      (/signs?|songs?|lyrics?|karaoke|forced/i.test(label) ||
        meta.forced === true);
    const type = String(meta.codec || meta.format || "ass").toLowerCase();
    if (!explicit && !/ass|ssa|srt|vtt|subrip|webvtt/.test(type)) continue;
    candidates.push({ a, n, label, explicit });
  }
  // Attachments are fetched in parallel: one slow download must not stall
  // the other subtitle tracks in the same release.
  const loaded = await Promise.allSettled(
    candidates.map(async ({ a, n }) => {
      const url =
        a.url ||
        "https://animetosho.org/storage/attach/" +
          n.toString(16).padStart(8, "0") +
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
              : "Unverified captions") +
          " · " +
          (prefix || "") +
          title,
        cues: item.cues,
        ass: item.ass,
      });
    }
    if (out.length >= 4) break;
  }
  if (out.some((track) => track.ass)) {
    const fonts = await releaseFonts(torrent, signal);
    if (fonts.length) out[0].fonts = fonts;
  }
  return out;
}
function decodeXml(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, n) => {
      const code =
        n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n);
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
      item.match(/<guid\b[^>]*>https:\/\/nyaa\.si\/view\/(\d+)<\/guid>/i)?.[1] ||
        0,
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
      if (!words.every((word) => haystack.split(" ").includes(word)))
        return false;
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
  // Cloudflare egress to nyaa.si is often rate-limited (429); AnimeTosho's
  // feed search indexes the same Nyaa torrents and their info hashes.
  const query =
    title +
    " S" +
    String(season).padStart(2, "0") +
    "E" +
    String(episode).padStart(2, "0");
  let lastError;
  for (const host of ["feed.animetosho.net", "feed.animetosho.xyz"]) {
    try {
      const feed = await json(
        "https://" + host + "/feed/json?q=" + encodeURIComponent(query),
        signal,
        0,
        14000,
      );
      if (!Array.isArray(feed)) continue;
      const aid = Number(feed.find((entry) => entry.anidb_aid)?.anidb_aid);
      return {
        aid: Number.isSafeInteger(aid) && aid > 0 ? aid : 0,
        rows: feed.map((entry) => ({
          id: Number(entry.nyaa_id),
          hash: String(entry.info_hash || "").toLowerCase(),
          title: String(entry.title || ""),
        })),
      };
    } catch (err) {
      lastError = err;
      if (signal.aborted) break;
    }
  }
  throw lastError || new Error("AnimeTosho feed search unavailable");
}
async function nyaaTracks(title, episode, season, signal, onAid) {
  if (!title) return [];
  let rows = [];
  try {
    const xml = (
      await read(
        "https://nyaa.si/?page=rss&c=1_2&f=0&q=" + encodeURIComponent(title),
        signal,
      )
    ).toString("utf8");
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
      if (!String(err).includes("(404)"))
        console.error("SignSync AnimeTosho search failed", String(err));
    }
  }
  rows = selectRows(rows, title, episode);
  const results = await Promise.allSettled(
    rows.map(async (row) => {
      const detail = await json(
        "https://feed.animetosho.xyz/json?show=torrent&nyaa_id=" + row.id,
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
  return results.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [],
  );
}
async function releaseFonts(torrent, signal) {
  const files = [
    ...(torrent.attachments || []),
    ...(torrent.files || []).flatMap((file) => file.attachments || []),
  ];
  const fonts = [];
  let size = 0;
  for (const attachment of files.filter((a) => a.type === "font").slice(0, 6)) {
    if (!attachment.url) continue;
    try {
      const bytes = await boundedRead(attachment.url, signal);
      if (bytes.length > 250000 || size + bytes.length > 700000) continue;
      const magic = bytes.subarray(0, 4).toString("hex");
      if (
        !["00010000", "4f54544f", "774f4646", "774f4632", "74746366"].includes(
          magic,
        )
      )
        continue;
      size += bytes.length;
      fonts.push("data:font/ttf;base64," + bytes.toString("base64"));
    } catch {}
  }
  return fonts;
}
async function search(id, episode, preferredTitle) {
  const clientTitle =
      typeof preferredTitle === "string"
        ? preferredTitle.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200)
        : "",
    key = id + ":" + episode + ":" + clientTitle.toLowerCase(),
    saved = cache.get(key);
  if (saved && Date.now() - saved.at < 300000) return saved.value;
  if (pending.has(key)) return pending.get(key);
  const work = (async () => {
    const signal = AbortSignal.timeout(25000);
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
      if (!String(err).includes("(404)"))
        console.error("SignSync ani.zip lookup failed", id, String(err));
      if (signal.aborted) throw err;
      if (!clientTitle) throw err;
    }
    const info = mapping?.episodes?.[String(episode)],
      season = Number(info?.seasonNumber) || 1;
    let eid = Number(info?.anidbEid);
    let title =
      clientTitle ||
      String(
        mapping?.titles?.en ||
          mapping?.titles?.["x-jat"] ||
          mapping?.titles?.ja ||
          "",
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
              byAid.titles?.en ||
                byAid.titles?.["x-jat"] ||
                byAid.titles?.ja ||
                "",
            ).trim();
        }
      } catch (err) {
        if (!String(err).includes("(404)"))
          console.error("SignSync AniDB lookup failed", id, aid, String(err));
      }
    }
    const tracks = [];
    let reached = Boolean(mapping);
    if (Number.isSafeInteger(eid) && eid > 0) {
      for (const host of ["feed.animetosho.xyz", "feed.animetosho.org"]) {
        try {
          const feed = await json(
            "https://" +
              host +
              (host.endsWith(".xyz") ? "/feed/json" : "/json") +
              "?eid=" +
              eid,
            signal,
          );
          if (!Array.isArray(feed))
            throw new Error("Invalid subtitle response");
          reached = true;
          const entries = feed
            .filter(
              (e) =>
                Number(e.anidb_eid) === eid &&
                (!e.status ||
                  e.status === "complete" ||
                  e.status === "unknown"),
            )
            .sort(
              (a, b) =>
                Number(/dual|dub|multi.?audio/i.test(b.title || "")) -
                Number(/dual|dub|multi.?audio/i.test(a.title || "")),
            )
            .slice(0, 6);
          // Keep scanning releases: users want alternatives in the source
          // dropdown, not just the first release that happens to have a track.
          for (
            let offset = 0;
            offset < entries.length && tracks.length < 8;
            offset += 3
          ) {
            const results = await Promise.allSettled(
              entries.slice(offset, offset + 3).map(async (entry) => {
                if (!Number.isSafeInteger(Number(entry.id))) return [];
                const torrent = await json(
                  "https://" + host + "/json?show=torrent&id=" + entry.id,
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
          if (tracks.length) break;
        } catch {
          if (signal.aborted) break;
        }
      }
    }
    if (!tracks.length && title) {
      try {
        const fallback = await nyaaTracks(
          title,
          episode,
          season,
          signal,
          (found) => aidCache.set(id, found),
        );
        reached = true;
        tracks.push(...fallback);
      } catch (err) {
        console.error("SignSync Nyaa fallback failed", id, episode, String(err));
        /* Nyaa is a fallback; keep the AniDB result if it worked. */
      }
    }
    const hasMapping = Number.isSafeInteger(eid) && eid > 0;
    if (!tracks.length && !hasMapping && !title)
      return {
        fonts: [],
        tracks: [],
        message: "No episode mapping is available for subtitle search.",
      };
    if (!reached)
      throw new Error(
        "Subtitle sources are unavailable. Please try again later.",
      );
    if (!tracks.length)
      return {
        fonts: [],
        tracks: [],
        message: "No readable English subtitle track was found for this episode.",
      };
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
    const deduped = [
      ...new Map(tracks.map((track) => [track.id, track])).values(),
    ];
    // Prefer explicit signs-only / forced / signs & songs tracks, favouring
    // richly styled ASS signs (colours, positions) over plain forced text,
    // then derived signs, then full captions; within a tier prefer real English.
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
      message: deduped.some((track) => track.kind === "signs")
        ? "Timing is unverified. Adjust it to match this video."
        : deduped.length
          ? "Unverified captions may contain dialogue. Adjust the timing to match this video."
          : "No readable English subtitle track was found for this episode.",
    };
    if (cache.size >= 50) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
  })().finally(() => pending.delete(key));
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
    res.end(JSON.stringify(await search(id, episode, title)));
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

