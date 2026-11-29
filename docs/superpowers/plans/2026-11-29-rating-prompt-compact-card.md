# Compact Rating Prompt Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the existing bottom rating prompt into a compact, poster-bearing glass card whose hover score pill floats without layout shift while the rest of the page stays visually unchanged.

**Architecture:** `RatingPrompt` keeps its existing props and 5-star/10-point mapping, but splits hover preview from selected rating and renders the score in an absolutely positioned tooltip inside the star row. CSS turns the fixed drawer into a compact two-column card and moves the frosted blur from the full-screen backdrop onto the card itself. `useRatingPrompt`, `App.tsx`, API routing, and scoring/scrub cadence are unchanged.

**Tech Stack:** React 18.2, TypeScript 4.9, CSS custom properties in `src/components/dashboard.css`, lucide-react icons, Jest via `react-scripts`, existing `LibraryAnime.coverImage?.extraLarge`.

**Spec:** `docs/superpowers/specs/2026-11-29-rating-prompt-compact-card-design.md`

## Global Constraints

- 5 stars map to 10 points: whole star = 2 points, half star = 1 point.
- Tooltip shows the 10-point score; a half star is an odd number such as 7.
- No heart icon, no mood/emoji button, no new icon actions.
- Filled stars stay `var(--apex-accent, #a778ff)`; do not switch to orange.
- Backdrop is a transparent click catcher only: no page blur and no dark scrim.
- Frosted blur lives on the card only: `backdrop-filter: blur(20px)`, ~88% opacity, radius 24–30px, no visible border stroke, soft diffuse shadow.
- Poster comes only from `anime.coverImage?.extraLarge`; render a neutral placeholder when absent. Add no new fetches.
- Score pill must be absolutely positioned inside the star row and never contribute to layout height.
- Clicking locks the rating, hides the tooltip, and keeps stars filled until pointer leaves and re-enters.
- Keep backdrop click, X button, Escape, keyboard focus/activation, ARIA labels, and the 3-second spherical loader.
- Respect `prefers-reduced-motion`.
- No new npm dependencies.
- Do not change the 12-hour scrub cadence or the `route.play` suppression gate.
- Before shipping: run `npm run typecheck`, `npm run test:ci`, and `npm run build`.
- Deploy from `cloudflare-pages/` with `npx wrangler pages deploy ../build --project-name apexanime --branch=main`.

## Review Focus

- **Hover with any title length** — the tooltip must not push card content down; Task 1's `hovering a star moves a floating tooltip without changing layout` asserts the `.rating-prompt-layout` child count is unchanged, the tooltip is parented to `.rating-prompt-stars`, and it has `.rating-prompt-tooltip-visible`.
- **Prompt open over any page content** — outside the card the page must not blur or dim; Task 2's `rating prompt backdrop is transparent and never blurs the page` asserts the backdrop rule has `background: transparent` and no `backdrop-filter` or dark rgba.
- **Anime with no cached poster URL** — the card must keep its 76px poster footprint; Task 1's `renders poster placeholder when cover art is missing` asserts `.rating-prompt-poster-placeholder` renders with no `<img>`.
- **Pointer stays over a star after clicking** — the tooltip must not immediately reappear; Task 1's `clicking locks the rating and hides tooltip until pointer re-enters` asserts a follow-up `mousemove` leaves `.rating-prompt-tooltip-visible` absent until `mouseleave` then a fresh `mousemove`.
- **Keyboard-only rating** — focus must show the score and Enter must submit it; Task 1's `keyboard focus previews score and Enter submits it` asserts the tooltip reads `4 / 10` and `onRate` receives `4`.

## File Structure

- `src/components/RatingPrompt.tsx` — owns prompt markup, poster, rating state, pointer/keyboard interaction, tooltip, and loader placement.
- `src/components/RatingPrompt.test.tsx` — owns component behavior tests and static CSS regression guards for the transparent backdrop/compact card.
- `src/components/dashboard.css` — owns all visual rules for the prompt.
- Unchanged: `src/hooks/useRatingPrompt.ts`, `src/hooks/useLibrary.ts`, `src/App.tsx`, `cloudflare-pages/`.

---

### Task 1: Compact prompt markup and rating interaction

**Files:**
- Modify: `src/components/RatingPrompt.tsx`
- Modify: `src/components/RatingPrompt.test.tsx`

**Interfaces:**
- Consumes: existing props `anime: LibraryAnime`, `onRate: (rating: number) => Promise<void>`, `onClose: () => void`, `isSubmitting: boolean`; existing helpers `ratingForHalf(index: number, half: Half): number`, `starFill(rating: number | null, index: number): "full" | "half" | "none"`, `STAR_COUNT`, `POINTS_PER_STAR`.
- Produces: DOM hooks `.rating-prompt-layout`, `.rating-prompt-poster`, `.rating-prompt-poster-placeholder`, `.rating-prompt-stars`, `.rating-prompt-tooltip`, `.rating-prompt-tooltip-visible`, `.rating-prompt-loading`, `.rating-prompt-loading-text`. Half-star targets keep `role="button"`, `aria-label="<score> out of 10"`, and `tabIndex={0}` when not submitting.

- [ ] **Step 1: Write the failing tests**

Add these helpers after `starHalf` in `src/components/RatingPrompt.test.tsx`:

```tsx
function starsRow() {
  return node.querySelector(".rating-prompt-stars") as HTMLElement;
}

function movePointer(index: number, half: "left" | "right", clientX: number) {
  act(() => {
    starHalf(index, half)!.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX }),
    );
  });
}

function clickHalf(index: number, half: "left" | "right") {
  act(() => {
    starHalf(index, half)!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
  });
}
```

Replace the existing hover and keyboard tests with these tests, and extend the loader test as shown. Keep the existing dialog, 5-star/10-target, click-score, half-star-click, X, backdrop, and Escape tests unchanged.

```tsx
test("renders poster image from cached cover art", () => {
  mount({
    anime: makeAnime({
      coverImage: { extraLarge: "https://example.com/poster.jpg" },
    }),
  });
  const poster = node.querySelector(
    ".rating-prompt-poster img",
  ) as HTMLImageElement;
  expect(poster.getAttribute("src")).toBe("https://example.com/poster.jpg");
  expect(poster.getAttribute("alt")).toContain("Ben-To");
  expect(node.querySelector(".rating-prompt-poster-placeholder")).toBeNull();
});

test("renders poster placeholder when cover art is missing", () => {
  mount({ anime: makeAnime({ coverImage: undefined }) });
  expect(node.querySelector(".rating-prompt-poster img")).toBeNull();
  expect(node.querySelector(".rating-prompt-poster-placeholder")).not.toBeNull();
});

test("hovering a star moves a floating tooltip without changing layout", () => {
  mount();
  const layout = node.querySelector(".rating-prompt-layout")!;
  const before = layout.children.length;

  movePointer(4, "left", 120);

  expect(node.querySelectorAll(".rating-star-fill-full")).toHaveLength(3);
  expect(node.querySelectorAll(".rating-star-fill-half")).toHaveLength(1);
  const tooltip = node.querySelector(".rating-prompt-tooltip") as HTMLElement;
  expect(tooltip.textContent).toBe("7 / 10");
  expect(tooltip.classList.contains("rating-prompt-tooltip-visible")).toBe(true);
  expect(tooltip.parentElement).toBe(starsRow());
  expect(tooltip.style.left).toBe("120px");
  expect(layout.children.length).toBe(before);
});

test("clicking locks the rating and hides tooltip until pointer re-enters", () => {
  const { onRate } = mount();

  movePointer(4, "left", 120);
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);

  clickHalf(4, "left");
  expect(onRate).toHaveBeenCalledWith(7);
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);
  expect(node.querySelectorAll(".rating-star-fill-full")).toHaveLength(3);
  expect(node.querySelectorAll(".rating-star-fill-half")).toHaveLength(1);

  movePointer(2, "right", 60);
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);

  act(() => {
    starsRow().dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
  });
  movePointer(2, "right", 60);
  expect(node.querySelector(".rating-prompt-tooltip")?.textContent).toBe(
    "4 / 10",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);
});

test("leaving the star row hides tooltip and keeps clicked stars filled", () => {
  mount();

  clickHalf(3, "right");
  act(() => {
    starsRow().dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
  });
  movePointer(5, "left", 180);
  expect(node.querySelector(".rating-prompt-tooltip")?.textContent).toBe(
    "9 / 10",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);

  act(() => {
    starsRow().dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
  });
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);
  expect(node.querySelectorAll(".rating-star-fill-full")).toHaveLength(3);
  expect(node.querySelectorAll(".rating-star-fill-half")).toHaveLength(0);
});

test("keyboard focus previews score and Enter submits it", () => {
  const { onRate } = mount();

  act(() => {
    (starHalf(2, "right") as HTMLElement).focus();
  });
  expect(node.querySelector(".rating-prompt-tooltip")?.textContent).toBe(
    "4 / 10",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);

  act(() => {
    starHalf(2, "right")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  expect(onRate).toHaveBeenCalledWith(4);
});

test("shows spherical loader during submission and disables star targets", () => {
  mount({ isSubmitting: true });
  expect(node.querySelector(".rating-prompt-spherical-line")).not.toBeNull();
  expect(node.querySelector('[role="status"]')?.textContent).toContain(
    "Recording your rating",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);
  expect(node.querySelector(".rating-prompt-close")).toBeNull();
  expect(
    (node.querySelector('[role="button"]') as HTMLElement).getAttribute(
      "aria-disabled",
    ),
  ).toBe("true");
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:ci -- --testPathPattern=RatingPrompt.test.tsx`

Expected: FAIL because the new classes, poster, tooltip, and focus behavior do not exist yet.

- [ ] **Step 3: Implement the component changes**

In `src/components/RatingPrompt.tsx`:

- Add `useRef` to the React import. Keep `ratingForHalf`, `starFill`, `STAR_COUNT`, and `POINTS_PER_STAR` unchanged.
- Replace the single `previewRating` state with:
  - `selectedRating: number | null`
  - `hoverRating: number | null` (active hover/focus value only)
  - `tooltipRating: number | null` (last shown score, kept while fading out)
  - `tooltipLeft: number | null`
  - `suppressHoverUntilLeave: boolean` (initial `false`)
  - `starsRef = useRef<HTMLDivElement>(null)`
- Compute `const displayRating = hoverRating ?? selectedRating;` and pass `displayRating` to `starFill` for all five stars. Compute `const tooltipVisible = hoverRating != null && !isSubmitting;`.
- Change both `Star` icon `size` props from `26` to `32`.
- Define `posterUrl = anime.coverImage?.extraLarge` and `title` as before.
- Render the close button only when `!isSubmitting`.
- Wrap the poster and content in `<div className="rating-prompt-layout">`:
  - `.rating-prompt-poster` contains `<img src={posterUrl} alt={`Cover art for ${title}`} />` when `posterUrl` exists, otherwise `<div className="rating-prompt-poster-placeholder" aria-hidden="true" />`.
  - `.rating-prompt-content` contains the existing heading/title and the star row.
- Attach `onMouseLeave` to `.rating-prompt-stars` that clears `hoverRating`, preserves `tooltipRating` and `tooltipLeft` for the fade-out, and sets `suppressHoverUntilLeave` to `false`.
- For each half-star target, keep `role`, `tabIndex`, `aria-label`, `aria-disabled`, `onClick`, and `onKeyDown`; add `onMouseMove`, `onMouseEnter`, and `onFocus`:
  - Pointer handlers call `setTooltipFromPointer(event, ratingForHalf(index, half))` unless `isSubmitting` or `suppressHoverUntilLeave`.
  - Focus handler sets `hoverRating` and `tooltipRating` to the half rating and sets `tooltipLeft` to the target's horizontal center relative to `starsRef.current.getBoundingClientRect().left`.
  - `setTooltipFromPointer` computes `x = event.clientX - starsRect.left`; when `starsRect.width > 52`, clamp `x` to `[26, starsRect.width - 26]`; then set `hoverRating`, `tooltipRating`, and `tooltipLeft`.
  - Click handler sets `selectedRating`, clears only `hoverRating` (keep `tooltipRating` and `tooltipLeft` so the pill can fade out at the clicked position), sets `suppressHoverUntilLeave` to `true`, then calls `onRate(rating)` as before. Guard on `isSubmitting`.
- Always render the tooltip as a child of `.rating-prompt-stars`, toggling visibility by class so CSS can animate both in and out:
  - `<div className={`rating-prompt-tooltip${tooltipVisible ? " rating-prompt-tooltip-visible" : ""}`} style={{ left: tooltipLeft ?? 0 }} aria-hidden="true">{tooltipRating ?? 0} / 10</div>`
- Remove the old `.rating-prompt-preview` paragraph entirely.
- Keep the loader markup, but place it outside `.rating-prompt-layout`, still with `role="status"` and the existing `Recording your rating…` text in `.rating-prompt-loading-text`.

- [ ] **Step 4: Run the component tests to verify they pass**

Run: `npm run test:ci -- --testPathPattern=RatingPrompt.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit the design doc, plan, and component work**

```bash
git add docs/superpowers/specs/2026-11-29-rating-prompt-compact-card-design.md docs/superpowers/plans/2026-11-29-rating-prompt-compact-card.md src/components/RatingPrompt.tsx src/components/RatingPrompt.test.tsx
git commit -m "feat: redesign rating prompt card layout and interaction"
```

---

### Task 2: Compact glass-card CSS

**Files:**
- Modify: `src/components/dashboard.css` (rating-prompt block, currently lines 2495–2720)
- Modify: `src/components/RatingPrompt.test.tsx` (add static CSS guards)

**Interfaces:**
- Consumes: DOM classes produced by Task 1.
- Produces: CSS rules for `.rating-prompt-backdrop`, `.rating-prompt-drawer`, `.rating-prompt-layout`, `.rating-prompt-poster`, `.rating-prompt-poster-placeholder`, `.rating-prompt-content`, `.rating-prompt-stars`, `.rating-prompt-tooltip`, `.rating-prompt-tooltip-visible`, `.rating-prompt-loading`, `.rating-prompt-loading-text`, `.rating-prompt-spherical`, plus reduced-motion handling.

- [ ] **Step 1: Write the failing CSS guard tests**

Add these imports to the top of `src/components/RatingPrompt.test.tsx`:

```tsx
import fs from "fs";
import path from "path";
```

Add these tests:

```tsx
const promptCss = fs.readFileSync(path.join(__dirname, "dashboard.css"), "utf8");

function cssRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return promptCss.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

test("rating prompt backdrop is transparent and never blurs the page", () => {
  const backdrop = cssRule(".rating-prompt-backdrop");
  expect(backdrop).toMatch(/background:\s*transparent/);
  expect(backdrop).not.toMatch(/backdrop-filter/);
  expect(backdrop).not.toMatch(/rgba\(\s*8,\s*7,\s*14/);
});

test("rating card is compact with card-only frosting and no border", () => {
  const drawer = cssRule(".rating-prompt-drawer");
  expect(drawer).toMatch(/width:\s*min\(92vw,\s*400px\)/);
  expect(drawer).toMatch(/min-height:\s*160px/);
  expect(drawer).toMatch(/backdrop-filter:\s*blur\(20px\)/);
  expect(drawer).toMatch(/border-radius:\s*28px/);
  expect(drawer).not.toMatch(/border:\s*1px solid/);
});

test("score tooltip is absolutely positioned and poster is 76px", () => {
  const tooltip = cssRule(".rating-prompt-tooltip");
  expect(tooltip).toMatch(/position:\s*absolute/);
  expect(tooltip).toMatch(/opacity:\s*0/);
  expect(cssRule(".rating-prompt-tooltip-visible")).toMatch(/opacity:\s*1/);
  expect(cssRule(".rating-prompt-poster")).toMatch(/width:\s*76px/);
  expect(cssRule(".rating-prompt-poster")).toMatch(/height:\s*76px/);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:ci -- --testPathPattern=RatingPrompt.test.tsx`

Expected: FAIL because the CSS still has the dark/blurred backdrop and old drawer sizes.

- [ ] **Step 3: Replace the rating-prompt CSS block**

In `src/components/dashboard.css`, replace lines 2495–2720 with these rules:

- `.rating-prompt-backdrop`: keep `position: fixed`, `inset: 0`, `z-index: 650`, flex centering at `align-items: flex-end`, `padding-bottom: 4vh`; set `background: transparent`; remove both `backdrop-filter` declarations and `animation`.
- Delete the existing `@supports not (backdrop-filter: blur(1px))` backdrop fallback.
- `.rating-prompt-drawer`: `position: relative`, `box-sizing: border-box`, `width: min(92vw, 400px)`, `min-height: 160px`, `padding: 20px 22px`, `border-radius: 28px`, no `border`, background `radial-gradient(ellipse 80% 38% at 50% 0%, #a778ff26, transparent 76%), rgba(28, 28, 30, 0.88)`, `backdrop-filter: blur(20px)`, `-webkit-backdrop-filter: blur(20px)`, `box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5)`, `color: #f5f2fa`, `overflow: visible`, and keep `rating-prompt-slide-up`.
- Add `@supports not (backdrop-filter: blur(1px))` for `.rating-prompt-drawer` only, setting its background to `rgba(28, 28, 30, 0.94)`.
- `.rating-prompt-layout`: `display: grid`, `grid-template-columns: 76px minmax(0, 1fr)`, `gap: 16px`, `align-items: center`, `min-height: 120px`.
- `.rating-prompt-poster`: `width: 76px`, `height: 76px`, `border-radius: 14px`, `overflow: hidden`, neutral gradient background.
- `.rating-prompt-poster img`: `width: 100%`, `height: 100%`, `object-fit: cover`, `display: block`.
- `.rating-prompt-poster-placeholder`: fill the poster with a neutral dark-purple gradient.
- `.rating-prompt-content`: `min-width: 0`, `padding-right: 28px` to leave room for the close/loader.
- `.rating-prompt-heading`: `margin: 0 0 3px`, `font-size: 14px`, `font-weight: 500`, `color: #8e8e93`.
- `.rating-prompt-anime-title`: `margin: 0 0 14px`, `font-size: 21px`, `font-weight: 700`, `color: #fff`, `white-space: nowrap`, `overflow: hidden`, `text-overflow: ellipsis`.
- `.rating-prompt-stars`: `position: relative`, `display: flex`, `gap: 0`, `height: 40px`, `align-items: center`; remove its old `margin-bottom`.
- `.rating-star-container`: `width: 40px`, `height: 40px` (contiguous hit cells, no dead gaps; 32px icon leaves an 8px visual gap).
- `.rating-star`: `width: 32px`, `height: 32px`.
- `.rating-star-outline`: `color: rgba(255, 255, 255, 0.3)`; hover color `rgba(255, 255, 255, 0.55)`. Keep the purple fill and glow from the existing rules.
- Delete `.rating-prompt-preview`.
- `.rating-prompt-tooltip`: `position: absolute`, `bottom: calc(100% + 8px)`, `transform: translate(-50%, 6px)`, `opacity: 0`, `pointer-events: none`, dark pill (`rgba(10, 10, 14, 0.92)`), `border-radius: 999px`, `padding: 5px 9px`, `font-size: 13px`, `font-weight: 700`, `color: #fff`, `white-space: nowrap`, `transition: opacity 0.14s ease, transform 0.14s ease, left 0.08s linear`. Add `.rating-prompt-tooltip-visible` with `opacity: 1` and `transform: translate(-50%, 0)` so the same element fades/slides both directions.
- `.rating-prompt-loading`: `position: absolute`, `top: 16px`, `right: 16px`, `width: 28px`, `height: 28px`, `display: grid`, `place-items: center`; remove old flex column/padding-top. Keep `.rating-prompt-spherical` at `28px` and the existing 3s `rating-prompt-draw` animation.
- `.rating-prompt-loading-text`: visually hidden with the standard 1px clip pattern; it remains in `textContent` for the existing status assertion.
- `.rating-prompt-close`: `top: 12px`, `right: 12px`, `width: 28px`, `height: 28px`; keep the existing hover treatment.
- In `@media (prefers-reduced-motion: reduce)`, disable `.rating-prompt-drawer` slide-up, set `.rating-prompt-tooltip` `transition: none`, and disable `.rating-prompt-spherical-line` draw.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm run test:ci -- --testPathPattern=RatingPrompt.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit the CSS**

```bash
git add src/components/dashboard.css src/components/RatingPrompt.test.tsx
git commit -m "style: compact the rating prompt glass card"
```

---

### Task 3: Full gates, push, deploy, and live verification

**Files:**
- No source changes.
- Working directory for deploy: `cloudflare-pages/`.

**Interfaces:**
- Consumes: committed output of Tasks 1 and 2.
- Produces: pushed branch `anilist-browser-token` and production deploy on the `apexanime` Pages project.

- [ ] **Step 1: Run all local gates from the repo root**

Run these commands separately:

```bash
npm run typecheck
npm run test:ci
npm run build
```

Expected: all exit 0; `npm run test:ci` passes all suites; `npm run build` may emit the known `mini-css-extract-plugin` warnings but must exit 0.

- [ ] **Step 2: Confirm the working tree is clean**

Run: `git status --short --branch`

Expected: clean branch `anilist-browser-token`, no uncommitted files.

- [ ] **Step 3: Push the branch**

Run: `git push origin anilist-browser-token`

Expected: push succeeds with the two new commits.

- [ ] **Step 4: Deploy production from `cloudflare-pages/`**

With the shell working directory set to `cloudflare-pages/`, run:

```bash
npx wrangler pages deploy ../build --project-name apexanime --branch=main
```

Expected: deploy succeeds and reports `https://apexanime.pages.dev`.

- [ ] **Step 5: Verify live in Edge**

Open `https://apexanime.pages.dev` in Edge and verify:

- The prompt slides up from the bottom only when a completed-but-unrated cached anime exists.
- The page behind the card is visually unchanged: no blur and no dim.
- The card shows the poster, the two-line text, five stars, and no heart/emoji.
- Hovering across the stars tracks a dark score pill above the cursor without moving any card content.
- Clicking hides the pill, keeps stars filled, and shows the spherical loader for about 3 seconds before the card closes.
- Escape, X, and backdrop click still close the prompt.
- No tokens, secrets, or credential values appear in the browser console, terminal output, or commit messages.

## Self-Review

Spec coverage: transparent backdrop, card-only frosting, compact dimensions, poster, non-shifting tooltip, continuous hover tracking, click lock, keyboard/ARIA, no heart/emoji, purple stars, unchanged 10-point mapping, unchanged scrub/submit logic, loader, reduced motion, gates, push, deploy, and Edge verification all have tasks. Each Review Focus line has a named test in its owning task. Type and class names are consistent across Task 1 and Task 2. No new dependencies or API calls are introduced.
