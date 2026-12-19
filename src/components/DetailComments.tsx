import React, { useEffect, useMemo, useState } from "react";
import { Star, X } from "lucide-react";
import { fetchMalReviews, MalReview } from "../utils/malReviews";

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "MAL review";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function excerpt(text: string, max = 220) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return { text: clean, cut: false };
  return { text: clean.slice(0, max).trimEnd() + "…", cut: true };
}

export function DetailComments({ malId }: { malId?: number }) {
  const [reviews, setReviews] = useState<MalReview[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [active, setActive] = useState<MalReview | null>(null);

  useEffect(() => {
    setReviews([]);
    setPage(1);
    setHasNextPage(false);
    setActive(null);
  }, [malId]);

  useEffect(() => {
    if (!malId) {
      setStatus("ready");
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setStatus("loading");
    void fetchMalReviews(malId, page, controller.signal)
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
  }, [malId, page]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [active]);

  const items = useMemo(() => reviews, [reviews]);

  if (!malId) {
    return <p className="detail-comments-state">Comments are unavailable because this anime has no MyAnimeList ID.</p>;
  }

  return (
    <div className="detail-comments">
      <div className="detail-comments-head">
        <div>
          <h3>Reviews from MyAnimeList</h3>
          <p>Click a card to read the full review.</p>
        </div>
        <span className="detail-comments-source">Source: MyAnimeList</span>
      </div>

      {status === "error" && items.length === 0 && (
        <p className="detail-comments-state">Could not load MAL reviews right now.</p>
      )}
      {status === "loading" && items.length === 0 && (
        <p className="detail-comments-state">Loading reviews…</p>
      )}
      {status === "ready" && items.length === 0 && (
        <p className="detail-comments-state">No reviews found for this anime yet.</p>
      )}

      {items.length > 0 && (
        <div className="detail-comments-grid">
          {items.map((review) => {
            const preview = excerpt(review.text);
            return (
              <button
                key={review.id || review.user + review.date}
                type="button"
                className={"detail-comment-card" + (review.spoiler ? " is-spoiler" : "")}
                onClick={() => setActive(review)}
                aria-label={`Open review by ${review.user}`}
              >
                <div className="detail-comment-top">
                  <div className="detail-comment-avatar" aria-hidden="true">
                    {review.avatar ? <img src={review.avatar} alt="" loading="lazy" /> : <span>{review.user.slice(0, 1).toUpperCase()}</span>}
                  </div>
                  <div className="detail-comment-meta">
                    <span className="detail-comment-user">{review.user}</span>
                    <span className="detail-comment-date">{formatDate(review.date)}</span>
                  </div>
                  <div className="detail-comment-score" aria-label={review.score == null ? "No score" : `Score ${review.score} out of 10`}>
                    <Star size={12} />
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
                  <span>MyAnimeList review</span>
                  <span className="detail-comment-open">Open full review</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {hasNextPage && (
        <div className="detail-comments-actions">
          <button
            type="button"
            className="detail-comments-more"
            onClick={() => setPage((p) => p + 1)}
            disabled={status === "loading"}
          >
            {status === "loading" ? "Loading…" : "Load more"}
          </button>
        </div>
      )}

      {active && (
        <div className="detail-comment-overlay" role="dialog" aria-modal="true" aria-label={`Review by ${active.user}`} onClick={(e) => { if (e.target === e.currentTarget) setActive(null); }}>
          <div className="detail-comment-overlay-card">
            <div className="detail-comment-overlay-head">
              <div className="detail-comment-overlay-user">
                <div className="detail-comment-avatar" aria-hidden="true">
                  {active.avatar ? <img src={active.avatar} alt="" /> : <span>{active.user.slice(0, 1).toUpperCase()}</span>}
                </div>
                <div>
                  <h3>{active.user}</h3>
                  <p>MyAnimeList review · {formatDate(active.date)}</p>
                </div>
              </div>
              <button type="button" className="detail-comment-overlay-close" aria-label="Close review" onClick={() => setActive(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="detail-comment-overlay-scroll">

              <div className="detail-comment-score detail-comment-score-overlay">
                <Star size={13} />
                {active.score == null ? "No score" : `${active.score} / 10`}
              </div>
              <p className="detail-comment-overlay-text">{active.text}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
