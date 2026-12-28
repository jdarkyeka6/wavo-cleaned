// Coarse, in-memory foreground-session measurement. No persistent event trail.
export const MIN_SESSION_SECONDS = 30;
export const MAX_SESSION_SECONDS = 7200;

export function completedSessionSeconds(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const seconds = Math.min(MAX_SESSION_SECONDS, Math.floor((end - start) / 30000) * 30);
  return seconds >= MIN_SESSION_SECONDS ? seconds : null;
}

export function createForegroundSessionTracker({ now, report }) {
  let startedAt = null;
  return {
    show() {
      if (startedAt === null) startedAt = now();
    },
    hide() {
      if (startedAt === null) return;
      const start = startedAt;
      startedAt = null;
      const seconds = completedSessionSeconds(start, now());
      if (seconds !== null) report(seconds);
    },
    cancel() {
      startedAt = null;
    },
  };
}
