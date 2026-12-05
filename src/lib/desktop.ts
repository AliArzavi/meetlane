"use client";

/**
 * Bridge to the Orbit Meet desktop app (Tauri, see desktop/).
 *
 * In a normal browser every call here is a no-op, so the web version is unchanged.
 * Inside the desktop app, Tauri exposes `window.__TAURI__` to this site only, and
 * only for the commands listed in desktop/src-tauri/capabilities/remote.json.
 */

type Unlisten = () => void;

interface TauriGlobal {
  core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
  event: { listen: <T>(event: string, handler: (event: { payload: T }) => void) => Promise<Unlisten> };
}

export interface DesktopCallState {
  inCall: boolean;
  muted: boolean;
  meeting: string | null;
  participants: number;
}

export interface DesktopSettings {
  closeToTray: boolean;
  startWithSystem: boolean;
  notifications: boolean;
  /** Global shortcut, Tauri format, e.g. "Control+Shift+KeyM". */
  muteShortcut: string | null;
  pushToTalkShortcut: string | null;
}

export const DESKTOP_EVENTS = {
  toggleMute: "desktop://toggle-mute",
  pushToTalk: "desktop://push-to-talk",
  leave: "desktop://leave",
  openMeeting: "desktop://open-meeting",
} as const;

function tauri(): TauriGlobal | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}

/** Inside any Orbit Meet app (computer or phone), as opposed to a browser tab. */
export function isNativeApp() {
  return tauri() !== null;
}

/** Inside the computer app (Windows, macOS, Linux): tray, global shortcuts, mini window. */
export function isDesktopApp() {
  return tauri() !== null && !/android|iphone|ipad|ipod/i.test(navigator.userAgent);
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T | undefined> {
  const api = tauri();
  if (!api) return undefined;
  return api.core.invoke<T>(command, args);
}

export const desktop = {
  updateCallState: (call: DesktopCallState) => invoke<void>("update_call_state", { call }).catch(() => undefined),
  /** Windows notification, shown only while the app is in the background unless `always`. */
  notify: (title: string, body: string, always = false) => invoke<void>("notify", { title, body, always }).catch(() => undefined),
  setMiniMode: (enabled: boolean) => invoke<boolean>("set_mini_mode", { enabled }),
  getSettings: () => invoke<DesktopSettings>("get_desktop_settings"),
  /** Rejects with a readable message when a shortcut is invalid or used by another app. */
  setSettings: (settings: DesktopSettings) => invoke<DesktopSettings>("set_desktop_settings", { settings }),
  appInfo: () => invoke<{ version: string; platform: string }>("app_info"),
  focus: () => invoke<void>("focus_window").catch(() => undefined),
  /** Subscribes to an event from the desktop app. Returns a function that unsubscribes. */
  listen<T>(event: string, handler: (payload: T) => void): Unlisten {
    const api = tauri();
    if (!api) return () => {};
    let stop: Unlisten | null = null;
    let cancelled = false;
    void api.event.listen<T>(event, ({ payload }) => handler(payload)).then((unlisten) => {
      if (cancelled) unlisten(); else stop = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; stop?.(); };
  },
};

const KEY_NAMES: Record<string, string> = { space: "Space", enter: "Enter", backspace: "Backspace", delete: "Delete", insert: "Insert", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown", arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft", arrowright: "ArrowRight" };

/** Converts an in-app combo ("ctrl+shift+m") to a Tauri global shortcut ("Control+Shift+KeyM"). */
export function comboToAccelerator(combo: string): string {
  const parts = combo.split("+").filter(Boolean);
  const key = parts.pop() ?? "";
  const modifiers = parts.map((part) => ({ ctrl: "Control", meta: "Super", alt: "Alt", shift: "Shift" })[part] ?? part);
  const code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}`
    : /^[0-9]$/.test(key) ? `Digit${key}`
    : /^f([1-9]|1[0-9]|2[0-4])$/.test(key) ? key.toUpperCase()
    : KEY_NAMES[key] ?? key;
  return [...modifiers, code].join("+");
}

/** "Control+Shift+KeyM" → ["Ctrl", "Shift", "M"] for display. */
export function formatAccelerator(accelerator: string): string[] {
  return accelerator.split("+").filter(Boolean).map((part) => {
    if (part === "Control" || part === "CommandOrControl") return "Ctrl";
    if (part === "Super") return "Win";
    if (/^Key[A-Z]$/.test(part)) return part.slice(3);
    if (/^Digit\d$/.test(part)) return part.slice(5);
    return part;
  });
}

/** Global shortcuts need Ctrl, Alt or Win so they never block typing in other apps (Shift alone would). */
export function hasModifier(combo: string) {
  return /(^|\+)(ctrl|alt|meta)\+/.test(combo);
}
