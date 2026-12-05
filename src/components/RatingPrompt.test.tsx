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
  document.body.appendChild(node);
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
});

function mount(props: {
  anime?: LibraryAnime;
  onRate?: (rating: number) => Promise<void>;
  onClose?: () => void;
  onOpenDetails?: () => void;
  isSubmitting?: boolean;
} = {}) {
  const onRate = props.onRate ?? (jest.fn().mockResolvedValue(undefined));
  const onClose = props.onClose ?? jest.fn();
  const onOpenDetails = props.onOpenDetails ?? jest.fn();
  act(() => {
    root.render(
      <RatingPrompt
        anime={props.anime ?? makeAnime()}
        onRate={onRate}
        onClose={onClose}
        isSubmitting={props.isSubmitting ?? false}
        onOpenDetails={onOpenDetails}
      />,
    );
  });
  return { onRate, onClose, onOpenDetails };
}

function starHalf(index: number, half: "left" | "right") {
  const containers = node.querySelectorAll(".rating-star-container");
  return containers[index - 1]?.querySelector(`.rating-star-half-${half}`);
}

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

function leaveStars() {
  act(() => {
    starsRow().dispatchEvent(
      new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }),
    );
  });
}

test("renders an accessible dialog with heading and anime title", () => {
  mount({ anime: makeAnime({ title: { english: "Ben-To" } }) });
  const dialog = node.querySelector('[role="dialog"]');
  expect(dialog).not.toBeNull();
  expect(dialog?.getAttribute("aria-modal")).toBeNull();
  expect(node.textContent).toContain("What did you think?");
  expect(node.textContent).toContain("Ben-To");
});

test("renders 5 stars with 10 accessible half-star targets", () => {
  mount();
  expect(node.querySelectorAll(".rating-star-outline")).toHaveLength(5);
  expect(node.querySelectorAll('[role="button"][aria-label]')).toHaveLength(10);
});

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

test("anime title links to its detail page and exposes the full title on hover", () => {
  mount({
    anime: makeAnime({
      id: 42,
      title: {
        english: "The Extremely Long Title That Will Not Fit In The Card",
        romaji: "短い別名",
      },
    }),
  });
  const link = node.querySelector(".rating-prompt-anime-title") as HTMLAnchorElement;
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe("/anime/42");
  expect(link.getAttribute("title")).toBe(
    "The Extremely Long Title That Will Not Fit In The Card",
  );
  expect(link.textContent).toBe(
    "The Extremely Long Title That Will Not Fit In The Card",
  );
});

test("clicking the title opens the anime through the app router", () => {
  const { onOpenDetails } = mount();
  act(() => {
    node
      .querySelector<HTMLAnchorElement>(".rating-prompt-anime-title")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  expect(onOpenDetails).toHaveBeenCalledTimes(1);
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

  leaveStars();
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
  leaveStars();
  movePointer(5, "left", 180);
  expect(node.querySelector(".rating-prompt-tooltip")?.textContent).toBe(
    "9 / 10",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);

  leaveStars();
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

test("clears the keyboard preview when focus leaves the star row", () => {
  mount();
  act(() => {
    (starHalf(2, "right") as HTMLElement).focus();
  });
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);

  act(() => {
    starsRow().dispatchEvent(
      new FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: document.body,
      }),
    );
  });
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);
  expect(node.querySelectorAll(".rating-star-fill-full")).toHaveLength(0);
});

test("keeps the keyboard preview while focus moves between star halves", () => {
  mount();
  act(() => {
    (starHalf(2, "right") as HTMLElement).focus();
  });

  act(() => {
    starHalf(2, "right")!.dispatchEvent(
      new FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: starHalf(3, "left"),
      }),
    );
  });
  expect(node.querySelector(".rating-prompt-tooltip")?.textContent).toBe(
    "4 / 10",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(true);
});

test("shows countdown ring around the X during submission and disables star targets", () => {
  mount({ isSubmitting: true });
  expect(node.querySelector(".rating-prompt-countdown-line")).not.toBeNull();
  expect(node.querySelector('[role="status"]')?.textContent).toContain(
    "Recording your rating",
  );
  expect(
    node
      .querySelector(".rating-prompt-tooltip")!
      .classList.contains("rating-prompt-tooltip-visible"),
  ).toBe(false);
  const close = node.querySelector(".rating-prompt-close") as HTMLButtonElement;
  expect(close).not.toBeNull();
  expect(close.disabled).toBe(true);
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

test("backdrop click leaves the prompt open", () => {
  const { onClose } = mount();
  act(() => {
    node
      .querySelector(".rating-prompt-backdrop")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClose).not.toHaveBeenCalled();
});

test("Escape leaves the prompt open", () => {
  const { onClose } = mount();
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(onClose).not.toHaveBeenCalled();
});
