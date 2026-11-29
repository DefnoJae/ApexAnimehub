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

function starHalf(index: number, half: "left" | "right") {
  const containers = node.querySelectorAll(".rating-star-container");
  return containers[index - 1]?.querySelector(`.rating-star-half-${half}`);
}

test("renders an accessible dialog with heading and anime title", () => {
  mount({ anime: makeAnime({ title: { english: "Ben-To" } }) });
  const dialog = node.querySelector('[role="dialog"]');
  expect(dialog).not.toBeNull();
  expect(dialog?.getAttribute("aria-modal")).toBe("true");
  expect(node.textContent).toContain("What did you think?");
  expect(node.textContent).toContain("Ben-To");
});

test("renders 5 stars with 10 accessible half-star targets", () => {
  mount();
  expect(node.querySelectorAll(".rating-star-outline")).toHaveLength(5);
  expect(node.querySelectorAll('[role="button"][aria-label]')).toHaveLength(10);
});

test("hovering a star lights up the matching fill and preview", () => {
  mount();
  act(() => {
    starHalf(4, "left")!.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true }),
    );
  });
  expect(node.querySelectorAll(".rating-star-fill-half")).toHaveLength(1);
  expect(node.querySelectorAll(".rating-star-fill-full")).toHaveLength(3);
  expect(node.querySelector(".rating-prompt-preview")?.textContent).toBe(
    "7 / 10",
  );
});

test("clicking a star calls onRate with the corresponding 10-point rating", () => {
  const { onRate } = mount();
  act(() => {
    starHalf(3, "right")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onRate).toHaveBeenCalledWith(6);
});

test("clicking left half of star 4 calls onRate with 7 (half star)", () => {
  const { onRate } = mount();
  act(() => {
    starHalf(4, "left")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onRate).toHaveBeenCalledWith(7);
});

test("a keyboard activation submits the rating", () => {
  const { onRate } = mount();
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
    (node.querySelector('[role="button"]') as HTMLElement).getAttribute(
      "aria-disabled",
    ),
  ).toBe("true");
});

test("clicking a star during submission does not submit again", () => {
  const { onRate } = mount({ isSubmitting: true });
  act(() => {
    starHalf(3, "right")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onRate).not.toHaveBeenCalled();
});

test("closes via X button", () => {
  const { onClose } = mount();
  act(() => {
    node
      .querySelector(".rating-prompt-close")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClose).toHaveBeenCalled();
});

test("closes via backdrop click", () => {
  const { onClose } = mount();
  act(() => {
    node
      .querySelector(".rating-prompt-backdrop")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClose).toHaveBeenCalled();
});

test("closes via Escape key", () => {
  const { onClose } = mount();
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(onClose).toHaveBeenCalled();
});
