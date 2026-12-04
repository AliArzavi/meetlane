export type NoiseMode = "off" | "standard" | "strong" | "max";
export type VideoQuality = "360" | "720" | "1080";
export type ScreenQuality = "text" | "motion";
export type ScreenSurface = "browser" | "window" | "monitor";
/** What is actually filtering the microphone right now. */
export type NoiseStatus = "off" | "browser" | "keyboard-gate" | "krisp" | "krisp-voices";

export type ShortcutAction = "mic" | "camera" | "sound" | "hand" | "chat" | "present" | "people" | "reactions";
export const SHORTCUT_ACTIONS: { action: ShortcutAction; label: string }[] = [
  { action: "mic", label: "Turn microphone on or off" },
  { action: "camera", label: "Turn camera on or off" },
  { action: "sound", label: "Turn sound on or off" },
  { action: "present", label: "Start or stop presenting" },
  { action: "hand", label: "Raise or lower your hand" },
  { action: "reactions", label: "Open reactions" },
  { action: "chat", label: "Open or close chat" },
  { action: "people", label: "Open or close people" },
];
export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  mic: "m", camera: "e", sound: "d", present: "shift+s", hand: "h", reactions: "r", chat: "c", people: "p",
};
const MODIFIER_KEYS = new Set(["control", "shift", "alt", "meta", "os", "capslock", "tab", "escape"]);

/** Turns a key press into a stable string like "ctrl+shift+s", or null for a lone modifier. */
export function comboFromEvent(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string | null {
  const raw = event.key.toLowerCase();
  if (MODIFIER_KEYS.has(raw)) return null;
  // Use the physical key for letters and digits so Shift/Alt and keyboard layouts (e.g. Persian) still match.
  const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : /^Digit\d$/.test(event.code) ? event.code.slice(5) : raw === " " ? "space" : raw;
  return [event.ctrlKey && "ctrl", event.metaKey && "meta", event.altKey && "alt", event.shiftKey && "shift", key].filter(Boolean).join("+");
}

/** "ctrl+shift+s" → ["Ctrl", "Shift", "S"] for display. */
export function formatCombo(combo: string): string[] {
  const names: Record<string, string> = { ctrl: "Ctrl", meta: "⌘", alt: "Alt", shift: "Shift", space: "Space", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→" };
  return combo.split("+").filter(Boolean).map((part) => names[part] ?? (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)));
}

export interface MeetingSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  cameraDeviceId: string;
  noise: NoiseMode;
  videoQuality: VideoQuality;
  mirrorVideo: boolean;
  screenQuality: ScreenQuality;
  screenAudio: boolean;
  screenSurface: ScreenSurface;
  sounds: boolean;
  shortcutsEnabled: boolean;
  shortcuts: Record<ShortcutAction, string>;
}

export const DEFAULT_SETTINGS: MeetingSettings = {
  inputDeviceId: "default",
  outputDeviceId: "default",
  cameraDeviceId: "default",
  noise: "strong",
  videoQuality: "720",
  mirrorVideo: true,
  screenQuality: "text",
  screenAudio: true,
  screenSurface: "browser",
  sounds: true,
  shortcutsEnabled: true,
  shortcuts: DEFAULT_SHORTCUTS,
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : fallback;
const text = (value: unknown, fallback: string) => typeof value === "string" && value.length < 512 ? value : fallback;
const flag = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;

/** Reads settings saved by any version of the app, keeping defaults for anything missing or invalid. */
export function readSettings(stored: Record<string, unknown> | null | undefined): MeetingSettings {
  const value = stored ?? {};
  // Older versions stored devices as input/output and noise as a boolean.
  const legacyNoise = typeof value.noiseCancellation === "boolean" ? (value.noiseCancellation ? "strong" : "off") : undefined;
  return {
    inputDeviceId: text(value.inputDeviceId ?? value.input, DEFAULT_SETTINGS.inputDeviceId),
    outputDeviceId: text(value.outputDeviceId ?? value.output, DEFAULT_SETTINGS.outputDeviceId),
    cameraDeviceId: text(value.cameraDeviceId, DEFAULT_SETTINGS.cameraDeviceId),
    noise: pick(value.noise ?? legacyNoise, ["off", "standard", "strong", "max"], DEFAULT_SETTINGS.noise),
    videoQuality: pick(value.videoQuality, ["360", "720", "1080"], DEFAULT_SETTINGS.videoQuality),
    mirrorVideo: flag(value.mirrorVideo, DEFAULT_SETTINGS.mirrorVideo),
    screenQuality: pick(value.screenQuality, ["text", "motion"], DEFAULT_SETTINGS.screenQuality),
    screenAudio: flag(value.screenAudio, DEFAULT_SETTINGS.screenAudio),
    screenSurface: pick(value.screenSurface, ["browser", "window", "monitor"], DEFAULT_SETTINGS.screenSurface),
    sounds: flag(value.sounds, DEFAULT_SETTINGS.sounds),
    shortcutsEnabled: flag(value.shortcutsEnabled, DEFAULT_SETTINGS.shortcutsEnabled),
    shortcuts: readShortcuts(value.shortcuts),
  };
}

function readShortcuts(value: unknown): Record<ShortcutAction, string> {
  const stored = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const result = { ...DEFAULT_SHORTCUTS };
  for (const { action } of SHORTCUT_ACTIONS) {
    const combo = stored[action];
    if (typeof combo === "string" && combo.length <= 40 && /^[\x21-\x7e]+$/.test(combo)) result[action] = combo;
  }
  return result;
}
