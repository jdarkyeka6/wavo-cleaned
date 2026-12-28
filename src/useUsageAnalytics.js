import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";
import { createForegroundSessionTracker } from "./lib/foregroundSession.js";

// Optional first-party analytics; the database separately verifies consent.
// Only completed visible episodes are measured. No background timer or event log.
function isSupportSession() {
  try { return Boolean(sessionStorage.getItem("wavo_support_session")); }
  catch { return true; }
}

export function useUsageAnalytics(userId) {
  const [state, setState] = useState({ userId: null, enabled: false, loading: false, error: "" });
  const currentUser = useRef(userId);
  const choiceVersion = useRef(0);
  currentUser.current = userId;

  useEffect(() => {
    let cancelled = false;
    const version = ++choiceVersion.current;
    setState({ userId, enabled: false, loading: Boolean(userId), error: "" });
    if (!userId) return;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("get_usage_duration_consent");
        if (cancelled || version !== choiceVersion.current) return;
        setState({ userId, enabled: !error && data === true, loading: false, error: error ? "Session analytics is unavailable." : "" });
      } catch {
        if (!cancelled && version === choiceVersion.current)
          setState({ userId, enabled: false, loading: false, error: "Session analytics is unavailable." });
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const enabled = Boolean(userId && state.userId === userId && state.enabled && !state.loading);
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    // Do not count staff support sessions as ordinary app usage.
    if (isSupportSession()) return;
    let active = true;
    const tracker = createForegroundSessionTracker({
      now: () => performance.now(),
      report: async (seconds) => {
        if (!active || currentUser.current !== userId || isSupportSession()) return;
        try {
          const { data } = await supabase.auth.getSession();
          if (!active || currentUser.current !== userId || data?.session?.user?.id !== userId) return;
          await supabase.rpc("report_usage_duration", { p_seconds: seconds });
        } catch {
          // Best effort: analytics must never interfere with messaging.
        }
      },
    });
    const syncVisibility = () => {
      if (document.visibilityState === "visible") tracker.show();
      else tracker.hide();
    };
    const onPageHide = () => tracker.hide();
    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", syncVisibility);
    syncVisibility();
    return () => {
      active = false;
      tracker.cancel();
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", syncVisibility);
    };
  }, [enabled, userId]);

  async function setEnabled(next) {
    if (!userId || state.userId !== userId || state.loading) return;
    const version = ++choiceVersion.current;
    // Stop collecting locally immediately, even if disabling on the server fails.
    setState({ userId, enabled: false, loading: true, error: "" });
    try {
      const { data, error } = await supabase.rpc("set_usage_duration_consent", { p_enabled: next });
      if (currentUser.current !== userId || version !== choiceVersion.current) return;
      setState({ userId, enabled: !error && data === true, loading: false, error: error ? "Could not save your preference. Please retry." : "", retryChoice: error ? next : null });
    } catch {
      if (currentUser.current === userId && version === choiceVersion.current)
        setState({ userId, enabled: false, loading: false, error: "Could not save your preference. Please retry.", retryChoice: next });
    }
  }

  return {
    enabled,
    // Keep the initial/unknown state unavailable until the server responds.
    loading: state.userId !== userId || state.loading,
    error: state.userId === userId ? state.error : "",
    setEnabled,
    retry: state.userId === userId && typeof state.retryChoice === "boolean" ? () => setEnabled(state.retryChoice) : null,
  };
}
