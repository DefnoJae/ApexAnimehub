import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { RatingPrompt } from "./RatingPrompt";
import type { LibraryAnime } from "../hooks/useLibrary";

function makeAnime(overrides: Partial<LibraryAnime> = {}): LibraryAnime {
  return {
    id: 1,
    idMal: 11,
    title: { english: "Ben-To", romaji: "Ben-To" },
    coverImage: { extraLarge: "https://example.com/cover.jpg" },
    ...overrides,
  } as LibraryAnime;
}

let node: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  node = document.createElement("div");
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
});

function mount(props: {
  anime?: LibraryAnime;
  onRate?: (rating: number) => Promise<void>;
  onClose?: () => void;
  isSubmitting?: boolean;
} = {}) {
  const onRate = props.onRate ?? (jest.fn().mockResolvedValue(undefined));
  const onClose = props.onClose ?? jest.fn();
  act(() => {
    root.render(
      <RatingPrompt
        anime={props.anime ?? makeAnime()}
        onRate={onRate}
        onClose={onClose}
        isSubmitting={props.isSubmitting ?? false}
      />,
    );
  });
  return { onRate, onClose };
}

test("renders the rating dialog with heading and anime title", () => {
  mount({ anime: makeAnime({ title: { english: "Ben-To" } }) });
  expect(node.textContent).toContain("What did you think?");
  expect(node.textContent).toContain("Ben-To");
});

test("renders 5 stars", () => {
  mount();
  const stars = node.querySelectorAll(".rating-star-outline");
  expect(stars).toHaveLength(5);
});

test("clicking a star calls onRate with the corresponding 10-point rating", () => {
  const { onRate } = mount();
  const containers = node.querySelectorAll(".rating-star-container");
  const hit = containers[2]?.querySelector(".rating-star-hit");
  act(() => {
    hit?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  // Star 3 right half = 3 * 2 = 6 points
  expect(onRate).toHaveBeenCalledWith(6);
});

test("clicking left half of star 4 calls onRate with 7 (half star)", () => {
  const { onRate } = mount();
  const containers = node.querySelectorAll(".rating-star-container");
  const leftHit = containers[3]?.querySelector(".rating-star-half-left");
  act(() => {
    leftHit?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onRate).toHaveBeenCalledWith(7);
});

test("shows spherical loader during submission", () => {
  mount({ isSubmitting: true });
  const line = node.querySelector(".rating-prompt-spherical-line");
  expect(line).not.toBeNull();
});

test("closes via X button", () => {
  const { onClose } = mount();
  const close = node.querySelector(".rating-prompt-close");
  act(() => {
    close?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClose).toHaveBeenCalled();
});

test("closes via backdrop click", () => {
  const { onClose } = mount();
  const backdrop = node.querySelector(".rating-prompt-backdrop");
  act(() => {
    backdrop?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClose).toHaveBeenCalled();
});
