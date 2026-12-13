export const OFFSET_LIMIT = 120;

export function clampOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, value));
}

export function calculateOffset(
  playbackSeconds: number,
  cueStartSeconds: number,
): number {
  if (!Number.isFinite(playbackSeconds) || !Number.isFinite(cueStartSeconds))
    return 0;
  return playbackSeconds - cueStartSeconds;
}

export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "00:00.0";
  const total = Math.max(0, Math.round(seconds * 10) / 10);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = (total % 60).toFixed(1);
  const mm = String(minutes).padStart(2, "0");
  const ss = rest.padStart(4, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatOffset(seconds: number): string {
  const value = Math.round((Number.isFinite(seconds) ? seconds : 0) * 10) / 10;
  if (Object.is(value, -0) || value === 0) return "0.0s";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}s`;
}

export function offsetStorageKey(
  animeId: number,
  episode: number,
  language: string,
  trackId: string,
): string {
  return `apex_signsync_offset_v1_${animeId}_${episode}_${language}_${trackId}`;
}

export function readSavedOffset(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return 0;
    return clampOffset(Number(raw));
  } catch {
    return 0;
  }
}

export function writeSavedOffset(key: string, value: number): void {
  try {
    const next = clampOffset(value);
    if (next === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, String(next));
  } catch {}
}

export function clearSavedOffset(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}
