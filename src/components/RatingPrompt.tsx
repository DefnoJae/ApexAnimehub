import React, { useCallback, useEffect, useState } from "react";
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
  const [previewRating, setPreviewRating] = useState<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleStarClick = useCallback(
    (index: number, half: Half) => {
      if (isSubmitting) return;
      const rating = ratingForHalf(index, half);
      setPreviewRating(rating);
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

  return (
    <div className="rating-prompt-backdrop" onClick={onClose}>
      <div
        className="rating-prompt-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rating-prompt-heading"
        onClick={(event) => event.stopPropagation()}
      >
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
        <h2 id="rating-prompt-heading" className="rating-prompt-heading">
          What did you think?
        </h2>
        <p className="rating-prompt-anime-title">{title}</p>

        <div className="rating-prompt-stars">
          {Array.from({ length: STAR_COUNT }).map((_, i) => {
            const index = i + 1;
            const fill = starFill(previewRating, index);
            return (
              <div key={index} className="rating-star-container">
                <div className="rating-star">
                  <Star
                    size={26}
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth={2}
                    className="rating-star-outline"
                  />
                  <div
                    className={`rating-star-fill rating-star-fill-${fill}`}
                    aria-hidden="true"
                  >
                    <Star size={26} fill="currentColor" />
                  </div>
                </div>
                {(["left", "right"] as Half[]).map((half) => (
                  <div
                    key={half}
                    role="button"
                    tabIndex={isSubmitting ? -1 : 0}
                    aria-label={`${ratingForHalf(index, half)} out of 10`}
                    aria-disabled={isSubmitting}
                    className={`rating-star-hit rating-star-half-${half}`}
                    onMouseEnter={() => setPreviewRating(ratingForHalf(index, half))}
                    onMouseLeave={() => setPreviewRating(null)}
                    onClick={() => handleStarClick(index, half)}
                    onKeyDown={(event) =>
                      handleStarKeyDown(event, index, half)
                    }
                  />
                ))}
              </div>
            );
          })}
        </div>

        {previewRating != null && (
          <p className="rating-prompt-preview">{previewRating} / 10</p>
        )}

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
