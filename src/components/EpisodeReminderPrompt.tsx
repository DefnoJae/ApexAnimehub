import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellRing, X } from "lucide-react";
import type { CalendarRelease } from "../utils/animeSchedule";
import { animePage } from "../hooks/usePageRoute";
import { getDisplayTitle } from "../utils/schedule";
import "./dashboard.css";

interface EpisodeReminderAlert {
  key: string;
  title: string;
  coverImage?: string;
  episode: number;
  language: "sub" | "dub";
  animeId: number;
}

export function EpisodeReminderPrompt({
  alert,
  queueLength,
  onDismiss,
  onOpen,
}: {
  alert: EpisodeReminderAlert | null;
  queueLength: number;
  onDismiss: () => void;
  onOpen: (alert: EpisodeReminderAlert) => void;
}) {
  if (!alert) return null;
  const title = alert.title || "Anime";

  return (
    <div className="rating-prompt-backdrop">
      <div className="rating-prompt-drawer episode-alert-drawer" role="region" aria-label="Episode reminder">
        <div className="rating-prompt-close-wrap">
          <button
            className="rating-prompt-close"
            aria-label="Close episode reminder"
            title="Close"
            onClick={onDismiss}
          >
            <X size={20} />
          </button>
        </div>

        <div className="rating-prompt-layout">
          <div className="rating-prompt-poster episode-alert-poster">
            {alert.coverImage ? (
              <img src={alert.coverImage} alt={`Cover art for ${title}`} />
            ) : (
              <div className="rating-prompt-poster-placeholder" aria-hidden="true" />
            )}
          </div>

          <div className="rating-prompt-content">
            <h2 className="rating-prompt-heading">New episode is out{queueLength > 1 ? ` (${queueLength})` : ""}</h2>
            <a
              className="rating-prompt-anime-title"
              href={animePage(alert.animeId)}
              title={title}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onOpen(alert);
              }}
            >
              {title}
            </a>
            <p className="episode-alert-copy">Episode {alert.episode} · {alert.language.toUpperCase()}</p>
            <button
              type="button"
              className="episode-alert-details"
              onClick={() => onOpen(alert)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5" />
                <path d="M12 7h.01" />
              </svg>
              Details
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
