import React, { useCallback, useState } from "react";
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

/** Map a 10-point rating to star fill state per star index (1-based). */
function starFill(rating: number | null, index: number): "full" | "half" | "none" {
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

  const handleRate = useCallback(
    (rating: number) => {
      void onRate(rating);
    },
    [onRate],
  );

  const handleStarMouseEnter = useCallback(
    (index: number, half: "left" | "right") => {
      const base = (index - 1) * POINTS_PER_STAR;
      setPreviewRating(half === "left" ? base + 1 : base + POINTS_PER_STAR);
    },
    [],
  );

  const handleStarMouseLeave = useCallback(() => {
    setPreviewRating(null);
  }, []);

  const handleStarClick = useCallback(
    (index: number, half: "left" | "right") => {
      const base = (index - 1) * POINTS_PER_STAR;
      handleRate(half === "left" ? base + 1 : base + POINTS_PER_STAR);
    },
    [handleRate],
  );

  const ratingToShow = previewRating ?? null;
  const title = anime.title?.english || anime.title?.romaji || "Anime";

  return (
    <div className="rating-prompt-backdrop" onClick={onClose}>
      <div
        className="rating-prompt-drawer"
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
        <h2 className="rating-prompt-heading">What did you think?</h2>
        <p className="rating-prompt-anime-title">{title}</p>

        <div className="rating-prompt-stars">
          {Array.from({ length: STAR_COUNT }).map((_, i) => {
            const index = i + 1;
            return (
              <div
                key={index}
                className="rating-star-container"
              >
                <div
                  className="rating-star-hit"
                  onMouseEnter={() => handleStarMouseEnter(index, "right")}
                  onMouseLeave={handleStarMouseLeave}
                  onClick={() => handleStarClick(index, "right")}
                />
                <div className="rating-star">
                  <Star
                    size={26}
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth={2}
                    className="rating-star-outline"
                  />
                  <div
                    className={`rating-star-fill rating-star-fill-${starFill(ratingToShow, index)}`}
                    aria-hidden="true"
                  >
                    <Star size={26} fill="currentColor" />
                  </div>
                </div>
                <div
                  className="rating-star-half-hit rating-star-half-left"
                  onMouseEnter={() => handleStarMouseEnter(index, "left")}
                  onMouseLeave={handleStarMouseLeave}
                  onClick={() => handleStarClick(index, "left")}
                />
              </div>
            );
          })}
        </div>

        {ratingToShow != null && (
          <p className="rating-prompt-preview">{ratingToShow} / 10</p>
        )}

        {isSubmitting ? (
          <div className="rating-prompt-loading">
            <div className="rating-prompt-spherical">
              <svg viewBox="0 0 32 32">
                <circle
                  className="rating-prompt-spherical-line"
                  cx="16"
                  cy="16"
                  r="14"
                />
              </svg>
            </div>
            <span className="rating-prompt-loading-text">
              Recording your rating…
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
