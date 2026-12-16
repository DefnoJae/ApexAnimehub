import React, { RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquare, X } from "lucide-react";

const DISQUS_SHORTNAME = process.env.REACT_APP_DISQUS_SHORTNAME || "apexanimehub";

declare global {
  interface Window {
    DISQUS?: { reset: (opts: { reload: boolean; config: () => void }) => void };
    disqus_config?: () => void;
  }
}

export function EpisodeComments({
  animeId,
  episode,
  audio,
  title,
  root,
}: {
  animeId: number;
  episode: number;
  audio: "sub" | "dub";
  title: string;
  root: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const threadId = `anime-${animeId}-ep-${episode}-${audio}`;
  const threadUrl = `https://apexanime.pages.dev/anime/${animeId}/episode/${episode}?audio=${audio}`;
  const threadTitle = `${title} - Episode ${episode} (${audio === "dub" ? "Dub" : "Sub"})`;

  useEffect(() => {
    if (open) close.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || !box.current) return;
    if (!DISQUS_SHORTNAME) return;

    const config = function (this: { page: { identifier: string; url: string; title: string } }) {
      this.page.identifier = threadId;
      this.page.url = threadUrl;
      this.page.title = threadTitle;
    };

    if (window.DISQUS) {
      window.DISQUS.reset({ reload: true, config });
      return;
    }

    window.disqus_config = config as unknown as () => void;
    const existing = document.querySelector<HTMLScriptElement>("script[data-disqus-embed]");
    if (existing) {
      existing.addEventListener(
        "load",
        () => {
          if (window.DISQUS) window.DISQUS.reset({ reload: true, config });
        },
        { once: true },
      );
      return;
    }
    const script = document.createElement("script");
    script.src = `https://${DISQUS_SHORTNAME}.disqus.com/embed.js`;
    script.async = true;
    script.setAttribute("data-disqus-embed", "true");
    script.setAttribute("data-timestamp", String(Date.now()));
    (document.head || document.body).appendChild(script);
  }, [open, threadId, threadUrl, threadTitle]);

  return (
    <>
      <button
        type="button"
        className={`player-header-icon${open ? " is-active" : ""}`}
        aria-label={open ? "Close comments" : "Open comments"}
        aria-pressed={open}
        title="Comments"
        onClick={() => setOpen((v) => !v)}
      >
        <MessageSquare size={18} aria-hidden="true" />
      </button>
      {root.current &&
        open &&
        createPortal(
          <section className="signsync-panel episode-comments-panel" role="dialog" aria-label="Episode comments">
            <header>
              <h2>Comments</h2>
              <button ref={close} type="button" aria-label="Close comments" onClick={() => setOpen(false)}>
                <X size={14} />
              </button>
            </header>
            <p className="episode-comments-meta">
              Episode {episode} · {audio === "dub" ? "Dub" : "Sub"}
            </p>
            {DISQUS_SHORTNAME ? (
              <div className="episode-comments-body">
                <div id="disqus_thread" ref={box} />
              </div>
            ) : (
              <p className="episode-comments-empty">Comments are unavailable.</p>
            )}
          </section>,
          root.current,
        )}
    </>
  );
}
