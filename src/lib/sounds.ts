"use client";

/**
 * Small interface sounds, synthesized with Web Audio so there are no files to
 * load. Every sound is short and quiet so it never covers someone speaking.
 */
export type UiSound =
  | "join" | "leave" | "mute" | "unmute" | "hand" | "message"
  | "personJoined" | "personLeft" | "presentStart" | "presentStop" | "reaction" | "knock";

type Note = { frequency: number; start: number; duration: number; type?: OscillatorType; gain?: number; glide?: number };

const SOUNDS: Record<UiSound, Note[]> = {
  // Rising three-note chime when you enter the call.
  join: [
    { frequency: 523.25, start: 0, duration: 0.18 },
    { frequency: 659.25, start: 0.1, duration: 0.2 },
    { frequency: 783.99, start: 0.2, duration: 0.42, gain: 0.9 },
  ],
  // Falling "hang up" tone.
  leave: [
    { frequency: 659.25, start: 0, duration: 0.2 },
    { frequency: 523.25, start: 0.12, duration: 0.22 },
    { frequency: 392, start: 0.24, duration: 0.45, gain: 0.9 },
  ],
  mute: [{ frequency: 440, start: 0, duration: 0.11, type: "triangle", glide: 330 }],
  unmute: [{ frequency: 520, start: 0, duration: 0.11, type: "triangle", glide: 700 }],
  hand: [
    { frequency: 880, start: 0, duration: 0.16, gain: 0.7 },
    { frequency: 1174.66, start: 0.09, duration: 0.34, gain: 0.6 },
  ],
  message: [
    { frequency: 987.77, start: 0, duration: 0.09, gain: 0.55 },
    { frequency: 1318.51, start: 0.07, duration: 0.2, gain: 0.5 },
  ],
  personJoined: [
    { frequency: 587.33, start: 0, duration: 0.14, gain: 0.6 },
    { frequency: 880, start: 0.09, duration: 0.3, gain: 0.55 },
  ],
  personLeft: [
    { frequency: 698.46, start: 0, duration: 0.14, gain: 0.55 },
    { frequency: 466.16, start: 0.09, duration: 0.3, gain: 0.5 },
  ],
  presentStart: [
    { frequency: 659.25, start: 0, duration: 0.12, gain: 0.6 },
    { frequency: 987.77, start: 0.08, duration: 0.26, gain: 0.55 },
  ],
  presentStop: [
    { frequency: 987.77, start: 0, duration: 0.12, gain: 0.55 },
    { frequency: 659.25, start: 0.08, duration: 0.26, gain: 0.5 },
  ],
  // Two soft knocks when someone asks to join.
  knock: [
    { frequency: 783.99, start: 0, duration: 0.12, type: "triangle", gain: 0.9 },
    { frequency: 783.99, start: 0.16, duration: 0.12, type: "triangle", gain: 0.9 },
    { frequency: 1046.5, start: 0.34, duration: 0.3, gain: 0.6 },
  ],
  reaction: [{ frequency: 1567.98, start: 0, duration: 0.12, gain: 0.35, glide: 1760 }],
};

let context: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
const lastPlayed = new Map<UiSound, number>();

export function setUiSoundsEnabled(value: boolean) { enabled = value; }

function output() {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") return null;
  if (!context || context.state === "closed") {
    context = new AudioContext({ latencyHint: "interactive" });
    master = context.createGain();
    master.gain.value = 0.16;
    const compressor = context.createDynamicsCompressor();
    master.connect(compressor).connect(context.destination);
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

export function playUiSound(sound: UiSound) {
  if (!enabled) return;
  const now = performance.now();
  // Never stack the same sound (several people joining at once).
  if (now - (lastPlayed.get(sound) ?? 0) < 180) return;
  lastPlayed.set(sound, now);
  try {
    const audio = output();
    if (!audio || !master) return;
    const base = audio.currentTime + 0.01;
    for (const note of SOUNDS[sound]) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = base + note.start;
      const end = start + note.duration;
      oscillator.type = note.type ?? "sine";
      oscillator.frequency.setValueAtTime(note.frequency, start);
      if (note.glide) oscillator.frequency.exponentialRampToValueAtTime(note.glide, end);
      const peak = note.gain ?? 0.8;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain).connect(master);
      oscillator.start(start);
      oscillator.stop(end + 0.03);
    }
  } catch { /* sounds are a nicety; never break the call */ }
}
