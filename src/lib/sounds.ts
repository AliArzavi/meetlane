"use client";

/**
 * Meetlane interface sounds: one or two soft notes on a real grand piano.
 *
 * The notes are recordings from the Salamander Grand Piano (Yamaha C5) by
 * Alexander Holm, CC-BY 3.0 (see public/sounds/CREDITS.md), trimmed to two
 * seconds. Six recorded notes cover the range; others are the nearest recording
 * shifted by one or two semitones, which still sounds natural.
 *
 * Each interface sound is mixed once with an OfflineAudioContext (notes, touch,
 * and a soft damper at the end), normalized to the same loudness and cached.
 */
export type UiSound =
  | "join" | "leave" | "mute" | "unmute" | "hand" | "message"
  | "personJoined" | "personLeft" | "presentStart" | "presentStop" | "reaction" | "knock";

export const UI_SOUNDS: UiSound[] = ["join", "leave", "mute", "unmute", "hand", "message", "personJoined", "personLeft", "presentStart", "presentStop", "reaction", "knock"];

const RATE = 48000;

/** The recorded notes, by MIDI number. */
const SAMPLES: Record<number, string> = {
  69: "/sounds/piano/A4.mp3",
  72: "/sounds/piano/C5.mp3",
  75: "/sounds/piano/Ds5.mp3",
  78: "/sounds/piano/Fs5.mp3",
  81: "/sounds/piano/A5.mp3",
  84: "/sounds/piano/C6.mp3",
};

/** Notes in D major, as MIDI numbers. */
const N = { A4: 69, B4: 71, D5: 74, E5: 76, Fs5: 78, A5: 81, B5: 83, Cs6: 85, D6: 86 };

interface Note {
  /** MIDI note number. */
  midi: number;
  /** Start, in seconds. */
  at?: number;
  /** When the damper stops the note, in seconds after it starts. */
  length?: number;
  /** How hard the key is played, 0–1. */
  velocity?: number;
  /** Optional darker tone (low-pass cutoff in Hz), e.g. for a muffled note. */
  cutoff?: number;
}

interface Design { length: number; level: number; notes: Note[] }

/** One or two soft notes each. Rising means "on / in", falling means "off / out". */
const DESIGNS: Record<UiSound, Design> = {
  join: { length: 1.3, level: 0.85, notes: [{ midi: N.D5, length: 0.9, velocity: 0.7 }, { midi: N.A5, at: 0.11, length: 1, velocity: 0.8 }] },
  leave: { length: 1.3, level: 0.8, notes: [{ midi: N.A5, length: 0.9, velocity: 0.7 }, { midi: N.D5, at: 0.11, length: 1, velocity: 0.75 }] },
  // Mic on: a quick grace note flicking up into a crisp high note.
  unmute: { length: 0.6, level: 0.6, notes: [{ midi: N.A5, length: 0.05, velocity: 0.45 }, { midi: N.D6, at: 0.035, length: 0.28, velocity: 0.7 }] },
  // Mic off: a quick flick down into a low, muffled note.
  mute: { length: 0.6, level: 0.6, notes: [{ midi: N.E5, length: 0.05, velocity: 0.45, cutoff: 3000 }, { midi: N.A4, at: 0.035, length: 0.26, velocity: 0.7, cutoff: 1800 }] },
  personJoined: { length: 1.1, level: 0.55, notes: [{ midi: N.Fs5, length: 0.7, velocity: 0.6 }, { midi: N.B5, at: 0.1, length: 0.8, velocity: 0.7 }] },
  personLeft: { length: 1.1, level: 0.5, notes: [{ midi: N.B5, length: 0.7, velocity: 0.6 }, { midi: N.Fs5, at: 0.1, length: 0.8, velocity: 0.65 }] },
  // Message: the same high note tapped twice, like a doorbell "ding-ding".
  message: { length: 0.8, level: 0.55, notes: [{ midi: N.B5, length: 0.09, velocity: 0.6 }, { midi: N.B5, at: 0.12, length: 0.45, velocity: 0.55 }] },
  // Raised hand: a soft rolled chord that rings (the only chord, so it stands out).
  hand: { length: 1.5, level: 0.62, notes: [{ midi: N.D5, length: 1.2, velocity: 0.55 }, { midi: N.Fs5, at: 0.03, length: 1.2, velocity: 0.55 }, { midi: N.A5, at: 0.06, length: 1.2, velocity: 0.6 }, { midi: N.D6, at: 0.09, length: 1.2, velocity: 0.65 }] },
  knock: { length: 1.1, level: 0.7, notes: [{ midi: N.A4, length: 0.14, velocity: 0.7 }, { midi: N.A4, at: 0.17, length: 0.14, velocity: 0.65 }, { midi: N.E5, at: 0.34, length: 0.6, velocity: 0.65 }] },
  // Presenting: a quick three-note run up; stopping runs back down.
  presentStart: { length: 1, level: 0.58, notes: [{ midi: N.Fs5, length: 0.08, velocity: 0.5 }, { midi: N.A5, at: 0.055, length: 0.08, velocity: 0.55 }, { midi: N.Cs6, at: 0.11, length: 0.6, velocity: 0.65 }] },
  presentStop: { length: 1, level: 0.55, notes: [{ midi: N.Cs6, length: 0.08, velocity: 0.5 }, { midi: N.A5, at: 0.055, length: 0.08, velocity: 0.55 }, { midi: N.Fs5, at: 0.11, length: 0.6, velocity: 0.6 }] },
  // Reaction: one tiny, very short high "plink".
  reaction: { length: 0.35, level: 0.42, notes: [{ midi: N.D6, length: 0.07, velocity: 0.5 }] },
};

/* ───────────── Loading the recordings ───────────── */

let samplesPromise: Promise<Map<number, AudioBuffer>> | null = null;

/** Fetches and decodes the six recordings once. */
function loadSamples(decoder: BaseAudioContext) {
  if (!samplesPromise) {
    samplesPromise = Promise.all(Object.entries(SAMPLES).map(async ([midi, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url}`);
      return [Number(midi), await decoder.decodeAudioData(await response.arrayBuffer())] as const;
    })).then((entries) => new Map(entries));
    samplesPromise.catch(() => { samplesPromise = null; });
  }
  return samplesPromise;
}

/** The closest recording to a note, and how far to shift it. */
function nearest(samples: Map<number, AudioBuffer>, midi: number) {
  let best = 69;
  for (const recorded of samples.keys()) if (Math.abs(recorded - midi) < Math.abs(best - midi)) best = recorded;
  return { buffer: samples.get(best)!, rate: 2 ** ((midi - best) / 12) };
}

/** Mixes one sound from the recordings, then normalizes it to the shared loudness. */
async function render(sound: UiSound, samples: Map<number, AudioBuffer>): Promise<AudioBuffer> {
  const design = DESIGNS[sound];
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * design.length), RATE);

  for (const note of design.notes) {
    const { midi, at = 0, length = 0.6, velocity = 0.7, cutoff } = note;
    const { buffer, rate } = nearest(samples, midi);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    // Softer touch is quieter and a little darker, like a real key.
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = cutoff ?? 3500 + velocity * 9000;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(velocity ** 1.4, at);
    // The damper: the note stops softly, the way a released key does.
    gain.gain.setTargetAtTime(0, at + length, 0.07);
    source.connect(tone).connect(gain).connect(ctx.destination);
    source.start(at);
    source.stop(at + length + 0.5);
  }

  const result = await ctx.startRendering();
  // Match how loud the sounds *feel*: the RMS of the first 400 ms (the part you
  // hear), with the peak kept safely below clipping.
  const window = Math.min(result.length, Math.floor(RATE * 0.4));
  let sum = 0;
  let peak = 0;
  for (let channel = 0; channel < result.numberOfChannels; channel += 1) {
    const data = result.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      peak = Math.max(peak, Math.abs(data[i]));
      if (i < window) sum += data[i] * data[i];
    }
  }
  const rms = Math.sqrt(sum / (window * result.numberOfChannels));
  const target = 0.16 * design.level;
  const scale = rms > 0 ? Math.min(target / rms, 0.9 / peak) : 1;
  const fade = Math.floor(RATE * 0.05);
  for (let channel = 0; channel < result.numberOfChannels; channel += 1) {
    const data = result.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) data[i] *= scale;
    // The very end is always silent, so nothing ever clicks.
    for (let i = 0; i < fade; i += 1) data[data.length - 1 - i] *= (i / fade) ** 2;
  }
  return result;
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
    master.gain.value = 0.36;
    master.connect(context.destination);
    // Load and mix every sound in the background so the first play is instant.
    for (const sound of UI_SOUNDS) void buffer(sound).catch(() => {});
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

/** The finished, cached clip for a sound. */
export function buffer(sound: UiSound, decoder?: BaseAudioContext) {
  let promise = rendered.get(sound);
  if (!promise) {
    const ctx = decoder ?? context;
    if (!ctx) return Promise.reject(new Error("Audio isn't ready yet."));
    promise = loadSamples(ctx).then((samples) => render(sound, samples));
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
      const gain = audio.createGain();
      gain.gain.value = 0.96 + Math.random() * 0.04;
      source.connect(gain).connect(out);
      source.start(audio.currentTime + 0.004);
    }).catch(() => {});
  } catch { /* sounds are a nicety; never break the call */ }
}
