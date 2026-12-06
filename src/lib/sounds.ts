"use client";

/**
 * Meetlane interface sounds: one or two soft piano notes each.
 *
 * The piano is synthesized the way a real one sounds: slightly stretched
 * (inharmonic) overtones, two or three strings per note tuned a hair apart,
 * a soft hammer touch, bright overtones that fade faster than the body, and a
 * damper at the end. A very small room adds just enough space. Sounds are
 * rendered once with an OfflineAudioContext, normalized to the same loudness,
 * and cached.
 */
export type UiSound =
  | "join" | "leave" | "mute" | "unmute" | "hand" | "message"
  | "personJoined" | "personLeft" | "presentStart" | "presentStop" | "reaction" | "knock";

export const UI_SOUNDS: UiSound[] = ["join", "leave", "mute", "unmute", "hand", "message", "personJoined", "personLeft", "presentStart", "presentStop", "reaction", "knock"];

const RATE = 48000;

/** Notes in D major. */
const NOTE = { A3: 220, D4: 293.66, Fs4: 369.99, A4: 440, B4: 493.88, D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880, B5: 987.77, D6: 1174.66 };

interface Tone {
  freq: number;
  /** Start, in seconds. */
  at?: number;
  /** When the damper stops the note, in seconds after it starts. */
  length?: number;
  /** How hard the key is played, 0–1 (softer is darker). */
  gain?: number;
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext) {
  let buffer = noiseCache.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.05), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  return buffer;
}

/** One piano note. */
function piano(ctx: OfflineAudioContext, out: AudioNode, { freq, at = 0, length = 0.5, gain = 0.6 }: Tone) {
  const velocity = Math.max(0.2, Math.min(1, gain));
  const inharmonicity = 0.00035;
  const damper = at + length;
  // The damper: after `length` the note stops softly, not instantly.
  const damperGain = ctx.createGain();
  damperGain.gain.setValueAtTime(1, at);
  damperGain.gain.setTargetAtTime(0, damper, 0.06);
  damperGain.connect(out);

  for (let n = 1; n <= 9; n += 1) {
    const partialFreq = n * freq * Math.sqrt(1 + inharmonicity * n * n);
    if (partialFreq > 12000) break;
    // Softer playing has fewer bright overtones.
    const level = (1 / n ** 1.15) * Math.exp(-(n - 1) * (1.15 - velocity) * 0.55);
    // Bright overtones die away faster than the body of the note.
    const prompt = 0.18 / (1 + n * 0.6);
    const after = 1.4 / (1 + n * 0.45);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level * velocity, at + 0.002 + n * 0.0003);
    env.gain.setTargetAtTime(level * velocity * 0.35, at + 0.003, prompt);
    env.gain.setTargetAtTime(0, at + 0.003 + prompt * 2, after);
    env.connect(damperGain);

    // The lowest partials come from two or three strings tuned a hair apart.
    const strings = n <= 3 ? [-0.9, 0.9, ...(n === 1 ? [0] : [])] : [0];
    for (const cents of strings) {
      const osc = ctx.createOscillator();
      osc.frequency.value = partialFreq;
      osc.detune.value = cents;
      const share = ctx.createGain();
      share.gain.value = 1 / strings.length;
      osc.connect(share).connect(env);
      osc.start(at);
      osc.stop(damper + 0.5);
    }
  }

  // The hammer: a very short, dark felt thump.
  const hammer = ctx.createBufferSource();
  hammer.buffer = noise(ctx);
  const felt = ctx.createBiquadFilter();
  felt.type = "lowpass";
  felt.frequency.value = 1200 + velocity * 1800;
  const hammerEnv = ctx.createGain();
  hammerEnv.gain.setValueAtTime(velocity * 0.06, at);
  hammerEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.015);
  hammer.connect(felt).connect(hammerEnv).connect(out);
  hammer.start(at);
}

/** A very small, warm room: just enough space so the piano doesn't sound dry. */
function room(ctx: BaseAudioContext) {
  const length = Math.floor(ctx.sampleRate * 0.6);
  const impulse = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = impulse.getChannelData(0);
  let low = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / ctx.sampleRate;
    low = low * 0.6 + (Math.random() * 2 - 1) * 0.4;
    data[i] = low * Math.exp(-t * 9);
  }
  return impulse;
}

interface Design { length: number; level: number; tones: Tone[] }

/** One or two soft piano notes each. Rising means "on / in", falling means "off / out". */
const DESIGNS: Record<UiSound, Design> = {
  join: { length: 1.1, level: 0.85, tones: [{ freq: NOTE.D5, length: 0.7, gain: 0.55 }, { freq: NOTE.A5, at: 0.1, length: 0.75, gain: 0.6 }] },
  leave: { length: 1.1, level: 0.8, tones: [{ freq: NOTE.A5, length: 0.7, gain: 0.55 }, { freq: NOTE.D5, at: 0.1, length: 0.75, gain: 0.55 }] },
  unmute: { length: 0.55, level: 0.6, tones: [{ freq: NOTE.A5, length: 0.3, gain: 0.5 }] },
  mute: { length: 0.55, level: 0.55, tones: [{ freq: NOTE.E5, length: 0.3, gain: 0.45 }] },
  personJoined: { length: 0.9, level: 0.55, tones: [{ freq: NOTE.Fs5, length: 0.5, gain: 0.45 }, { freq: NOTE.B5, at: 0.09, length: 0.55, gain: 0.5 }] },
  personLeft: { length: 0.9, level: 0.5, tones: [{ freq: NOTE.B5, length: 0.5, gain: 0.45 }, { freq: NOTE.Fs5, at: 0.09, length: 0.55, gain: 0.45 }] },
  message: { length: 0.7, level: 0.55, tones: [{ freq: NOTE.D6, length: 0.4, gain: 0.5 }] },
  hand: { length: 1, level: 0.65, tones: [{ freq: NOTE.A5, length: 0.8, gain: 0.55 }] },
  knock: { length: 0.9, level: 0.7, tones: [{ freq: NOTE.A4, length: 0.12, gain: 0.55 }, { freq: NOTE.A4, at: 0.16, length: 0.12, gain: 0.5 }, { freq: NOTE.E5, at: 0.32, length: 0.45, gain: 0.5 }] },
  presentStart: { length: 0.9, level: 0.6, tones: [{ freq: NOTE.A5, length: 0.45, gain: 0.45 }, { freq: NOTE.D6, at: 0.09, length: 0.55, gain: 0.5 }] },
  presentStop: { length: 0.9, level: 0.55, tones: [{ freq: NOTE.D6, length: 0.45, gain: 0.45 }, { freq: NOTE.A5, at: 0.09, length: 0.55, gain: 0.45 }] },
  reaction: { length: 0.45, level: 0.4, tones: [{ freq: NOTE.B5, length: 0.18, gain: 0.4 }] },
};

/** Renders one sound, then normalizes it so every sound has the same peak level. */
async function render(sound: UiSound): Promise<AudioBuffer> {
  const design = DESIGNS[sound];
  const ctx = new OfflineAudioContext(1, Math.ceil(RATE * design.length), RATE);
  const bus = ctx.createGain();
  const reverb = ctx.createConvolver();
  reverb.buffer = room(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.1;
  bus.connect(ctx.destination);
  bus.connect(reverb).connect(wet).connect(ctx.destination);
  for (const item of design.tones) piano(ctx, bus, item);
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
