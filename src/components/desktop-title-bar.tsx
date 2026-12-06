"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "@/components/meeting-ui";
import { isDesktopApp } from "@/lib/desktop";

interface TauriWindow {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  onResized(handler: () => void): Promise<() => void>;
}

function currentWindow(): TauriWindow | null {
  const api = (window as unknown as { __TAURI__?: { window?: { getCurrentWindow(): TauriWindow } } }).__TAURI__;
  return api?.window?.getCurrentWindow() ?? null;
}

/**
 * The desktop app's own title bar (it replaces the system one): drag to move,
 * double-click to maximize, and minimize / maximize / close on the right.
 * On macOS the system traffic lights stay, so only the drag area is drawn.
 * Renders nothing in a browser.
 */
export function DesktopTitleBar() {
  const [platform, setPlatform] = useState<"mac" | "other" | null>(null);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktopApp()) return;
    const win = currentWindow();
    if (!win) return;
    const mac = /Macintosh|Mac OS X/i.test(navigator.userAgent);
    setPlatform(mac ? "mac" : "other");
    document.documentElement.dataset.titlebar = mac ? "mac" : "custom";
    const sync = () => { void win.isMaximized().then(setMaximized).catch(() => {}); };
    sync();
    let stop: (() => void) | null = null;
    let cancelled = false;
    void win.onResized(sync).then((unlisten) => { if (cancelled) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
      delete document.documentElement.dataset.titlebar;
    };
  }, []);

  if (!platform) return null;
  const win = () => currentWindow();

  return (
    <div className={`titlebar ${platform === "mac" ? "is-mac" : ""}`} data-tauri-drag-region>
      <div className="titlebar-brand" data-tauri-drag-region>
        <BrandMark />
        <span data-tauri-drag-region>Meetlane</span>
      </div>
      {platform === "other" ? <div className="titlebar-controls">
        <button type="button" className="titlebar-button" aria-label="Minimize" onClick={() => void win()?.minimize()}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" /></svg>
        </button>
        <button type="button" className="titlebar-button" aria-label={maximized ? "Restore" : "Maximize"} onClick={() => void win()?.toggleMaximize()}>
          {maximized
            ? <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 2.5V1.2c0-.4.3-.7.7-.7h5.6c.4 0 .7.3.7.7v5.6c0 .4-.3.7-.7.7H7.5" /><rect x=".5" y="2.5" width="7" height="7" rx=".8" /></svg>
            : <svg viewBox="0 0 10 10" aria-hidden="true"><rect x=".5" y=".5" width="9" height="9" rx=".9" /></svg>}
        </button>
        <button type="button" className="titlebar-button titlebar-close" aria-label="Close" onClick={() => void win()?.close()}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="m.7.7 8.6 8.6M9.3.7.7 9.3" /></svg>
        </button>
      </div> : null}
    </div>
  );
}
