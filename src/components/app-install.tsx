"use client";

import { useEffect } from "react";

/** Registers the offline-page service worker so Orbit Meet can be installed as an app. */
export function AppInstall() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // The desktop/Android apps have their own offline screen.
    if ("__TAURI__" in window || "__TAURI_INTERNALS__" in window) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}
