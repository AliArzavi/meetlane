export type NoiseMode = "off" | "standard" | "strong";
export type VideoQuality = "360" | "720" | "1080";
export type ScreenQuality = "text" | "motion";
/** What is actually filtering the microphone right now. */
export type NoiseStatus = "off" | "browser" | "keyboard-gate" | "krisp";

export interface MeetingSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  cameraDeviceId: string;
  noise: NoiseMode;
  videoQuality: VideoQuality;
  mirrorVideo: boolean;
  screenQuality: ScreenQuality;
  screenAudio: boolean;
  sounds: boolean;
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
  sounds: true,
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
    noise: pick(value.noise ?? legacyNoise, ["off", "standard", "strong"], DEFAULT_SETTINGS.noise),
    videoQuality: pick(value.videoQuality, ["360", "720", "1080"], DEFAULT_SETTINGS.videoQuality),
    mirrorVideo: flag(value.mirrorVideo, DEFAULT_SETTINGS.mirrorVideo),
    screenQuality: pick(value.screenQuality, ["text", "motion"], DEFAULT_SETTINGS.screenQuality),
    screenAudio: flag(value.screenAudio, DEFAULT_SETTINGS.screenAudio),
    sounds: flag(value.sounds, DEFAULT_SETTINGS.sounds),
  };
}
