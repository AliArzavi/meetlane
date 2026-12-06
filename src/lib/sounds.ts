"use client";

/**
 * Meetlane interface sounds.
 *
 * Every sound is a small piece of music in D major, played on synthesized mallet
 * and glass instruments (FM synthesis with a soft strike transient), placed in a
 * small room (convolution reverb), then mixed: gentle high-end roll-off,
 * compression and peak-normalized so all sounds sit at the same loudness.
 *
 * Each sound is rendered once with an OfflineAudioContext and cached as an
 * AudioBuffer, so playing it is instant and identical in quality every time,
 * apart from a tiny human variation in pitch and level.
 */
export type UiSound =
  | "join" | "leave" | "mute" | "unmute" | "hand" | "message"
  | "personJoined" | "personLeft" | "presentStart" | "presentStop" | "reaction" | "knock";

export const UI_SOUNDS: UiSound[] = ["join", "leave", "mute", "unmute", "hand", "message", "personJoined", "personLeft", "presentStart", "presentStop", "reaction", "knock"];

const RATE = 48000;

/* ───────────── Notes (D major) ───────────── */
const NOTE = {
  A3: 220, D4: 293.66, Fs4: 369.99, A4: 440, B4: 493.88,
  D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880, B5: 987.77,
  D6: 1174.66, E6: 1318.51, Fs6: 1479.98, A6: 1760,
};

/* ───────────── Instruments ───────────── */

interface Strike {
  /** Pitch in Hz. */
  freq: number;
  /** Start time in seconds. */
  at: number;
  /** 0–1 loudness. */
  velocity?: number;
  /** -1 (left) to 1 (right). */
  pan?: number;
  /** How long the note rings, in seconds. */
  decay?: number;
  /** Modulator/carrier ratio: 1–2 warm mallet, 3.5 glassy bell. */
  ratio?: number;
  /** How bright the attack is (FM index). */
  brightness?: number;
}

type Render = (ctx: OfflineAudioContext, out: AudioNode) => void;

function panner(ctx: BaseAudioContext, out: AudioNode, pan = 0) {
  const node = ctx.createStereoPanner();
  node.pan.value = pan;
  node.connect(out);
  return node;
}

/** A mallet/bell note: FM tone whose brightness fades faster than its body, plus a soft strike. */
function mallet(ctx: OfflineAudioContext, out: AudioNode, note: Strike) {
  const { freq, at, velocity = 0.8, pan = 0, decay = 0.9, ratio = 2, brightness = 1.4 } = note;
  const dest = panner(ctx, out, pan);

  // Body: carrier modulated by a sine at `ratio`. The modulation index decays quickly,
  // which is what makes a struck instrument sound struck rather than "beeped".
  const carrier = ctx.createOscillator();
  carrier.frequency.value = freq;
  const modulator = ctx.createOscillator();
  modulator.frequency.value = freq * ratio;
  const index = ctx.createGain();
  index.gain.setValueAtTime(freq * brightness, at);
  index.gain.exponentialRampToValueAtTime(freq * 0.02, at + Math.min(0.12, decay * 0.25));
  modulator.connect(index).connect(carrier.frequency);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.linearRampToValueAtTime(velocity, at + 0.004);
  amp.gain.setTargetAtTime(velocity * 0.55, at + 0.004, 0.035);
  amp.gain.setTargetAtTime(0.0001, at + 0.05, decay / 4.5);
  carrier.connect(amp).connect(dest);

  // A quiet octave partial gives the tone a woody, "real" body.
  const partial = ctx.createOscillator();
  partial.frequency.value = freq * 2.01;
  const partialAmp = ctx.createGain();
  partialAmp.gain.setValueAtTime(0.0001, at);
  partialAmp.gain.linearRampToValueAtTime(velocity * 0.12, at + 0.003);
  partialAmp.gain.setTargetAtTime(0.0001, at + 0.004, decay / 9);
  partial.connect(partialAmp).connect(dest);

  // Strike: a 3 ms band-limited noise tick, like the mallet touching the bar.
  const tick = ctx.createBufferSource();
  tick.buffer = noise(ctx, 0.012);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = Math.min(9000, freq * 4);
  band.Q.value = 1.2;
  const tickAmp = ctx.createGain();
  tickAmp.gain.setValueAtTime(velocity * 0.18, at);
  tickAmp.gain.exponentialRampToValueAtTime(0.0001, at + 0.012);
  tick.connect(band).connect(tickAmp).connect(dest);

  const stop = at + decay * 1.6 + 0.1;
  for (const osc of [carrier, modulator, partial]) { osc.start(at); osc.stop(stop); }
  tick.start(at);
}

/** A knock on wood: a short resonant noise burst with a low thump. */
function knock(ctx: OfflineAudioContext, out: AudioNode, at: number, velocity = 0.8, pan = 0) {
  const dest = panner(ctx, out, pan);
  const burst = ctx.createBufferSource();
  burst.buffer = noise(ctx, 0.08);
  const body = ctx.createBiquadFilter();
  body.type = "bandpass";
  body.frequency.value = 780;
  body.Q.value = 5;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(velocity * 2.6, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
  burst.connect(body).connect(amp).connect(dest);
  burst.start(at);

  const thump = ctx.createOscillator();
  thump.frequency.setValueAtTime(190, at);
  thump.frequency.exponentialRampToValueAtTime(110, at + 0.08);
  const thumpAmp = ctx.createGain();
  thumpAmp.gain.setValueAtTime(velocity * 1.2, at);
  thumpAmp.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
  thump.connect(thumpAmp).connect(dest);
  thump.start(at);
  thump.stop(at + 0.12);
}

/** A soft round "bloop": a sine that glides up quickly, like a drop of water. */
function drop(ctx: OfflineAudioContext, out: AudioNode, at: number, from: number, to: number, velocity = 0.6, pan = 0) {
  const dest = panner(ctx, out, pan);
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + 0.06);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.linearRampToValueAtTime(velocity, at + 0.006);
  amp.gain.setTargetAtTime(0.0001, at + 0.03, 0.035);
  osc.connect(amp).connect(dest);
  osc.start(at);
  osc.stop(at + 0.25);
}

/** A breath of air that rises or falls: used under presenting sounds. */
function air(ctx: OfflineAudioContext, out: AudioNode, at: number, length: number, rising: boolean, velocity = 0.25) {
  const source = ctx.createBufferSource();
  source.buffer = noise(ctx, length + 0.05);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(rising ? 500 : 3200, at);
  filter.frequency.exponentialRampToValueAtTime(rising ? 3200 : 500, at + length);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.linearRampToValueAtTime(velocity, at + length * 0.6);
  amp.gain.linearRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(amp).connect(out);
  source.start(at);
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext, seconds: number) {
  let buffer = noiseCache.get(ctx);
  if (!buffer || buffer.duration < seconds) {
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * Math.max(seconds, 0.5)), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  return buffer;
}

/** A small, warm room: stereo decaying noise with early reflections, darker over time. */
function roomImpulse(ctx: BaseAudioContext, seconds = 1.3) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / ctx.sampleRate;
      // One-pole low-pass that closes over time: the tail gets darker, like a real room.
      const smoothing = Math.min(0.92, 0.35 + t * 0.6);
      low = low * smoothing + (Math.random() * 2 - 1) * (1 - smoothing);
      data[i] = low * Math.exp(-t * 4.2);
    }
    // Early reflections, slightly different per ear.
    for (const [time, gain] of [[0.011, 0.5], [0.019, 0.35], [0.027, 0.28], [0.041, 0.2]] as const) {
      const index = Math.floor((time + channel * 0.003) * ctx.sampleRate);
      if (index < length) data[index] += gain;
    }
  }
  return impulse;
}

/* ───────────── The sounds ───────────── */

interface Design { length: number; level: number; render: Render }

const DESIGNS: Record<UiSound, Design> = {
  // You join: a rising arpeggio that settles on the octave, moving left to right.
  join: { length: 2.1, level: 0.9, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.D5, at: 0, velocity: 0.62, pan: -0.25, decay: 0.7, ratio: 2, brightness: 1.1 });
    mallet(ctx, out, { freq: NOTE.Fs5, at: 0.075, velocity: 0.64, pan: -0.08, decay: 0.7, ratio: 2, brightness: 1.1 });
    mallet(ctx, out, { freq: NOTE.A5, at: 0.15, velocity: 0.68, pan: 0.08, decay: 0.75, ratio: 2, brightness: 1.15 });
    mallet(ctx, out, { freq: NOTE.D6, at: 0.225, velocity: 0.8, pan: 0.22, decay: 1.3, ratio: 3.5, brightness: 0.9 });
  } },
  // You leave: the same notes falling, darker, ending low and soft.
  leave: { length: 2.1, level: 0.85, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.A5, at: 0, velocity: 0.62, pan: 0.2, decay: 0.7, ratio: 2, brightness: 0.9 });
    mallet(ctx, out, { freq: NOTE.Fs5, at: 0.09, velocity: 0.6, pan: 0.05, decay: 0.75, ratio: 2, brightness: 0.85 });
    mallet(ctx, out, { freq: NOTE.D5, at: 0.18, velocity: 0.62, pan: -0.1, decay: 0.8, ratio: 2, brightness: 0.8 });
    mallet(ctx, out, { freq: NOTE.A4, at: 0.27, velocity: 0.7, pan: -0.2, decay: 1.3, ratio: 1, brightness: 0.7 });
  } },
  // Mic on: two quick notes up, bright and short.
  unmute: { length: 0.55, level: 0.7, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.A5, at: 0, velocity: 0.55, decay: 0.2, ratio: 2, brightness: 1.2 });
    mallet(ctx, out, { freq: NOTE.D6, at: 0.045, velocity: 0.7, decay: 0.3, ratio: 3.5, brightness: 0.9 });
  } },
  // Mic off: the same two notes down, softer and darker.
  mute: { length: 0.55, level: 0.65, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.D6, at: 0, velocity: 0.5, decay: 0.18, ratio: 2, brightness: 0.8 });
    mallet(ctx, out, { freq: NOTE.A5, at: 0.05, velocity: 0.62, decay: 0.28, ratio: 1, brightness: 0.6 });
  } },
  // Raised hand: a bright glass chord that rings, to get attention without shouting.
  hand: { length: 2, level: 0.8, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.Fs5, at: 0, velocity: 0.45, pan: -0.15, decay: 1.1, ratio: 3.5, brightness: 0.7 });
    mallet(ctx, out, { freq: NOTE.A5, at: 0.012, velocity: 0.45, pan: 0.15, decay: 1.1, ratio: 3.5, brightness: 0.7 });
    mallet(ctx, out, { freq: NOTE.D6, at: 0.09, velocity: 0.7, decay: 1.3, ratio: 3.5, brightness: 0.85 });
  } },
  // New message: a soft drop followed by a small high bell.
  message: { length: 1.1, level: 0.7, render: (ctx, out) => {
    drop(ctx, out, 0, 620, 1080, 0.5, -0.1);
    mallet(ctx, out, { freq: NOTE.B5, at: 0.07, velocity: 0.55, pan: 0.1, decay: 0.7, ratio: 3.5, brightness: 0.8 });
  } },
  // Someone joins: a gentle step up (quieter than your own join).
  personJoined: { length: 1.1, level: 0.65, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.E5, at: 0, velocity: 0.55, pan: -0.1, decay: 0.55, ratio: 2, brightness: 1 });
    mallet(ctx, out, { freq: NOTE.B5, at: 0.085, velocity: 0.62, pan: 0.1, decay: 0.85, ratio: 2, brightness: 1 });
  } },
  // Someone leaves: the same step down.
  personLeft: { length: 1.1, level: 0.6, render: (ctx, out) => {
    mallet(ctx, out, { freq: NOTE.B5, at: 0, velocity: 0.52, pan: 0.1, decay: 0.55, ratio: 2, brightness: 0.85 });
    mallet(ctx, out, { freq: NOTE.E5, at: 0.09, velocity: 0.6, pan: -0.1, decay: 0.85, ratio: 1, brightness: 0.75 });
  } },
  // Presenting starts: a rising breath under three quick glass notes.
  presentStart: { length: 1.3, level: 0.75, render: (ctx, out) => {
    air(ctx, out, 0, 0.32, true, 0.2);
    mallet(ctx, out, { freq: NOTE.D5, at: 0.12, velocity: 0.48, pan: -0.2, decay: 0.45, ratio: 3.5, brightness: 0.8 });
    mallet(ctx, out, { freq: NOTE.A5, at: 0.17, velocity: 0.52, decay: 0.5, ratio: 3.5, brightness: 0.8 });
    mallet(ctx, out, { freq: NOTE.E6, at: 0.22, velocity: 0.6, pan: 0.2, decay: 0.9, ratio: 3.5, brightness: 0.8 });
  } },
  // Presenting stops: the reverse, settling down.
  presentStop: { length: 1.3, level: 0.7, render: (ctx, out) => {
    air(ctx, out, 0, 0.3, false, 0.16);
    mallet(ctx, out, { freq: NOTE.E6, at: 0.05, velocity: 0.48, pan: 0.2, decay: 0.45, ratio: 3.5, brightness: 0.7 });
    mallet(ctx, out, { freq: NOTE.A5, at: 0.1, velocity: 0.5, decay: 0.5, ratio: 2, brightness: 0.7 });
    mallet(ctx, out, { freq: NOTE.D5, at: 0.15, velocity: 0.58, pan: -0.2, decay: 0.85, ratio: 2, brightness: 0.65 });
  } },
  // A reaction: one tiny, playful drop.
  reaction: { length: 0.6, level: 0.5, render: (ctx, out) => {
    drop(ctx, out, 0, 700, 1400, 0.5);
  } },
  // Someone asks to join: two knocks on wood, then a soft bell.
  knock: { length: 1.4, level: 0.85, render: (ctx, out) => {
    knock(ctx, out, 0, 0.8, -0.1);
    knock(ctx, out, 0.15, 0.7, 0.1);
    mallet(ctx, out, { freq: NOTE.A5, at: 0.36, velocity: 0.34, decay: 0.8, ratio: 3.5, brightness: 0.7 });
  } },
};

/** Renders one sound through the full chain: instrument → warmth → room → glue → normalize. */
async function render(sound: UiSound): Promise<AudioBuffer> {
  const design = DESIGNS[sound];
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * design.length), RATE);

  const dry = ctx.createGain();
  dry.gain.value = 1;
  // Warmth: roll off harsh highs, trim a little mud.
  const highShelf = ctx.createBiquadFilter();
  highShelf.type = "highshelf";
  highShelf.frequency.value = 7500;
  highShelf.gain.value = -4;
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = "highpass";
  lowCut.frequency.value = 140;
  lowCut.Q.value = 0.6;

  const room = ctx.createConvolver();
  room.buffer = roomImpulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.2;

  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -18;
  glue.knee.value = 12;
  glue.ratio.value = 2.5;
  glue.attack.value = 0.004;
  glue.release.value = 0.12;

  dry.connect(highShelf).connect(lowCut);
  lowCut.connect(glue);
  lowCut.connect(room).connect(wet).connect(glue);
  glue.connect(ctx.destination);

  design.render(ctx, dry);
  const buffer = await ctx.startRendering();

  // Normalize every sound to the same peak, then apply its intended level.
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
  }
  const scale = peak > 0 ? (0.7 / peak) * design.level : 1;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) data[i] *= scale;
    // A gentle 90 ms fade at the end, so tails never cut off or click.
    const fade = Math.floor(RATE * 0.09);
    for (let i = 0; i < fade; i += 1) data[data.length - 1 - i] *= (i / fade) ** 2;
  }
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
    master.gain.value = 0.42;
    master.connect(context.destination);
    // Prepare every sound in the background so the first play is instant.
    for (const sound of UI_SOUNDS) void buffer(sound).catch(() => {});
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

/** Exposed for the waveform check page and tests of the sound design. */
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
  if (now - (lastPlayed.get(sound) ?? 0) < 180) return;
  lastPlayed.set(sound, now);
  try {
    const audio = output();
    if (!audio || !master) return;
    const out = master;
    void buffer(sound).then((clip) => {
      if (audio.state === "closed") return;
      const source = audio.createBufferSource();
      source.buffer = clip;
      // A tiny human variation: never two identical plays.
      source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.012;
      const gain = audio.createGain();
      gain.gain.value = 0.94 + Math.random() * 0.06;
      source.connect(gain).connect(out);
      source.start(audio.currentTime + 0.005);
    }).catch(() => {});
  } catch { /* sounds are a nicety; never break the call */ }
}
