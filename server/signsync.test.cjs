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
