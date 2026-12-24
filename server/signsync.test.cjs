const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  makeCues,
  styledAss,
  episodeAttachments,
  allowed,
  handler,
  search,
  englishScore,
} = require("./signsync.cjs");
const ass =
  "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\nDialogue: 0,0:00:14.00,0:00:16.00,Default,,0,0,0,,Ordinary dialogue\nDialogue: 0,0:00:17.00,0:00:19.00,Signs,,0,0,0,,{\\p1}m 0 0 l 2 2";
test("SeaSubs extraction keeps signs, excludes dialogue and drawings, and emits safe text", () => {
  assert.deepEqual(makeCues(ass), [
    { start: 10, end: 13, text: "A street sign" },
  ]);
  assert.deepEqual(
    makeCues("WEBVTT\n\n00:00:10.000 --> 00:00:13.000\n<b>Title</b>", true),
    [{ start: 10, end: 13, text: "Title" }],
  );
  assert.equal(
    makeCues("WEBVTT\n\n00:00:10.000 --> 00:00:13.000\nDialogue").length,
    0,
  );
});
test("episode identity and outbound host checks exclude unrelated files and addresses", () => {
  const a = { id: 1, type: "subtitle" };
  assert.equal(
    episodeAttachments(
      { files: [{ filename: "Show S02E04.mkv", attachments: [a] }] },
      4,
      1,
    ).length,
    0,
  );
  assert.deepEqual(
    episodeAttachments(
      {
        files: [
          { filename: "Show - 04.mkv", attachments: [a] },
          { filename: "Show - 05.mkv", attachments: [{ ...a, id: 2 }] },
        ],
      },
      4,
      1,
    ),
    [a],
  );
  for (const url of [
    "http://127.0.0.1/attachments/a",
    "https://storage.animetosho.net.evil.com/attachments/a",
    "https://storage.animetosho.net:8080/attachments/a",
    "https://user:pass@storage.animetosho.net/attachments/a",
  ])
    assert.equal(allowed(url), false);
  assert.equal(
    allowed("https://storage.animetosho.net/attachments/001/a.xz"),
    true,
  );
});
test("search reuses exact episode results and decodes styled signs without exposing download URLs", async () => {
  const before = global.fetch;
  let calls = 0;
  global.fetch = async (raw) => {
    calls++;
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987654 },
        episodes: { 4: { anidbEid: 42, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        {
          id: 7,
          anidb_eid: 42,
          status: "complete",
          title: "Show S01E04 Dual Audio",
        },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Show S01E04.mkv",
            attachments: [
              {
                id: 8,
                type: "subtitle",
                info: { language_code: "eng", format: "ASS", name: "English" },
                url: "https://storage.animetosho.net/attachments/001/a.ass",
              },
            ],
          },
        ],
      });
    return new Response(ass);
  };
  try {
    const result = await search(987654, 4);
    assert.equal(result.tracks[0].cues.length, 1);
    assert.match(result.tracks[0].ass, /\\pos\(20,30\)/);
    assert.doesNotMatch(result.tracks[0].ass, /Ordinary dialogue/);
    assert.equal("url" in result.tracks[0], false);
    const n = calls;
    assert.deepEqual(await search(987654, 4), result);
    assert.equal(calls, n);
  } finally {
    global.fetch = before;
  }
});
test("an AniTosho release with unknown status still yields its signs/songs subtitles", async () => {
  const before = global.fetch;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 2034 },
        episodes: { "1": { anidbEid: 71648, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        { id: 56839, anidb_eid: 71648, status: "unknown", title: "LC - 01" },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Lovely Complex - 01.mkv",
            attachments: [
              {
                id: 292002,
                type: "subtitle",
                info: { format: "ASS", name: "Styled Subtitles" },
                url: "https://storage.animetosho.net/attachments/0000a/936.xz",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(ass);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(2034, 1);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].id, "292002");
    assert.equal(result.tracks[0].cues.length, 1);
  } finally {
    global.fetch = before;
  }
});
test("a subtitle track explicitly tagged as a non-English language is excluded", async () => {
  const before = global.fetch;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987655 },
        episodes: { "1": { anidbEid: 99999, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        { id: 55555, anidb_eid: 99999, status: "complete", title: "LC - 01" },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "LC - 01.mkv",
            attachments: [
              {
                id: 292003,
                type: "subtitle",
                info: {
                  language_code: "rus",
                  format: "ASS",
                  name: "Russian Signs",
                },
                url: "https://storage.animetosho.net/attachments/0000b/937.xz",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(ass);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987655, 1);
    assert.equal(result.tracks.length, 0);
  } finally {
    global.fetch = before;
  }
});
test("a non-English track with no display name is excluded even when the label falls back to English", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const german =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}Ich geh vor\n" +
    "Dialogue: 0,0:00:14.00,0:00:17.00,Signs,,0,0,0,,Ich bring dich zur Strecke\n" +
    "Dialogue: 0,0:00:18.00,0:00:21.00,Signs,,0,0,0,,Irgendwer hat mich auf dem Kieker";
  const english =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}I'm headed out\n" +
    "Dialogue: 0,0:00:14.00,0:00:17.00,Signs,,0,0,0,,Do They Hate Me?\n" +
    "Dialogue: 0,0:00:18.00,0:00:21.00,Signs,,0,0,0,,Sports News";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987660 },
        episodes: { "5": { anidbEid: 306696, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        {
          id: 592667,
          anidb_eid: 306696,
          status: "complete",
          title: "Hana Kimi S01E05 MULTi",
        },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Hana Kimi S01E05.mkv",
            attachments: [
              {
                id: 3176487,
                type: "subtitle",
                info: {
                  default: true,
                  forced: false,
                  format: "ASS",
                  language_code: "eng",
                  tracknum: 13,
                },
                url: "https://storage.animetosho.net/attachments/001/eng.ass",
              },
              {
                id: 3221244,
                type: "subtitle",
                info: {
                  default: false,
                  forced: false,
                  format: "ASS",
                  language_code: "ger",
                  tracknum: 18,
                },
                url: "https://storage.animetosho.net/attachments/001/ger.ass",
              },
            ],
          },
        ],
      });
    if (u.pathname.endsWith("eng.ass")) return new Response(english);
    if (u.pathname.endsWith("ger.ass")) return new Response(german);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987660, 5);
    assert.deepEqual(
      result.tracks.map((track) => track.id),
      ["3176487"],
      "a track tagged German must not become English because its display name is missing",
    );
  } finally {
    global.fetch = before;
  }
});
test("a forced English track yields all its dialogue as cues, including forced signs at non-sign timestamps", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const englishDefault =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}I'm headed out\n";
  const englishForced =
    header +
    "Dialogue: 0,0:07:11.94,0:07:14.69,Default,,0,0,0,,Osaka High School Student Dormitory\n" +
    "Dialogue: 0,0:07:14.69,0:07:17.69,Default,,0,0,0,,Do They Hate Me?\n";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987661 },
        episodes: { "5": { anidbEid: 306696, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        {
          id: 592667,
          anidb_eid: 306696,
          status: "complete",
          title: "Hana Kimi S01E05 MULTi",
        },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Hana Kimi S01E05.mkv",
            attachments: [
              {
                id: 3176487,
                type: "subtitle",
                info: {
                  default: true,
                  forced: false,
                  format: "ASS",
                  language_code: "eng",
                  tracknum: 13,
                },
                url: "https://storage.animetosho.net/attachments/001/eng.ass",
              },
              {
                id: 3236061,
                type: "subtitle",
                info: {
                  default: false,
                  forced: true,
                  format: "ASS",
                  language_code: "eng",
                  name: "Forced",
                  tracknum: 12,
                },
                url: "https://storage.animetosho.net/attachments/001/forced.ass",
              },
            ],
          },
        ],
      });
    if (u.pathname.endsWith("eng.ass")) return new Response(englishDefault);
    if (u.pathname.endsWith("forced.ass")) return new Response(englishForced);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987661, 5);
    const forcedTrack = result.tracks.find((track) => track.id === "3236061");
    assert.ok(forcedTrack, "forced English track should be included");
    assert.ok(
      forcedTrack.cues.some(
        (cue) => cue.start >= 431 && cue.start <= 435 && /Dormitory/.test(cue.text),
      ),
      "forced track should include dialogue at ~7:14",
    );
  } finally {
    global.fetch = before;
  }
});
test("invalid requests fail without contacting providers", async () => {
  let body = "";
  const res = {
    setHeader() {},
    end(v) {
      body = v;
    },
  };
  await handler({ method: "GET", url: "/api/signsync?id=1&episode=-3" }, res);
  assert.equal(res.statusCode, 400);
  assert.match(body, /Invalid/);
});

test("a full dialogue track with no sign evidence is offered as unverified captions", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const full =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Default,,0,0,0,,Hello there\n" +
    "Dialogue: 0,0:00:14.00,0:00:17.00,Default,,0,0,0,,How are you\n" +
    "Dialogue: 0,0:00:18.00,0:00:21.00,Default,,0,0,0,,Fine thanks\n";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987670 },
        episodes: { "1": { anidbEid: 70001, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        { id: 9001, anidb_eid: 70001, status: "complete", title: "Show S01E01" },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Show S01E01.mkv",
            attachments: [
              {
                id: 456,
                type: "subtitle",
                info: { language_code: "eng", format: "ASS", name: "English" },
                url: "https://storage.animetosho.net/attachments/002/full.ass",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(full);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987670, 1);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].kind, "unverified");
    assert.match(result.tracks[0].label, /Unverified captions/);
    assert.equal(result.tracks[0].cues.length, 3);
  } finally {
    global.fetch = before;
  }
});
test("a generated signs track also offers its full captions as unverified", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const mixed =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\n" +
    "Dialogue: 0,0:00:14.00,0:00:17.00,Default,,0,0,0,,Hello there\n" +
    "Dialogue: 0,0:00:18.00,0:00:21.00,Default,,0,0,0,,How are you\n" +
    "Dialogue: 0,0:00:22.00,0:00:25.00,Default,,0,0,0,,Fine thanks\n" +
    "Dialogue: 0,0:00:26.00,0:00:29.00,Default,,0,0,0,,See you\n" +
    "Dialogue: 0,0:00:30.00,0:00:33.00,Default,,0,0,0,,Good night\n";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987672 },
        episodes: { "1": { anidbEid: 70002, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        { id: 9002, anidb_eid: 70002, status: "complete", title: "Show S01E01" },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Show S01E01.mkv",
            attachments: [
              {
                id: 457,
                type: "subtitle",
                info: { language_code: "eng", format: "ASS", name: "English" },
                url: "https://storage.animetosho.net/attachments/002/mixed.ass",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(mixed);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987672, 1);
    assert.deepEqual(
      result.tracks.map((track) => track.kind),
      ["signs", "unverified"],
    );
    assert.equal(result.tracks[0].cues.length, 1);
    assert.equal(result.tracks[1].cues.length, 6);
    assert.notEqual(result.tracks[0].id, result.tracks[1].id);
  } finally {
    global.fetch = before;
  }
});
test("search keeps alternative releases instead of stopping after the first match", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const entries = [1, 2, 3, 4].map((n) => ({
    id: 1000 + n,
    anidb_eid: 70003,
    status: "complete",
    title: "Show S01E01 release " + n,
  }));
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987673 },
        episodes: { "1": { anidbEid: 70003, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid")) return Response.json(entries);
    if (u.searchParams.get("show")) {
      const n = Number(u.searchParams.get("id")) - 1000;
      return Response.json({
        files: [
          {
            filename: "Show S01E01.mkv",
            attachments: [
              {
                id: 500 + n,
                type: "subtitle",
                info: {
                  language_code: "eng",
                  format: "ASS",
                  name: "English " + n,
                },
                url:
                  "https://storage.animetosho.net/attachments/004/" + n + ".ass",
              },
            ],
          },
        ],
      });
    }
    if (u.hostname === "storage.animetosho.net") {
      const n = (u.pathname.match(/(\d+)\.ass$/) || [])[1] || "";
      return new Response(
        header +
          "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}Sign " +
          n +
          "\n",
      );
    }
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987673, 1);
    assert.equal(new Set(result.tracks.map((track) => track.id)).size, 4);
  } finally {
    global.fetch = before;
  }
});
test("Nyaa fallback finds subtitles when the AniDB episode mapping is missing", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const sign =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\n";
  const hash = "a".repeat(40);
  const xml =
    '<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel><item>' +
    "<title>Show Title S01E01 1080p Dual Audio</title>" +
    "<guid>https://nyaa.si/view/123</guid>" +
    "<nyaa:infoHash>" +
    hash +
    "</nyaa:infoHash></item></channel></rss>";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987674 },
        titles: { en: "Show Title" },
        episodes: {},
      });
    if (u.hostname === "nyaa.si") return new Response(xml);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("nyaa_id"))
      return Response.json({
        nyaa_id: 123,
        info_hash: hash,
        files: [
          {
            filename: "Show Title S01E01.mkv",
            attachments: [
              {
                id: 601,
                type: "subtitle",
                info: { language_code: "eng", format: "ASS", name: "English" },
                url: "https://storage.animetosho.net/attachments/005/nyaa.ass",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(sign);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987674, 1);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].id, "601");
  } finally {
    global.fetch = before;
  }
});
test("SeaSubs bounded XZ decoder validates compressed subtitle integrity", () => {
  const { decode } = require("./seasubs-xz.cjs");
  const bytes = Buffer.from(
    "/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4AAzAC1dACuRREy8Hw3FG12cIzMbL6wQQn4EVsU1Lh0Tt60cHDWoOmobhgT3FchZjH8AAAAAAACv0UoOMmG3tgABSTTStYkgH7bzfQEAAAAABFla",
    "base64",
  );
  assert.match(decode(bytes), /A street sign/);
  bytes[bytes.length - 20] ^= 1;
  assert.throws(() => decode(bytes));
});

test("SeaSubs XZ decoder runs without CommonJS requires (Cloudflare Workers)", () => {
  // Workers rejects dynamic requires such as require("stream"). Execute the
  // bundle with no require available to catch any Node-only dependency.
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const code = fs.readFileSync(path.join(__dirname, "seasubs-xz.cjs"), "utf8");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    Buffer,
    Uint8Array,
    process: { versions: { node: "22.0.0" } },
    require(id) {
      throw new Error(`Dynamic require of "${id}" is not supported`);
    },
  };
  vm.runInNewContext(code, sandbox, { filename: "seasubs-xz.cjs" });
  const bytes = Buffer.from(
    "/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4AAzAC1dACuRREy8Hw3FG12cIzMbL6wQQn4EVsU1Lh0Tt60cHDWoOmobhgT3FchZjH8AAAAAAACv0UoOMmG3tgABSTTStYkgH7bzfQEAAAAABFla",
    "base64",
  );
  assert.match(sandbox.module.exports.decode(bytes), /A street sign/);
});

test("styled extraction preserves ASS styles, placement, rotation and drawings", () => {
  const source = "[Script Info]\nPlayResX: 1920\nPlayResY: 1080\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour\nStyle: Signs,Noto Sans,40,&H00FF00FF\n" + ass.slice(ass.indexOf("[Events]"));
  const styled = styledAss(source);
  assert.match(styled, /PlayResX: 1920/);
  assert.match(styled, /Style: Signs,Noto Sans,40,&H00FF00FF/);
  assert.match(styled, /\\pos\(20,30\)/);
  assert.match(styled, /\\p1/);
  assert.doesNotMatch(styled, /Ordinary dialogue/);
  assert.equal(styledAss("WEBVTT", true), undefined);
});

test("englishScore prefers English cues over Russian/Cyrillic cues", () => {
  const russian = {
    cues: [
      { start: 10, end: 13, text: "Благословения и жизнь девушки-гориллы" },
      { start: 20, end: 23, text: "Почему-то очень хочется фруктов" },
    ],
  };
  const english = {
    cues: [
      { start: 10, end: 13, text: "The Gorilla Life of a Lady and Blessings" },
      { start: 20, end: 23, text: "I really want to eat those for some reason" },
    ],
  };
  assert.ok(englishScore(english) > englishScore(russian));
});

test("default track selection prefers English over Russian cues", () => {
  const russian = {
    id: "3735929054",
    cues: [{ start: 10, end: 13, text: "Благословения и жизнь девушки-гориллы" }],
  };
  const english = {
    id: "3405697342",
    cues: [{ start: 10, end: 13, text: "The Gorilla Life of a Lady and Blessings" }],
  };
  const deduped = [russian, english];
  deduped.sort((a, b) => englishScore(b) - englishScore(a));
  assert.equal(deduped[0].id, "3405697342", "English track should be first");
  assert.equal(deduped[1].id, "3735929054", "Russian track should be second");
});

test("mixed Dialogue & Signs subtitles never become the default signs track", async () => {
  const before = global.fetch;
  const mixed =
    "[Script Info]\n[V4+ Styles]\nFormat: Name\nStyle: Default\nStyle: Signs\n[Events]\n" +
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
    "Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,I was just practicing to cry.\n" +
    "Dialogue: 0,0:00:04.00,0:00:05.00,Signs,,0,0,0,,DRIP\n";
  const signsOnly =
    "[Script Info]\n[V4+ Styles]\nFormat: Name\nStyle: Signs\n[Events]\n" +
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
    "Dialogue: 0,0:00:04.00,0:00:05.00,Signs,,0,0,0,,DRIP\n";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 207330 },
        episodes: { "5": { anidbEid: 317995, seasonNumber: 1 } },
      });
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("eid") === "317995")
      return Response.json([
        { anidb_eid: 317995, title: "[TSPlease] Show - S01E05", id: 702233 },
      ]);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("id") === "702233")
      return Response.json({
        id: 702233,
        attachments: [
          {
            id: 3761040,
            type: "subtitle",
            info: {
              language_code: "eng",
              format: "ASS",
              name: "Dialogue & Signs [TSPlease]",
              default: true,
            },
            url: "https://storage.animetosho.net/attachments/1000a/925c.xz",
          },
          {
            id: 3761041,
            type: "subtitle",
            info: {
              language_code: "eng",
              format: "ASS",
              name: "Signs Only [TSPlease]",
              forced: true,
            },
            url: "https://storage.animetosho.net/attachments/1000a/925d.xz",
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response(
        u.pathname.endsWith("925c.xz") ? mixed : signsOnly,
      );
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(207330, 5);
    assert.equal(result.tracks[0].kind, "signs");
    assert.ok(/Signs Only|Forced/i.test(result.tracks[0].label));
    assert.ok(result.tracks[0].cues.some((cue) => /DRIP/.test(cue.text)));
    assert.ok(
      result.tracks[0].cues.every((cue) => !/practicing/.test(cue.text)),
      "the default signs track must not contain dialogue",
    );
    assert.ok(
      result.tracks.every(
        (track) =>
          track.kind !== "signs" ||
          track.cues.every((cue) => !/practicing/.test(cue.text)),
      ),
      "no track labelled signs may contain dialogue",
    );
  } finally {
    global.fetch = before;
  }
});

test("stylized ASS signs outrank plain forced signs", async () => {
  const before = global.fetch;
  const plain =
    "[Script Info]\n[V4+ Styles]\nFormat: Name\nStyle: Default\n[Events]\n" +
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
    "Dialogue: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,DRIP\n";
  const styled =
    "[Script Info]\n[V4+ Styles]\nFormat: Name\nStyle: Default\nStyle: Sign\n[Events]\n" +
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
    "Dialogue: 0,0:00:04.00,0:00:05.00,Sign,,0,0,0,,{\\pos(320,180)\\c&H00FFAA&}DRIP\n";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 207331 },
        episodes: { "5": { anidbEid: 317996, seasonNumber: 1 } },
      });
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("eid") === "317996")
      return Response.json([
        { anidb_eid: 317996, title: "[Styled] Show - S01E05", id: 702235 },
      ]);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("id") === "702235")
      return Response.json({
        id: 702235,
        attachments: [
          {
            id: 3762000,
            type: "subtitle",
            info: { language_code: "eng", format: "ASS", name: "English (Forced)" },
            url: "https://storage.animetosho.net/attachments/1000a/plain.xz",
          },
          {
            id: 3762001,
            type: "subtitle",
            info: { language_code: "eng", format: "ASS", name: "Signs Only [Styled]" },
            url: "https://storage.animetosho.net/attachments/1000a/styled.xz",
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response(u.pathname.includes("plain") ? plain : styled);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(207331, 5);
    assert.equal(result.tracks[0].id, "3762001");
    assert.ok(result.tracks[0].ass.includes("\\pos(320,180)"));
  } finally {
    global.fetch = before;
  }
});

test("search without an episode mapping and no source title is friendly", async () => {
  const before = global.fetch;
  global.fetch = async () =>
    Response.json({
      mappings: { anilist_id: 987699 },
      episodes: {},
    });
  try {
    const result = await search(987699, 1);
    assert.equal(result.tracks.length, 0);
    assert.match(result.message, /No episode mapping/);
  } finally {
    global.fetch = before;
  }
});

test("a missing ani.zip episode mapping falls back to Nyaa using the anime title", async () => {
  const before = global.fetch;
  const title = "The Laid-Off Cheat-Granting Mage Enjoys a Second Lease on Life";
  const hash = "b".repeat(40);
  const xml =
    '<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel>' +
    "<item><title>[Doomdos] - " +
    title +
    ' - S01E12 [1080p]</title><guid>https://nyaa.si/view/999</guid><nyaa:infoHash>' +
    hash +
    "</nyaa:infoHash></item>" +
    "<item><title>[Doomdos] - " +
    title +
    ' - S01E05 [2160p IQ WEB-DL]</title><guid>https://nyaa.si/view/2189584</guid><nyaa:infoHash>' +
    hash +
    "</nyaa:infoHash></item></channel></rss>";
  const urls = [];
  global.fetch = async (raw) => {
    const u = new URL(raw);
    urls.push(u.href);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 207329, mal_id: 63431 },
        episodes: {},
        images: [],
      });
    if (u.hostname === "nyaa.si") return new Response(xml);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("nyaa_id") === "2189584")
      return Response.json({
        nyaa_id: 2189584,
        info_hash: hash,
        files: [
          {
            filename: "Show S01E05.mkv",
            attachments: [
              {
                id: 3818183,
                type: "subtitle",
                info: { language_code: "eng", format: "SRT", name: "English" },
                url: "https://storage.animetosho.net/attachments/1000d/4007.xz",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response(
        "1\n00:00:13,140 --> 00:00:13,970\nLily?\n\n2\n00:00:14,060 --> 00:00:16,020\nI'm just practicing.\n",
      );
    return new Response("not found", { status: 404 });
  };
  try {
    let body = "";
    await handler(
      {
        method: "GET",
        url: "/api/signsync?id=207329&episode=5&title=" + encodeURIComponent(title),
      },
      { setHeader() {}, end(v) { body = v; } },
    );
    const data = JSON.parse(body);
    assert.equal(data.tracks.length, 1);
    assert.equal(data.tracks[0].id, "3818183");
    assert.ok(data.tracks[0].cues.some((cue) => /Lily/.test(cue.text)));
    assert.ok(
      urls.every((url) => !url.includes("nyaa_id=999")),
      "wrong episode releases must not be fetched",
    );
  } finally {
    global.fetch = before;
  }
});

test("a 404 from ani.zip still finds subtitles when the player provides the title", async () => {
  const before = global.fetch;
  const title = "Clannad";
  const hash = "c".repeat(40);
  const xml =
    '<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel>' +
    "<item><title>[Sub] " +
    title +
    ' - 03 [1080p]</title><guid>https://nyaa.si/view/321</guid><nyaa:infoHash>' +
    hash +
    "</nyaa:infoHash></item></channel></rss>";
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip") return new Response("not found", { status: 404 });
    if (u.hostname === "nyaa.si") return new Response(xml);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("nyaa_id") === "321")
      return Response.json({
        nyaa_id: 321,
        info_hash: hash,
        files: [
          {
            filename: "Clannad - 03.mkv",
            attachments: [
              {
                id: 701,
                type: "subtitle",
                info: { language_code: "eng", format: "ASS", name: "English" },
                url: "https://storage.animetosho.net/attachments/006/a.ass",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(ass);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(50265, 3, title);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].id, "701");
  } finally {
    global.fetch = before;
  }
});

test("a Nyaa 429 falls back to AnimeTosho feed search for the same episode", async () => {
  const before = global.fetch;
  const title = "The Laid-Off Cheat-Granting Mage Enjoys a Second Lease on Life";
  const hash = "d".repeat(40);
  const urls = [];
  global.fetch = async (raw) => {
    const u = new URL(raw);
    urls.push(u.href);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 207329, mal_id: 63431 },
        episodes: {},
        images: [],
      });
    if (u.hostname === "nyaa.si")
      return new Response("too many requests", { status: 429 });
    if (
      u.hostname === "feed.animetosho.net" &&
      u.pathname === "/feed/json" &&
      u.searchParams.get("q") === title + " S01E05"
    )
      return Response.json([
        {
          nyaa_id: 999,
          info_hash: "e".repeat(40),
          title: "[Doomdos] - " + title + " - S01E12 [1080p]",
        },
        {
          nyaa_id: 2189584,
          info_hash: hash,
          title: "[Doomdos] - " + title + " - S01E05 [2160p IQ WEB-DL]",
        },
      ]);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("nyaa_id") === "2189584")
      return Response.json({
        nyaa_id: 2189584,
        info_hash: hash,
        files: [
          {
            filename: "Show S01E05.mkv",
            attachments: [
              {
                id: 3818183,
                type: "subtitle",
                info: { language_code: "eng", format: "SRT", name: "English" },
                url: "https://storage.animetosho.net/attachments/1000d/4007.xz",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response(
        "1\n00:00:13,140 --> 00:00:13,970\nLily?\n\n2\n00:00:14,060 --> 00:00:16,020\nI'm just practicing.\n",
      );
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(207329, 5, title);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].id, "3818183");
    assert.ok(result.tracks[0].cues.some((cue) => /Lily/.test(cue.text)));
    assert.ok(urls.every((url) => !url.includes("nyaa_id=999")));
  } finally {
    global.fetch = before;
  }
});

test("a transient source failure is retried automatically and still finds the episode's signs", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const sign =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\n";
  let orgAttempts = 0;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987680 },
        episodes: { "1": { anidbEid: 71001, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid")) {
      if (u.hostname !== "feed.animetosho.net")
        return new Response("bad gateway", { status: 502 });
      orgAttempts++;
      if (orgAttempts === 1)
        return new Response("bad gateway", { status: 502 });
      return Response.json([
        {
          id: 50001,
          anidb_eid: 71001,
          status: "complete",
          title: "Show S01E01",
        },
      ]);
    }
    if (u.searchParams.get("show"))
      return Response.json({
        files: [
          {
            filename: "Show S01E01.mkv",
            attachments: [
              {
                id: 95001,
                type: "subtitle",
                info: {
                  language_code: "eng",
                  format: "ASS",
                  name: "Signs Only [Test]",
                  forced: true,
                },
                url: "https://storage.animetosho.net/attachments/100/retry.ass",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net") return new Response(sign);
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(987680, 1);
    assert.equal(result.tracks.length, 1);
    assert.ok(orgAttempts >= 2, "the failed feed should be retried");
    assert.ok(orgAttempts <= 3, "retries must be bounded");
  } finally {
    global.fetch = before;
  }
});

test("font downloads never delay subtitle tracks", async () => {
  const before = global.fetch;
  const header =
    "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  const sign =
    header +
    "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\n";
  global.fetch = async (raw, init) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987682 },
        episodes: { "1": { anidbEid: 71002, seasonNumber: 1 } },
      });
    if (u.searchParams.get("eid"))
      return Response.json([
        { id: 50002, anidb_eid: 71002, status: "complete", title: "Show S01E01" },
      ]);
    if (u.searchParams.get("show"))
      return Response.json({
        attachments: [
          {
            id: 95002,
            type: "subtitle",
            info: { language_code: "eng", format: "ASS", name: "Signs Only [Test]" },
            url: "https://storage.animetosho.net/attachments/101/signs.ass",
          },
          {
            id: 95003,
            type: "font",
            url: "https://storage.animetosho.net/attachments/101/slow.ttf",
          },
        ],
      });
    if (u.pathname.endsWith("signs.ass")) return new Response(sign);
    if (u.pathname.endsWith("slow.ttf"))
      return new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    return new Response("not found", { status: 404 });
  };
  try {
    const start = Date.now();
    const result = await search(987682, 1);
    assert.equal(result.tracks.length, 1);
    assert.ok(Date.now() - start < 2000, "font download must not block tracks");
    assert.deepEqual(result.fonts, []);
  } finally {
    global.fetch = before;
  }
});

test("temporary source failures are reported separately from finding no subtitles", async () => {
  const before = global.fetch;
  global.fetch = async () => new Response("service unavailable", { status: 503 });
  let body = "";
  const res = {
    setHeader() {},
    end(v) {
      body = v;
    },
  };
  try {
    await handler({ method: "GET", url: "/api/signsync?id=987681&episode=1" }, res);
    const data = JSON.parse(body);
    assert.equal(res.statusCode, 503);
    assert.equal(data.unavailable, true);
    assert.match(data.message, /temporar|unavailable/i);
    assert.doesNotMatch(data.message, /No readable English subtitle track/);
  } finally {
    global.fetch = before;
  }
});

test("SeaSubs release matching rejects the wrong season and prefers Signs & Songs attachments", () => {
  const a = { id: 1, type: "subtitle" };
  assert.equal(
    episodeAttachments(
      { title: "Show S02E04 1080p", files: [{ filename: "Show.mkv", attachments: [a] }] },
      4,
      1,
    ).length,
    0,
  );
  assert.equal(
    episodeAttachments(
      {
        title: "Show S01E04 1080p",
        files: [
          { filename: "Show S01E03.mkv", attachments: [{ ...a, id: 3 }] },
          { filename: "Show S01E04.mkv", attachments: [a] },
        ],
      },
      4,
      1,
    ).length,
    1,
  );
});

test("parallel source reads respect a short per-source budget instead of waiting on a hung host", async () => {
  const before = global.fetch;
  let slowAborted = false;
  global.fetch = async (raw, init) => {
    const u = new URL(raw);
    if (u.hostname === "api.ani.zip")
      return Response.json({
        mappings: { anilist_id: 987683 },
        episodes: { "1": { anidbEid: 71003, seasonNumber: 1 } },
      });
    if (u.hostname === "feed.animetosho.net" && u.searchParams.get("eid"))
      return Response.json([
        { id: 50003, anidb_eid: 71003, status: "complete", title: "Show S01E01" },
      ]);
    if (u.hostname === "feed.animetosho.xyz")
      return new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => {
          slowAborted = true;
          reject(new Error("aborted"));
        }),
      );
    if (u.searchParams.get("show"))
      return Response.json({
        attachments: [
          {
            id: 95004,
            type: "subtitle",
            info: { language_code: "eng", format: "ASS", name: "Signs Only [Test]" },
            url: "https://storage.animetosho.net/attachments/102/signs.ass.xz",
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response(
        "[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
          "Dialogue: 0,0:00:10.00,0:00:13.00,Signs,,0,0,0,,{\\pos(20,30)}A street sign\n",
      );
    return new Response("not found", { status: 404 });
  };
  try {
    const start = Date.now();
    const result = await search(987683, 1);
    assert.equal(result.tracks.length, 1);
    assert.ok(Date.now() - start < 3000, "a hung host must not delay fast sources");
    assert.ok(slowAborted, "the hung host request should be aborted");
  } finally {
    global.fetch = before;
  }
});

test("a failed search is never cached and is retried on the next attempt", async () => {
  const before = global.fetch;
  let attempts = 0;
  global.fetch = async () => {
    attempts++;
    return new Response("bad gateway", { status: 502 });
  };
  try {
    const first = await search(987684, 1);
    assert.equal(first.unavailable, true);
    const beforeSecond = attempts;
    await search(987684, 1);
    assert.ok(attempts > beforeSecond, "a temporary failure must not be cached");
  } finally {
    global.fetch = before;
  }
});

test("an AniZip mapping without episode data uses the verified AniDB ID bridge", async () => {
  const before = global.fetch;
  const hash = "f".repeat(40);
  const urls = [];
  global.fetch = async (raw) => {
    const u = new URL(raw);
    urls.push(u.href);
    if (u.hostname === "api.ani.zip" && u.searchParams.get("anilist_id") === "207329")
      return Response.json({
        mappings: { anilist_id: 207329, mal_id: 63431, anidb_id: null },
        episodes: {},
        images: [],
      });
    if (u.hostname === "api.ani.zip" && u.searchParams.get("anidb_id") === "19881")
      return Response.json({
        mappings: { anidb_id: 19881 },
        titles: { en: "The Laid-Off Cheat-Granting Mage Enjoys a Second Lease on Life" },
        episodes: { "5": { anidbEid: 317990, seasonNumber: 1 } },
      });
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("eid") === "317990")
      return Response.json([
        {
          anidb_eid: 317990,
          title: "[Doomdos] - Show - S01E05 [1080p]",
          id: 2200001,
        },
      ]);
    if (u.hostname === "feed.animetosho.xyz" && u.searchParams.get("id") === "2200001")
      return Response.json({
        id: 2200001,
        files: [
          {
            filename: "Show S01E05.mkv",
            attachments: [
              {
                id: 3818183,
                type: "subtitle",
                info: { language_code: "eng", format: "SRT", name: "English" },
                url: "https://storage.animetosho.net/attachments/1000d/4007.xz",
              },
            ],
          },
        ],
      });
    if (u.hostname === "storage.animetosho.net")
      return new Response("1\n00:00:13,140 --> 00:00:13,970\nLily?\n");
    return new Response("not found", { status: 404 });
  };
  try {
    const result = await search(207329, 5, "");
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].id, "3818183");
    assert.ok(result.tracks[0].cues.some((cue) => /Lily/.test(cue.text)));
    assert.ok(
      urls.every((url) => !url.includes("nyaa.si") && !url.includes("/feed/json?q=")),
      "the AniDB episode feed avoids Nyaa search entirely",
    );
  } finally {
    global.fetch = before;
  }
});
