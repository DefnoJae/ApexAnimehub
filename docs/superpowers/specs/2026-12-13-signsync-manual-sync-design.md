# SignSync Manual Sync — Design

Date: 2026-12-13
Status: awaiting approval

## Intent

SignSync already shows Signs & Songs as a separate overlay, but corrections are
blind: users type a delay and guess. Add a VyseTV-style manual sync view where
the user watches the scene, finds the matching subtitle line, and clicks once to
align it with the real player clock. Scope for this session is **manual sync
only**. Subtitle-source coverage ("Find subtitles always works") is a separate
follow-up session.

## Goals

- A "Manual sync" button inside the existing SignSync card.
- A large overlay on the right side of the player (not a split screen). The
  player layout is untouched and the anime keeps playing behind the overlay.
- Playback controls backed by the real player: rewind 5s, play/pause, forward 5s,
  current time.
- Prominent offset display (`Offset: +6.3s`).
- Fine tuning: −0.5s, −0.1s, +0.1s, +0.5s, Reset.
- Search field that filters subtitle entries by text.
- Follow toggle: auto-scroll/highlight the cue at the current adjusted time.
- Virtualized, scrollable cue list with original timestamp, text, selection
  highlight, and an explicit sync action.
- Click-to-sync: offset = actual playback time − selected cue's **start** time.
- Offset scoped per anime + episode + audio language + subtitle source.
- Immediate effect while playing; no seek, no reload, no restart.
- Reset restores original timing for that track and clears its saved offset.

## Non-goals

- Improving which releases/sources "Find subtitles" discovers. Deferred.
- Changing dialogue subtitles or the player's own caption track.
- Editing the subtitle file, reassigning cue durations, or per-cue offsets.
- A new video player or a new subtitle renderer.
- Guaranteeing a subtitle exists for every episode.

## Constraints

- No new npm dependencies.
- Keep the existing SignSync overlay, ASS/libass rendering, plain-text fallback,
  and `/api/signsync` contract unchanged.
- Keep existing SignSync settings behavior except where this design says
  otherwise.
- Verify locally (typecheck, server tests, CI tests, build). No video streaming
  during development; live playback verification is left to the user on Wi-Fi.

## Approaches considered

1. **Extend `SignSync` in place (chosen).** The manual view becomes a second mode
   of the same component, sharing the selected track, cues, offset state,
   persistence, and renderers. Smallest surface, one source of truth for timing,
   no duplicated rendering.
2. **Separate `ManualSync` component with its own overlay.** Cleaner file split,
   but the offset/track state must be lifted or duplicated, and both overlays
   must stay in lockstep with the same delay. More moving parts for no gain.
3. **Replace SignSync with a custom cue renderer.** Would simplify offset math but
   throws away libass ASS styling and existing fallbacks. Rejected.

## How it works

### Offset model

A single number `offset` (the existing `delay`) applies uniformly to the selected
track. Positive = subtitles later.

- Render time for ASS: `libass.setCurrentTime(position - offset)` (already how
  `StyledSigns` works).
- Plain-text visibility and active-cue detection:
  `at = position - offset`, visible when `cue.start <= at < cue.end`.
- Cue durations and original timestamps are never modified.
- Every cue in the selected track shifts by the same amount.

### Click-to-sync

`nextOffset = clamp(now - cue.start, -120, 120)` where `now` is read from the
player's position function at click time, and `cue.start` is the selected cue's
original start (never its end). This sets the **absolute** offset — it does not
add to the current one, so syncing twice cannot double-apply.

The footer action reads `Sync +6.3s` / `Sync −4.0s`. Activating it:

1. Writes `offset`.
2. Overlay and cue list update on the next tick, still playing.
3. Offset label and persisted value update.
4. Status line confirms (`Synced +6.3s`).

### Fine tuning and reset

Buttons add ±0.1 / ±0.5 to the current offset, clamped to ±120. Reset sets 0 and
deletes the stored value for the active track. The existing number input and
slider stay in the settings view and share the same state.

### Persistence and isolation

- Offset key:
  `apex_signsync_offset_v1_<animeId>_<episode>_<lang>_<trackId>` (number as string).
- Track IDs are AnimeTosho attachment IDs, so different sources get different
  keys. Switching source loads that source's saved offset.
- `SignSync` is already keyed by `animeId:episode:lang` in both players, so an
  episode change remounts and loads only that episode's offsets.
- Existing key `apex_signsync_v1_<animeId>_<lang>` keeps `{follow}` and now also
  `{autoScroll, delayMigrated}`. Its legacy `delay` is migrated once onto the
  first selected track (then marked migrated) so an existing correction is not
  lost, but later episodes/sources start at 0.
- Invalid/non-finite stored values are ignored; loaded values are clamped.

### Follow

- "Follow playback" (new, defaults on unless saved off) scrolls the list to the
  active cue and highlights it.
- "Auto-find next episode" (existing `follow`) keeps its behavior; only the label
  is clarified.
- When search filters the list, follow only scrolls if the active cue is in the
  filtered results; otherwise it leaves the scroll position alone.
- Follow off = no automatic scrolling; highlighting continues.

### Transport plumbing

`SignSync` gains one optional prop:

```ts
transport?: {
  seekBy(seconds: number): void;
  seek(seconds: number): void;
  togglePlay(): void;
  paused(): boolean;
};
```

- `NativeVideoPlayer`: `seekBy` → existing `seek(currentTime ± 5)`,
  `togglePlay` → existing `toggle`, `paused` → `video.paused`.
- `AniPmPlayer`: forwards to `player.seekBy`, `player.togglePlay`,
  `player.state.paused`, guarded while the SDK instance is pending.
- The manual view polls position and paused state at ~150ms only while open.
- If no transport is supplied, controls render disabled; sync still works.

### UI

Reuse the existing panel styling (purple `#9e57e6`/`#b58aff`, Nunito, 20px
radius, translucent dark background).

- Manual mode is an overlay inside the existing player root, so it never reflows
  or resizes the video (no split screen).
- Desktop: right-side overlay panel, `top: 16px; right: 16px; bottom: 16px;`
  `width: min(420px, calc(100vw - 32px))`, translucent dark background with blur.
  The video keeps its full size and remains visible on the left; the panel does
  not shrink or reflow it.
- Mobile (`max-width: 720px`): right-side overlay with an 8px inset,
  `width: min(420px, calc(100vw - 16px))`, full height.
- Opening manual sync must not pause, seek, reload, or otherwise disturb
  playback. Only the explicit transport buttons change playback.
- Layout: header (back, title, close) → transport row + time → offset →
  fine-tune row → search + follow → virtualized cue list (flex-1) → sticky sync
  footer.
- Cue row: original `mm:ss.s`, clamped two-line text, selected outline, active
  accent. With a non-zero offset, the adjusted time is shown as secondary text.
- Cue list is virtualized with a fixed row height (no dependency) so long
  episodes stay responsive.
- Manual mode stays usable in fullscreen; the settings view keeps its current
  auto-close-on-fullscreen behavior.
- Empty states: no track ("Find subtitles first"), no search matches, no cues.
- Close returns to the settings view; X closes the whole panel.

## Files

Created:
- `src/utils/signSyncOffset.ts` — clamp, time formatting, click-offset math,
  storage keys, safe read/write/clear.
- `src/utils/signSyncOffset.test.ts` — pure-logic tests.
- This design doc.

Modified:
- `src/components/SignSync.tsx` — manual mode, cue list, transport, persistence.
- `src/components/signSync.css` — manual overlay styles.
- `src/components/AniPmPlayer.tsx` — pass transport.
- `src/components/NativeVideoPlayer.tsx` — pass transport.
- `src/components/SignSync.test.tsx` — manual flow tests.

## Tests

Component/util tests cover:

1. Positive click-to-sync (+6.3) uses playback time − cue start.
2. Negative click-to-sync.
3. Click-to-sync sets an absolute offset (syncing twice does not double).
4. Fine tuning ±0.1/±0.5 and clamping.
5. Search filtering and no-match state.
6. Follow highlight; follow-off does not auto-scroll.
7. Reset restores 0 and removes storage.
8. Offset persists per episode/source; another episode/source and another track
   do not inherit it.
9. Transport buttons call seekBy(−5/+5) and togglePlay.
10. Original cue timestamps remain unchanged after syncing.
11. Opening manual sync alone does not pause, seek, or otherwise touch playback.

Then run `npm run typecheck`, `npm run test:server`, `npm run test:ci`,
`npm run build`. Live player verification (their 8 scenarios) is manual by the
user after deploy, because streaming a real episode would consume mobile data.

## Rollout

Push to `anilist-browser-token`, deploy Worker, then Pages, then verify the
existing `/api/accounts` JSON and that the new bundle is live. Manual playback
checks by the user on Wi-Fi.

## Open items

None. Finder reliability is planned for the next session.
