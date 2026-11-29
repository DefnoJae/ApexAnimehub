# Rating Prompt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a bottom-anchored rating popup (inspired by Trakt's "What did you think?") that surfaces completed-but-unrated anime entries from the user's list, with 5-star hover indication mapping to a 10-point scale, a spherical line loading animation on submit, and a 12-hour scrub cadence that never runs while the user is watching.

**Architecture:** A React hook (`useRatingPrompt`) scans locally cached library entries every 12 hours for completed entries with no score, gating on `isWatching` from the route and respecting `prefers-reduced-motion`. A `RatingPrompt` component renders a slide-up bottom drawer with 5 hover-lit stars (each star = 2 points, half star = 1 point), submits via `accounts.sync()`, and shows a spherical line animation (full revolution in 3s) during submission before auto-closing.

**Tech Stack:** React 18.2, TypeScript 4.9, CSS custom properties (`dashboard.css`), lucide-react icons, existing `useAccounts`/`useLibrary` hooks (no new dependencies).

**Spec:** User request + Trakt design research (5-star / 10-point mapping, hover preview, bottom-anchored drawer). No separate spec document exists; this plan is the spec.

## Global Constraints

- 10-point rating scale mapped onto 5 stars: each whole star = 2 points, each half star = 1 point.
- No heart icon, no emoji button.
- Popup anchors to bottom and slides up smoothly.
- Star hover lights up to indicate the rating being given.
- On submit: spherical line does one full revolution for 3 seconds, then disappears.
- Popup scrubs completed list every 12 hours for unrated entries (only if any exist).
- Popup never appears while user is watching an anime (`route.play`).
- No AniList token stress: use only locally cached `libraryEntries`; no API fetches for scrubbing.
- Match website theme: `--apex-bg: #0d0d10`, `--apex-accent: #a778ff`, `--apex-border: rgba(255,255,255,0.1)`, `.glass` blur aesthetic from `dashboard.css`.
- Respect `prefers-reduced-motion` (disable animations).
- No new npm dependencies.

## Review Focus

- User is watching anime (`route.play === true`) — prompt must be suppressed.
- No unrated completed entries — prompt must not appear.
- Less than 12 hours since last scrub — prompt must not appear.
- User rates an anime — spherical loader runs 3s, submit succeeds via `accounts.sync()`, prompt closes.
- User closes without rating — prompt dismissed, no API call.
- `prefers-reduced-motion: reduce` — animations disabled, stars still work.
- Half-star hover (e.g., 7 / 10 = 3.5 stars) — preview shows correct partial fill.

## Task 1: useRatingPrompt hook

**Files:**
- Create: `src/hooks/useRatingPrompt.ts`

**Interfaces:**
- Consumes: `accounts` (ReturnType of `useAccounts`, provides `libraryEntries`, `sync`), `isWatching` (boolean)
- Produces: `promptAnime` (anime object | null), `isSubmitting` (boolean), `rateAnime(rating: number)` (Promise), `hidePrompt()` (void)

- [ ] **Step 1: Write the failing test**

```tsx
import { renderHook, act } from "@testing-library/react-hooks";
import { useRatingPrompt } from "./useRatingPrompt";

test("finds unrated completed entry and returns it as promptAnime", () => {
  const accounts = {
    libraryEntries: [
      { anime: { id: 1, title: { english: "Rated" } }, status: "completed", score: 8 },
      { anime: { id: 2, title: { english: "Unrated" } }, status: "completed", score: 0 },
    ],
    sync: jest.fn().mockResolvedValue([]),
  } as any;
  const { result } = renderHook(() => useRatingPrompt({ accounts, isWatching: false }));
  expect(result.current.promptAnime?.id).toBe(2);
});

test("does not prompt while watching", () => {
  const accounts = {
    libraryEntries: [{ anime: { id: 2 }, status: "completed", score: 0 }],
    sync: jest.fn(),
  } as any;
  const { result } = renderHook(() => useRatingPrompt({ accounts, isWatching: true }));
  expect(result.current.promptAnime).toBeNull();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx react-scripts test --watchAll=false --runInBand --testPathPattern=useRatingPrompt`
Expected: FAIL (module not found / hook not defined)

- [ ] **Step 3: Implement `useRatingPrompt` in `src/hooks/useRatingPrompt.ts`**

Implement hook with: 12-hour scrub cadence (localStorage key `apex_rating_prompt_last_scrub_v1`), prompted tracking (`apex_rating_prompt_prompted_v1`), `findUnratedCompleted()` scanning `libraryEntries` for `status === "completed" && (!score || score === 0)`, `isWatching` gate, poll interval 30 min, visibilitychange check.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx react-scripts test --watchAll=false --runInBand --testPathPattern=useRatingPrompt`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useRatingPrompt.ts src/hooks/useRatingPrompt.test.tsx
git commit -m "feat: add useRatingPrompt hook for unrated completed entries"
```

## Task 2: RatingPrompt component

**Files:**
- Create: `src/components/RatingPrompt.tsx`
- Create: `src/components/RatingPrompt.test.tsx`

**Interfaces:**
- Consumes: `anime` (object with id, title, coverImage), `onRate(rating: number)` (Promise), `onClose()` (void), `isSubmitting` (boolean)
- Produces: JSX rating prompt drawer; emits `onRate` on star click, `onClose` on close/X

- [ ] **Step 1: Write the failing test**

```tsx
test("renders 5 stars and hover preview text", () => {
  const onRate = jest.fn().mockResolvedValue(undefined);
  render(<RatingPrompt anime={{ id: 1, title: { english: "Test" } }} onRate={onRate} onClose={jest.fn()} isSubmitting={false} />);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  const stars = screen.getAllByRole("img", { name: /star/ });
  expect(stars).toHaveLength(5);
  expect(screen.getByText(/What did you think?/)).toBeInTheDocument();
});

test("calls onRate with selected rating on star click", async () => {
  const onRate = jest.fn().mockResolvedValue(undefined);
  render(<RatingPrompt anime={{ id: 1 }} onRate={onRate} onClose={jest.fn()} isSubmitting={false} />);
  fireEvent.click(screen.getByRole("img", { name: "3.5 stars" })); // 7/10
  expect(onRate).toHaveBeenCalledWith(7);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx react-scripts test --watchAll=false --runInBand --testPathPattern=RatingPrompt`
Expected: FAIL (component not defined)

- [ ] **Step 3: Implement `RatingPrompt` in `src/components/RatingPrompt.tsx`**

Bottom-anchored drawer (slide-up), 5 stars with hover lighting (each star=2pts, half=1pt), preview text "X.X / 10", submit button, X close, spherical loader during `isSubmitting`. No heart, no emoji.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx react-scripts test --watchAll=false --runInBand --testPathPattern=RatingPrompt`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/RatingPrompt.tsx src/components/RatingPrompt.test.tsx
git commit -m "feat: add RatingPrompt bottom drawer component"
```

## Task 3: Theme CSS and spherical loader

**Files:**
- Modify: `src/components/dashboard.css` (add `.rating-prompt-*` styles)

**Interfaces:**
- Consumes: none (theme CSS)
- Produces: CSS classes `.rating-prompt-backdrop`, `.rating-prompt-drawer`, `.rating-prompt-stars`, `.rating-star`, `.rating-prompt-spherical`, keyframes `rating-prompt-slide-up`, `rating-prompt-draw`

- [ ] **Step 1: Write CSS**

Add to `dashboard.css`:
- `.rating-prompt-backdrop` — fixed bottom-anchored, glass blur, z-index above random-picker (650)
- `.rating-prompt-drawer` — slide-up from bottom, glass bg, border-radius 24px, `animation: rating-prompt-slide-up 0.26s cubic-out`
- `.rating-prompt-stars` — 5-star row, gap, hover lighting
- `.rating-star` — outline + clipped fill, `--apex-accent` fill color
- `.rating-prompt-spherical` — circle with `stroke-dasharray`/`stroke-dashoffset` animation over 3s
- `@keyframes rating-prompt-slide-up` — translateY from 100% to 0
- `@keyframes rating-prompt-draw` — stroke-dashoffset from full to 0 over 3s
- `prefers-reduced-motion` override: disable animations

- [ ] **Step 2: Verify build**

Run: `npm run build`
Expected: exit 0 (known mini-css warnings acceptable)

- [ ] **Step 3: Commit**

```bash
git add src/components/dashboard.css
git commit -m "feat: add rating prompt theme styles and spherical loader"
```

## Task 4: Integrate into App.tsx

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `useRatingPrompt`, `RatingPrompt`, `usePageRoute` (`route.play` for `isWatching`)
- Produces: `<RatingPrompt />` rendered in App when `promptAnime` is set, wired to `accounts.sync`

- [ ] **Step 1: Modify App.tsx**

Import `useRatingPrompt` and `RatingPrompt`. Derive `isWatching = !!route.play`. Call `useRatingPrompt({ accounts, isWatching })`. Render `<RatingPrompt anime={promptAnime} onRate={rateAnime} onClose={hidePrompt} isSubmitting={isSubmitting} />` when `promptAnime`.

- [ ] **Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Run full test suite**

Run: `npm run test:ci`
Expected: all suites pass

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx
git commit -m "feat: integrate rating prompt into App shell"
```

## Self-Review

Spec coverage: All user requirements mapped to tasks (bottom popup, 5-star/10-pt mapping, hover lighting, spherical loader 3s, 12-hour scrub, no-watching gate, no token stress, theme match, no heart/emoji). Review Focus items each have a task/test. Step scan: every step produces exactly one checkable thing. Type consistency: `useRatingPrompt` interface matches `RatingPrompt` props and `App.tsx` integration.

---
