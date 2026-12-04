"use client";

import { Track, type AudioProcessorOptions, type TrackProcessor } from "livekit-client";

/**
 * Fallback noise filter for browsers where Krisp is unavailable.
 *
 * Keyboard and mouse clicks are short, broadband bursts; speech is sustained
 * and carries most of its energy below ~3 kHz. The gate only opens when the
 * signal is loud enough above the room's noise floor, voice-like (speech band
 * stronger than the treble band) for most of a ~45 ms window, and then holds
 * open through a sentence. A 30 ms lookahead keeps the start of words intact.
 * When closed it attenuates by 30 dB instead of muting, so it never sounds choppy.
 */
const WORKLET_SOURCE = `
function biquad(type, frequency, q, rate) {
  const w = 2 * Math.PI * frequency / rate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === "bandpass") { b0 = alpha; b1 = 0; b2 = -alpha; }
  else { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; }
  const a0 = 1 + alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * cos / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
}
function run(f, x) {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y;
  return y;
}
class OrbitKeyboardGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.delay = new Float32Array(Math.round(sampleRate * 0.03));
    this.position = 0;
    this.speechBand = biquad("bandpass", 900, 0.55, sampleRate);
    this.trebleBand = biquad("highpass", 4500, 0.7, sampleRate);
    this.floor = 0.001;
    this.window = new Uint8Array(16);
    this.windowIndex = 0;
    this.windowCount = 0;
    this.hold = 0;
    this.holdBlocks = Math.round(0.35 * sampleRate / 128);
    this.closed = 0.03;
    this.gain = this.closed;
    this.target = this.closed;
    this.attack = 1 - Math.exp(-1 / (0.004 * sampleRate));
    this.release = 1 - Math.exp(-1 / (0.12 * sampleRate));
  }
  process(inputs, outputs) {
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    const input = inputs[0] && inputs[0][0];
    if (!input) { output.fill(0); return true; }
    let total = 0, speech = 0, treble = 0;
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      total += x * x;
      const s = run(this.speechBand, x); speech += s * s;
      const t = run(this.trebleBand, x); treble += t * t;
    }
    const rms = Math.sqrt(total / input.length);
    this.floor = rms < this.floor ? this.floor * 0.85 + rms * 0.15 : this.floor * 1.0015;
    this.floor = Math.min(0.05, Math.max(0.00005, this.floor));
    const voiced = rms > this.floor * 3.2 && rms > 0.0025 && speech > treble * 1.6 ? 1 : 0;
    this.windowCount += voiced - this.window[this.windowIndex];
    this.window[this.windowIndex] = voiced;
    this.windowIndex = (this.windowIndex + 1) % this.window.length;
    if (this.windowCount >= 10) { this.target = 1; this.hold = this.holdBlocks; }
    else if (this.hold > 0) this.hold--;
    else this.target = this.closed;
    const coefficient = this.target > this.gain ? this.attack : this.release;
    for (let i = 0; i < input.length; i++) {
      const delayed = this.delay[this.position];
      this.delay[this.position] = input[i];
      this.position = (this.position + 1) % this.delay.length;
      this.gain += (this.target - this.gain) * coefficient;
      output[i] = delayed * this.gain;
    }
    return true;
  }
}
registerProcessor("orbit-keyboard-gate", OrbitKeyboardGate);
`;

const loadedContexts = new WeakSet<BaseAudioContext>();
let moduleUrl: string | null = null;

export class KeyboardGateProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  name = "orbit-keyboard-gate";
  processedTrack?: MediaStreamTrack;
  private nodes: AudioNode[] = [];

  static isSupported() {
    return typeof AudioWorkletNode !== "undefined" && typeof Blob !== "undefined";
  }

  async init({ track, audioContext }: AudioProcessorOptions) {
    await this.build(track, audioContext);
  }

  async restart({ track, audioContext }: AudioProcessorOptions) {
    await this.destroy();
    await this.build(track, audioContext);
  }

  async destroy() {
    this.nodes.forEach((node) => { try { node.disconnect(); } catch { /* already disconnected */ } });
    this.nodes = [];
    this.processedTrack = undefined;
  }

  private async build(track: MediaStreamTrack, context: AudioContext) {
    if (!loadedContexts.has(context)) {
      moduleUrl ??= URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
      await context.audioWorklet.addModule(moduleUrl);
      loadedContexts.add(context);
    }
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const rumble = context.createBiquadFilter();
    rumble.type = "highpass";
    rumble.frequency.value = 85; // desk thumps, fans and mains hum
    const gate = new AudioWorkletNode(context, "orbit-keyboard-gate", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit" });
    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    source.connect(rumble).connect(gate).connect(destination);
    this.nodes = [source, rumble, gate, destination];
    this.processedTrack = destination.stream.getAudioTracks()[0];
  }
}
