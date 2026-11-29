# Compact Rating Prompt Card Design

## Intent

The current bottom rating prompt works functionally, but hovering a star inserts
preview text into normal flow and pushes the card content down. The user also
reported that the card is too tall, wants the anime poster visible, and wants the
rest of the site untouched when the prompt appears.

Rework the existing prompt into a compact Trakt-inspired card while preserving
the AniList 10-point rating behavior and the current no-heart/no-emoji rule.

## Goals

- Remove hover layout shift: the score pill must float above the stars without
  taking layout space.
- Show the anime poster using data already present on `LibraryAnime`.
- Make the card roughly 400×160px with a horizontal poster/text/stars layout.
- Keep frosted glass on the card only: no full-page blur, no dark scrim.
- Keep backdrop click, Escape, X, keyboard star activation, and click submit.
- Preserve the 3-second spherical loader and all scoring/scrub behavior.

## Non-Goals

- Do not add a heart, mood/emoji button, or any new icon action.
- Do not switch filled stars to orange; keep Apex purple.
- Do not change the 5-star / 10-point mapping or `accounts.sync()` call.
- Do not add npm dependencies or new AniList API fetches.
- Do not change the 12-hour scrub cadence or watching-route suppression.

## Confirmed Decisions

- **Icons:** keep no heart and no emoji.
- **Tooltip scale:** show the 10-point score; a half star is an odd number such
  as 7.
- **Backdrop:** outside the card the site is completely unchanged — transparent
  click catcher only, no blur and no dim.
- **Star color:** filled stars stay Apex purple.

## Approaches

1. **Keep the current drawer and only resize the text** — rejected: the preview
   remains in normal flow and the card stays vertically awkward.
2. **Compact poster card with card-only frosted glass (chosen)** — fixes the
   hover shift, shows the poster, and matches the supplied Trakt dimensions and
   interaction without introducing a second accent color.
3. **Literal Trakt recreation with orange stars, heart, and emoji** — rejected
   by the user; conflicts with the established app theme and original rule.

## Design

### Visual style

- Card: `width: min(92vw, 400px)`, `min-height: 160px`, radius `28px`.
- Background: deep charcoal at ~88% opacity with `backdrop-filter: blur(20px)`
  on the card only. Add a subtle purple radial wash consistent with the app.
- No visible border stroke. Use `box-shadow: 0 10px 30px rgba(0,0,0,0.5)` as
  the separation from the page.
- `@supports not (backdrop-filter: ...)`: raise the card background opacity to
  ~94%; still no page blur or scrim.
- Backdrop: `position: fixed; inset: 0; background: transparent`, used only as
  a click catcher. Remove the existing `rgba(...0.55)` and `blur(6px)` rules and
  the `@supports not` dark fallback.

### Layout

- Card uses a two-column grid: poster on the left, text/stars on the right.
- Poster: 76×76px, `object-fit: cover`, radius `14px`, from
  `anime.coverImage?.extraLarge` — the only poster field on `LibraryAnime`. If
  no image URL exists, render a neutral gradient placeholder with the same
  footprint.
- Text block:
  - "What did you think?" — `#8e8e93`, `14px`, medium weight.
  - Anime title — white, `21px`, bold, single-line with ellipsis.
- Close button stays absolutely positioned in the top-right corner, `24–28px`.
- Star row sits below the text and spans the right column only. Five 32px stars
  occupy contiguous 40px hit cells so hover scrubbing has no dead gaps and the
  visible gap between star icons is about 8px.
- Empty star: light gray/white outline at ~30% opacity, transparent fill.
- Filled star: `var(--apex-accent, #a778ff)` with the existing subtle glow.

### Interaction

- Hover scrubbing: moving horizontally across the star row updates the visible
  fill to the nearest half star (1–10 points) and moves a dark pill tooltip with
  the pointer's X position. The tooltip is clamped inside the card.
- Tooltip: absolutely positioned inside the star row, above the hovered star,
  dark pill, white bold `7 / 10` text. It fades/slides in on hover and
  fades/slides out on leave. It never contributes to layout height.
- Click: lock the rating into a selected state, keep stars filled, hide the
  tooltip immediately, and submit. Ignore further hover updates until the
  pointer leaves and re-enters the star row, so the tooltip does not pop back up
  under a stationary pointer.
- Mouse leave: hide the tooltip and revert the stars to the selected rating (or
  empty if nothing was selected).
- Keyboard: the ten half-star targets remain focusable `role="button"` elements
  with `aria-label="<score> out of 10"` and Enter/Space activation. Keyboard
  focus shows the same preview pill at the corresponding star position.
- Submission: close button is replaced in place by the 3-second spherical
  loader with an accessible status; the card and star row keep the same height.

### Files

- `src/components/RatingPrompt.tsx`: poster, selected/hover state split,
  floating tooltip, continuous pointer tracking, fixed-position loader.
- `src/components/dashboard.css`: transparent backdrop, compact card grid,
  poster, tooltip, updated star sizing, loader placement, reduced-motion rules.
- `src/components/RatingPrompt.test.tsx`: poster, tooltip non-layout-shift,
  selection hiding the tooltip, hover reverting to selection, and unchanged
  close/backdrop/keyboard behavior.

## Verification

- `npm run typecheck`
- `npm run test:ci`
- `npm run build`
- Live Edge check that hovering does not move any card content, the page behind
  the card is not blurred or dimmed, the poster appears, the tooltip tracks X,
  and clicking hides the tooltip while keeping stars filled.
- Commit, push, and deploy from `cloudflare-pages/` with `--branch=main` after
  all gates pass.
