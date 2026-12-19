import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Star, X } from "lucide-react";
import { fetchAnimeReviews, type AnimeReview } from "../utils/animeReviews";

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "AniList review";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function excerpt(text: string, max = 220) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return { text: clean, cut: false };
  return { text: clean.slice(0, max).trimEnd() + "…", cut: true };
}

export function DetailComments({ anilistId }: { anilistId?: number }) {
  const [reviews, setReviews] = useState<AnimeReview[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [page, setPage] = useState(1);
  const [retryCount, setRetryCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [active, setActive] = useState<AnimeReview | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setReviews([]);
    setPage(1);
    setRetryCount(0);
    setHasNextPage(false);
    setActive(null);
  }, [anilistId]);

  useEffect(() => {
    if (!anilistId) {
      setStatus("ready");
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setStatus("loading");
    void fetchAnimeReviews(anilistId, page, controller.signal)
      .then((value) => {
        if (cancelled) return;
        setReviews((prev) => (page === 1 ? value.reviews : [...prev, ...value.reviews]));
        setHasNextPage(!!value.pagination?.hasNextPage);
        setStatus("ready");
      })
      .catch((error) => {
        if (cancelled || (error instanceof Error && error.name === "AbortError")) return;
        setStatus("error");
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [anilistId, page, retryCount]);

  const closeReview = useCallback(() => {
    setActive(null);
    window.requestAnimationFrame(() => openerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeReview();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    closeButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [active, closeReview]);

  function retryOrLoadMore() {
    if (status === "error") setRetryCount((count) => count + 1);
    else setPage((currentPage) => currentPage + 1);
  }

  if (!anilistId) {
    return <p className="detail-comments-state">Comments are unavailable for this anime.</p>;
  }

  return (
    <div className="detail-comments">
      <div className="detail-comments-head">
        <div>
          <h3>Reviews from AniList</h3>
          <p>Click a card to read the full review.</p>
        </div>
        <span className="detail-comments-source">Source: AniList</span>
      </div>

      {status === "error" && (
        <p className="detail-comments-state" role="alert">
          {reviews.length
            ? "Could not load more reviews. Please try again."
            : "Could not load reviews right now."}
        </p>
      )}
      {status === "loading" && reviews.length === 0 && (
        <p className="detail-comments-state" role="status">Loading reviews...</p>
      )}
      {status === "ready" && reviews.length === 0 && (
        <p className="detail-comments-state">AniList has no reviews for this anime yet.</p>
      )}

      {reviews.length > 0 && (
        <div className="detail-comments-grid">
          {reviews.map((review) => {
            const preview = excerpt(review.text);
            return (
              <button
                key={review.id || review.user + review.date}
                type="button"
                className={"detail-comment-card" + (review.spoiler ? " is-spoiler" : "")}
                onClick={(event) => {
                  openerRef.current = event.currentTarget;
                  setActive(review);
                }}
                aria-label={`Open review by ${review.user}`}
              >
                <div className="detail-comment-top">
                  <div className="detail-comment-meta">
                    <span className="detail-comment-user">{review.user}</span>
                    <span className="detail-comment-date">{formatDate(review.date)}</span>
                  </div>
                  <div className="detail-comment-score" aria-label={review.score == null ? "No score" : `Score ${review.score} out of 10`}>
                    <Star size={12} aria-hidden="true" />
                    {review.score == null ? "—" : `${review.score}/10`}
                  </div>
                </div>
                <div className="detail-comment-body">
                  <p className="detail-comment-text">
                    {preview.text} {preview.cut ? <span className="detail-comment-more">Read more</span> : null}
                  </p>
                  {review.spoiler && <div className="detail-comment-spoiler-mask" aria-hidden="true" />}
                </div>
                <div className="detail-comment-foot">
                  <span>AniList review</span>
                  <span className="detail-comment-open">Open full review</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {(hasNextPage || (status === "error" && reviews.length > 0)) && (
        <div className="detail-comments-actions">
          <button
            type="button"
            className="detail-comments-more"
            onClick={retryOrLoadMore}
            disabled={status === "loading"}
          >
            {status === "loading" ? "Loading..." : status === "error" ? "Retry" : "Load more"}
          </button>
        </div>
      )}
      {status === "error" && reviews.length === 0 && (
        <div className="detail-comments-actions">
          <button type="button" className="detail-comments-more" onClick={retryOrLoadMore}>Try again</button>
        </div>
      )}

      {active && createPortal(
        <div
          className="detail-comment-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Review by ${active.user}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeReview();
          }}
        >
          <div className="detail-comment-overlay-card">
            <div className="detail-comment-overlay-head">
              <div className="detail-comment-overlay-user">
                <div>
                  <h3>{active.user}</h3>
                  <p>{"AniList review \u00b7 "}{formatDate(active.date)}</p>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="detail-comment-overlay-close"
                aria-label="Close review"
                onClick={closeReview}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="detail-comment-overlay-scroll">
              <div className="detail-comment-score detail-comment-score-overlay">
                <Star size={13} aria-hidden="true" />
                {active.score == null ? "No score" : `${active.score} / 10`}
              </div>
              <p className="detail-comment-overlay-text">{active.text}</p>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
