"use client";

/**
 * Meetlane interface sounds: minimal and clean.
 *
 * Each sound is one or two soft tones: a sine with a touch of warmth (a quiet
 * second harmonic), a 6 ms fade-in so nothing clicks and a natural exponential
 * fade-out. No reverb, no noise, no chords. Sounds are rendered once with an
 * OfflineAudioContext, normalized to the same loudness, and cached.
 */
export type UiSound =
  | "join" | "leave" | "mute" | "unmute" | "hand" | "message"
  | "personJoined" | "personLeft" | "presentStart" | "presentStop" | "reaction" | "knock";

export const UI_SOUNDS: UiSound[] = ["join", "leave", "mute", "unmute", "hand", "message", "personJoined", "personLeft", "presentStart", "presentStop", "reaction", "knock"];

const RATE = 48000;

/** Notes in D major. */
const NOTE = { A4: 440, D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880, B5: 987.77, D6: 1174.66, E6: 1318.51 };

interface Tone {
  freq: number;
  /** Start, in seconds. */
  at?: number;
  /** How long it rings, in seconds. */
  length?: number;
  /** 0–1 loudness. */
  gain?: number;
  /** End pitch as a ratio of the start, for a slight rise (1.02) or fall (0.98). */
  bend?: number;
}

/** One soft tone: sine + a quiet second harmonic, smooth start, natural fade. */
function tone(ctx: OfflineAudioContext, out: AudioNode, { freq, at = 0, length = 0.25, gain = 0.8, bend = 1 }: Tone) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.006);
  env.gain.setTargetAtTime(0, at + 0.006, length / 5);
  env.connect(out);

  for (const [multiple, level] of [[1, 1], [2, 0.08]] as const) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(freq * multiple, at);
    if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(freq * multiple * bend, at + Math.min(0.08, length));
    const mix = ctx.createGain();
    mix.gain.value = level;
    osc.connect(mix).connect(env);
    osc.start(at);
    osc.stop(at + length + 0.1);
  }
}

interface Design { length: number; level: number; tones: Tone[] }

/** One or two notes each. Rising means "on / in", falling means "off / out". */
const DESIGNS: Record<UiSound, Design> = {
  join: { length: 0.6, level: 0.85, tones: [{ freq: NOTE.D5, length: 0.18 }, { freq: NOTE.A5, at: 0.09, length: 0.38 }] },
  leave: { length: 0.6, level: 0.8, tones: [{ freq: NOTE.A5, length: 0.18 }, { freq: NOTE.D5, at: 0.09, length: 0.38 }] },
  unmute: { length: 0.3, level: 0.6, tones: [{ freq: NOTE.A5, length: 0.14, bend: 1.03 }] },
  mute: { length: 0.3, level: 0.55, tones: [{ freq: NOTE.E5, length: 0.14, bend: 0.97 }] },
  personJoined: { length: 0.45, level: 0.55, tones: [{ freq: NOTE.Fs5, length: 0.12, gain: 0.7 }, { freq: NOTE.B5, at: 0.07, length: 0.26 }] },
  personLeft: { length: 0.45, level: 0.5, tones: [{ freq: NOTE.B5, length: 0.12, gain: 0.7 }, { freq: NOTE.Fs5, at: 0.07, length: 0.26 }] },
  message: { length: 0.35, level: 0.55, tones: [{ freq: NOTE.D6, length: 0.2, bend: 1.01 }] },
  hand: { length: 0.6, level: 0.65, tones: [{ freq: NOTE.E6, length: 0.45 }] },
  knock: { length: 0.5, level: 0.7, tones: [{ freq: NOTE.A4, length: 0.08 }, { freq: NOTE.A4, at: 0.13, length: 0.08 }, { freq: NOTE.E5, at: 0.26, length: 0.2, gain: 0.6 }] },
  presentStart: { length: 0.5, level: 0.6, tones: [{ freq: NOTE.A5, length: 0.12, gain: 0.7 }, { freq: NOTE.E6, at: 0.07, length: 0.3 }] },
  presentStop: { length: 0.5, level: 0.55, tones: [{ freq: NOTE.E6, length: 0.12, gain: 0.7 }, { freq: NOTE.A5, at: 0.07, length: 0.3 }] },
  reaction: { length: 0.25, level: 0.4, tones: [{ freq: NOTE.B5, length: 0.1, bend: 1.04 }] },
};

/** Renders one sound, then normalizes it so every sound has the same peak level. */
async function render(sound: UiSound): Promise<AudioBuffer> {
  const design = DESIGNS[sound];
  const ctx = new OfflineAudioContext(1, Math.ceil(RATE * design.length), RATE);
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  for (const item of design.tones) tone(ctx, bus, item);
  const buffer = await ctx.startRendering();

  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
  const scale = peak > 0 ? (0.7 / peak) * design.level : 1;
  const fade = Math.floor(RATE * 0.04);
  for (let i = 0; i < data.length; i += 1) data[i] *= scale;
  // Make sure the very end is silent, so nothing ever clicks.
  for (let i = 0; i < fade; i += 1) data[data.length - 1 - i] *= (i / fade) ** 2;
  return buffer;
}

/* ───────────── Playback ───────────── */

let context: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
const rendered = new Map<UiSound, Promise<AudioBuffer>>();
const lastPlayed = new Map<UiSound, number>();

export function setUiSoundsEnabled(value: boolean) { enabled = value; }

function output() {
  if (typeof window === "undefined" || typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") return null;
  if (!context || context.state === "closed") {
    context = new AudioContext({ latencyHint: "interactive" });
    master = context.createGain();
    master.gain.value = 0.32;
    master.connect(context.destination);
    // Prepare every sound in the background so the first play is instant.
    for (const sound of UI_SOUNDS) void buffer(sound).catch(() => {});
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

/** The finished, cached clip for a sound. */
export function buffer(sound: UiSound) {
  let promise = rendered.get(sound);
  if (!promise) {
    promise = render(sound);
    rendered.set(sound, promise);
    promise.catch(() => rendered.delete(sound));
  }
  return promise;
}

/** Plays a sound. `force` plays it even when sounds are off (the preview in Settings). */
export function playUiSound(sound: UiSound, force = false) {
  if (!enabled && !force) return;
  const now = performance.now();
  // Never stack the same sound (several people joining at once).
  if (now - (lastPlayed.get(sound) ?? 0) < 150) return;
  lastPlayed.set(sound, now);
  try {
    const audio = output();
    if (!audio || !master) return;
    const out = master;
    void buffer(sound).then((clip) => {
      if (audio.state === "closed") return;
      const source = audio.createBufferSource();
      source.buffer = clip;
      // A tiny variation so repeated sounds never feel mechanical.
      source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.006;
      const gain = audio.createGain();
      gain.gain.value = 0.96 + Math.random() * 0.04;
      source.connect(gain).connect(out);
      source.start(audio.currentTime + 0.004);
    }).catch(() => {});
  } catch { /* sounds are a nicety; never break the call */ }
}
