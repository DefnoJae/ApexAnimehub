import React, { useCallback, useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import type { LibraryAnime } from "../hooks/useLibrary";

interface RatingPromptProps {
  anime: LibraryAnime;
  onRate: (rating: number) => Promise<void>;
  onClose: () => void;
  isSubmitting: boolean;
}

const STAR_COUNT = 5;
const POINTS_PER_STAR = 2;
type Half = "left" | "right";

/** Translate a half-star target into the underlying 10-point score. */
function ratingForHalf(index: number, half: Half): number {
  const base = (index - 1) * POINTS_PER_STAR;
  return half === "left" ? base + 1 : base + POINTS_PER_STAR;
}

/** Map a 10-point rating to star fill state per star index (1-based). */
function starFill(
  rating: number | null,
  index: number,
): "full" | "half" | "none" {
  if (rating == null) return "none";
  const maxPoints = index * POINTS_PER_STAR;
  const minPoints = (index - 1) * POINTS_PER_STAR + 1;
  if (rating >= maxPoints) return "full";
  if (rating >= minPoints) return "half";
  return "none";
}

export function RatingPrompt({
  anime,
  onRate,
  onClose,
  isSubmitting,
}: RatingPromptProps) {
  const [selectedRating, setSelectedRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [tooltipRating, setTooltipRating] = useState<number | null>(null);
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);
  const [suppressHoverUntilLeave, setSuppressHoverUntilLeave] = useState(false);
  const starsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const showTooltip = useCallback((rating: number, x: number) => {
    const rect = starsRef.current?.getBoundingClientRect();
    const boundedX =
      rect && rect.width > 52 ? Math.min(Math.max(x, 26), rect.width - 26) : x;
    setHoverRating(rating);
    setTooltipRating(rating);
    setTooltipLeft(boundedX);
  }, []);

  const setTooltipFromPointer = useCallback(
    (event: React.MouseEvent<HTMLDivElement>, rating: number) => {
      if (isSubmitting || suppressHoverUntilLeave) return;
      const rect = starsRef.current?.getBoundingClientRect();
      const x = rect ? event.clientX - rect.left : event.clientX;
      showTooltip(rating, x);
    },
    [isSubmitting, suppressHoverUntilLeave, showTooltip],
  );

  const setTooltipFromFocus = useCallback(
    (event: React.FocusEvent<HTMLDivElement>, rating: number) => {
      if (isSubmitting) return;
      const rect = starsRef.current?.getBoundingClientRect();
      const targetRect = event.currentTarget.getBoundingClientRect();
      const x = rect ? targetRect.left + targetRect.width / 2 - rect.left : 0;
      showTooltip(rating, x);
    },
    [isSubmitting, showTooltip],
  );

  const handleStarsMouseLeave = useCallback(() => {
    setHoverRating(null);
    setSuppressHoverUntilLeave(false);
  }, []);

  const handleStarsBlur = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget as Node | null;
      if (next && event.currentTarget.contains(next)) return;
      setHoverRating(null);
    },
    [],
  );

  const handleStarClick = useCallback(
    (index: number, half: Half) => {
      if (isSubmitting) return;
      const rating = ratingForHalf(index, half);
      setSelectedRating(rating);
      setHoverRating(null);
      setTooltipRating(rating);
      setSuppressHoverUntilLeave(true);
      void onRate(rating).catch(() => {});
    },
    [isSubmitting, onRate],
  );

  const handleStarKeyDown = useCallback(
    (event: React.KeyboardEvent, index: number, half: Half) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleStarClick(index, half);
      }
    },
    [handleStarClick],
  );

  const title = anime.title?.english || anime.title?.romaji || "Anime";
  const posterUrl = anime.coverImage?.extraLarge;
  const displayRating = hoverRating ?? selectedRating;
  const tooltipVisible = hoverRating != null && !isSubmitting;

  return (
    <div className="rating-prompt-backdrop" onClick={onClose}>
      <div
        className="rating-prompt-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rating-prompt-heading"
        onClick={(event) => event.stopPropagation()}
      >
        {!isSubmitting ? (
          <button
            className="rating-prompt-close"
            aria-label="Close rating prompt"
            onClick={(event) => {
              event.stopPropagation();
              onClose();
            }}
          >
            <X size={20} />
          </button>
        ) : null}

        <div className="rating-prompt-layout">
          <div className="rating-prompt-poster">
            {posterUrl ? (
              <img src={posterUrl} alt={`Cover art for ${title}`} />
            ) : (
              <div
                className="rating-prompt-poster-placeholder"
                aria-hidden="true"
              />
            )}
          </div>

          <div className="rating-prompt-content">
            <h2 id="rating-prompt-heading" className="rating-prompt-heading">
              What did you think?
            </h2>
            <p className="rating-prompt-anime-title">{title}</p>

            <div
              className="rating-prompt-stars"
              ref={starsRef}
              onMouseLeave={handleStarsMouseLeave}
              onBlur={handleStarsBlur}
            >
              {Array.from({ length: STAR_COUNT }).map((_, i) => {
                const index = i + 1;
                const fill = starFill(displayRating, index);
                return (
                  <div key={index} className="rating-star-container">
                    <div className="rating-star">
                      <Star
                        size={32}
                        fill="transparent"
                        stroke="currentColor"
                        strokeWidth={2}
                        className="rating-star-outline"
                      />
                      <div
                        className={`rating-star-fill rating-star-fill-${fill}`}
                        aria-hidden="true"
                      >
                        <Star size={32} fill="currentColor" />
                      </div>
                    </div>
                    {(["left", "right"] as Half[]).map((half) => {
                      const rating = ratingForHalf(index, half);
                      return (
                        <div
                          key={half}
                          role="button"
                          tabIndex={isSubmitting ? -1 : 0}
                          aria-label={`${rating} out of 10`}
                          aria-disabled={isSubmitting}
                          className={`rating-star-hit rating-star-half-${half}`}
                          onMouseEnter={(event) =>
                            setTooltipFromPointer(event, rating)
                          }
                          onMouseMove={(event) =>
                            setTooltipFromPointer(event, rating)
                          }
                          onFocus={(event) =>
                            setTooltipFromFocus(event, rating)
                          }
                          onClick={() => handleStarClick(index, half)}
                          onKeyDown={(event) =>
                            handleStarKeyDown(event, index, half)
                          }
                        />
                      );
                    })}
                  </div>
                );
              })}

              <div
                className={`rating-prompt-tooltip${
                  tooltipVisible ? " rating-prompt-tooltip-visible" : ""
                }`}
                style={{ left: tooltipLeft ?? 0 }}
                aria-hidden="true"
              >
                {tooltipRating ?? 0} / 10
              </div>
            </div>
          </div>
        </div>

        {isSubmitting ? (
          <div className="rating-prompt-loading">
            <div className="rating-prompt-spherical">
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <circle
                  className="rating-prompt-spherical-line"
                  cx="16"
                  cy="16"
                  r="14"
                />
              </svg>
            </div>
            <span className="rating-prompt-loading-text" role="status">
              Recording your rating…
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
