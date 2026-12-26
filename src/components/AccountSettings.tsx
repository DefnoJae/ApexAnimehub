import { BookOpen, RefreshCw, X } from "lucide-react";
import { StyledSelect } from "./StyledSelect";
import React from "react";
import { useStoriesVisible } from "../hooks/useStoriesVisible";
import { useRatingSource, RatingSource } from "../hooks/useRatingSource";
import type { useAccounts } from "../hooks/useAccounts";
import "./accountSettings.css";

function ProviderLogo({ provider }: { provider: "anilist" | "mal" }) {
  if (provider === "mal") {
    return (
      <span className="account-logo account-logo-mal" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M8.273 7.247v8.423l-2.103-.003v-5.216l-2.03 2.404-1.989-2.458-.02 5.285H.001L0 7.247h2.203l1.865 2.545 2.015-2.546 2.19.001zm8.628 2.069l.025 6.335h-2.365l-.008-2.871h-2.8c.07.499.21 1.266.417 1.779.155.381.298.751.583 1.128l-1.705 1.125c-.349-.636-.622-1.337-.878-2.082a9.296 9.296 0 0 1-.507-2.179c-.085-.75-.097-1.471.107-2.212a3.908 3.908 0 0 1 1.161-1.866c.313-.293.749-.5 1.1-.687.351-.187.743-.264 1.107-.359a7.405 7.405 0 0 1 1.191-.183c.398-.034 1.107-.066 2.39-.028l.545 1.749H14.51c-.593.008-.878.001-1.341.209a2.236 2.236 0 0 0-1.278 1.92l2.663.033.038-1.81h2.309zm3.992-2.099v6.627l3.107.032-.43 1.775h-4.807V7.187l2.13.03z" />
        </svg>
      </span>
    );
  }
  return (
    <span className="account-logo account-logo-anilist" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path
          fill="#3f9ce4"
          d="M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101z"
        />
        <path
          fill="#ffffff"
          d="M11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z"
        />
      </svg>
    </span>
  );
}

export function AccountSettings({
  accounts,
  onClose,
}: {
  accounts: ReturnType<typeof useAccounts>;
  onClose: () => void;
}) {
  const [storiesVisible, setStoriesVisible] = useStoriesVisible();
  const [ratingSource, setRatingSource] = useRatingSource();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account settings"
      className="account-settings-backdrop"
    >
      <div className="account-settings-panel">
        <div className="account-settings-header">
          <h2 className="account-settings-title">Account settings</h2>
          <button
            onClick={onClose}
            aria-label="Close account settings"
            className="account-settings-close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="account-settings-intro">
          Connect your accounts to update your lists from anime details and the
          player.
        </p>
        <div className="account-settings-cards">
          {(["anilist", "mal"] as const).map((provider) => {
            const status = accounts.checking
              ? { label: "Checking…", tone: "checking" }
              : !accounts.configured[provider]
                ? {
                    label: "Not configured on this deployment",
                    tone: "setup",
                  }
                : accounts.connected[provider]
                  ? { label: "Connected", tone: "connected" }
                  : { label: "Disconnected", tone: "disconnected" };
            return (
              <div key={provider} className="account-provider-card">
                <div className="account-provider-info">
                  <ProviderLogo provider={provider} />
                  <div>
                    <p className="account-provider-name">
                      {provider === "mal" ? "MyAnimeList" : "AniList"}
                    </p>
                    <span
                      className={`account-status account-status-${status.tone}`}
                    >
                      <span className="account-status-dot" />
                      {status.label}
                    </span>
                  </div>
                </div>
                {accounts.connected[provider] ? (
                  <button
                    disabled={accounts.busy}
                    onClick={() => void accounts.disconnect(provider)}
                    className="account-action account-action-disconnect"
                  >
                    Disconnect
                  </button>
                ) : accounts.configured[provider] ? (
                  <a
                    className="account-action account-action-connect"
                    href={
                      provider === "anilist"
                        ? "/api/oauth/anilist/implicit"
                        : "/api/oauth/" + provider + "/start"
                    }
                  >
                    Connect
                  </a>
                ) : (
                  <span className="account-setup-note">Setup required</span>
                )}
              </div>
            );
          })}
        </div>
        <label className="account-settings-option">
          <input
            type="checkbox"
            className="account-settings-checkbox"
            checked={accounts.autoSync}
            onChange={accounts.toggleAutoSync}
          />
          <span>
            <span className="account-settings-option-label">
              Sync watching automatically
            </span>
            <p className="account-settings-helper">
              An episode updates your connected lists only after playback
              reaches 80%. Skipping episodes does not record them as watched.
            </p>
          </span>
        </label>
        <label className="account-settings-option">
          <input
            type="checkbox"
            className="account-settings-checkbox"
            checked={storiesVisible}
            onChange={(event) => setStoriesVisible(event.target.checked)}
          />
          <span className="account-settings-option-label">
            Show following activity stories
          </span>
        </label>
        <label className="account-settings-ratings">
          <span className="account-settings-ratings-label">Public ratings</span>
          <StyledSelect
            aria-label="Rating source"
            leadingIcon={<BookOpen size={18} aria-hidden="true" />}
            value={ratingSource}
            onChange={(event) =>
              setRatingSource(event.target.value as RatingSource)
            }
          >
            <option value="anilist">AniList</option>
            <option value="mal">MyAnimeList</option>
            <option value="both">Both</option>
          </StyledSelect>
        </label>
        {accounts.loginNotice && (
          <p role="status" className="account-settings-notice account-settings-notice-info">
            {accounts.loginNotice}
          </p>
        )}
        {accounts.accountError && (
          <p role="alert" className="account-settings-notice account-settings-notice-error">
            {accounts.accountError}
          </p>
        )}
        <div className="account-settings-divider" />
        <button className="account-settings-refresh" onClick={() => void accounts.refresh()}>
          <RefreshCw size={18} aria-hidden="true" />
          Refresh connections
        </button>
      </div>
    </div>
  );
}
