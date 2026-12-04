"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AudioPresets,
  ConnectionState,
  DisconnectReason,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type AudioCaptureOptions,
  type LocalAudioTrack,
  type LocalTrackPublication,
  type LocalVideoTrack,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
  type VideoCaptureOptions,
} from "livekit-client";
import { KeyboardGateProcessor } from "@/lib/keyboard-gate";
import type { MeetingSettings, NoiseMode, NoiseStatus, ScreenQuality, ScreenSurface, VideoQuality } from "@/lib/settings";

export type VoiceConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

export interface VoiceVideo {
  track: MediaStreamTrack;
  /** The LiveKit track, when there is one. Remote tracks must be attached through it so adaptive stream keeps them playing. */
  source?: Track;
}

export interface VoiceParticipant {
  id: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  handRaised: boolean;
  connectionQuality: string;
  video?: VoiceVideo;
}

export interface VoiceScreenTrack extends VoiceVideo {
  id: string;
  name: string;
  isLocal: boolean;
}

export interface VoiceReaction {
  id: string;
  emoji: string;
  name: string;
  isLocal: boolean;
}

export const REACTION_EMOJIS = ["💖", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎"] as const;

interface VoiceRoomOptions {
  preview: boolean;
  roomId: string;
  displayName: string;
  settings: MeetingSettings;
  getToken: () => Promise<{ token: string; serverUrl: string }>;
}

interface ConnectOptions {
  microphoneEnabled?: boolean;
  cameraEnabled?: boolean;
  displayName?: string;
}

type SinkAudioElement = HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };
type Signal = { type: "reaction"; emoji: string } | { type: "hand"; raised: boolean };
type KrispModule = typeof import("@livekit/krisp-noise-filter");

const SIGNAL_TOPIC = "orbit";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const VIDEO_PRESETS = { "360": VideoPresets.h360, "720": VideoPresets.h720, "1080": VideoPresets.h1080 } as const;
const isSafari = () => typeof navigator !== "undefined" && /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

/** Live audio levels, read per participant so only the tile that changed re-renders. */
export interface AudioLevelStore {
  subscribe: (listener: () => void) => () => void;
  get: (id: string) => number;
}

function createLevelStore() {
  let levels = new Map<string, number>();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    get(id: string) { return levels.get(id) ?? 0; },
    publish(next: Map<string, number>) {
      let changed = next.size !== levels.size;
      if (!changed) for (const [id, value] of next) if (levels.get(id) !== value) { changed = true; break; }
      if (!changed) return;
      levels = next;
      listeners.forEach((listener) => listener());
    },
  };
}

export function useAudioLevel(store: AudioLevelStore, id: string) {
  return useSyncExternalStore(store.subscribe, () => store.get(id), () => 0);
}

const deviceOrUndefined = (deviceId: string | undefined) => deviceId && deviceId !== "default" ? deviceId : undefined;

/**
 * Wideband voice capture. Echo cancellation is always on. With Krisp doing the
 * heavy lifting the browser's own suppressor is turned off so the two don't
 * fight; otherwise the browser suppressor (plus voice isolation where the
 * browser supports it) runs under the keyboard gate.
 */
const isAiMode = (noise: NoiseMode) => noise === "strong" || noise === "max";
/** Krisp's best model on desktops; the lighter one on phones and low-power machines. */
const krispQuality = () => typeof navigator !== "undefined" && !/android|iphone|ipad|mobile/i.test(navigator.userAgent) && (navigator.hardwareConcurrency ?? 4) >= 4 ? "high" : "medium";

function microphoneCapture(deviceId: string | undefined, noise: NoiseMode, krisp: boolean): AudioCaptureOptions {
  const browserSuppression = noise === "standard" || (isAiMode(noise) && !krisp);
  return {
    deviceId: deviceOrUndefined(deviceId),
    echoCancellation: true,
    noiseSuppression: browserSuppression,
    autoGainControl: true,
    voiceIsolation: isAiMode(noise) && !krisp,
    channelCount: 1,
    sampleRate: 48000,
  };
}

function previewConstraints(deviceId: string | undefined, noise: NoiseMode): MediaTrackConstraints {
  return {
    deviceId: deviceOrUndefined(deviceId) ? { exact: deviceId } : undefined,
    echoCancellation: true,
    noiseSuppression: noise !== "off",
    autoGainControl: true,
    channelCount: 1,
    sampleRate: 48000,
  };
}

function cameraCapture(deviceId: string | undefined, quality: VideoQuality): VideoCaptureOptions {
  return { deviceId: deviceOrUndefined(deviceId), resolution: VIDEO_PRESETS[quality].resolution, facingMode: "user" };
}

function readSignal(payload: Uint8Array): Signal | null {
  try {
    const value = JSON.parse(decoder.decode(payload)) as Partial<Signal>;
    if (value.type === "reaction" && typeof value.emoji === "string" && (REACTION_EMOJIS as readonly string[]).includes(value.emoji)) return { type: "reaction", emoji: value.emoji };
    if (value.type === "hand" && typeof value.raised === "boolean") return { type: "hand", raised: value.raised };
  } catch { /* ignore messages that are not ours */ }
  return null;
}

function mediaMessage(error: unknown, action: string): string {
  const device = action === "Camera" ? "camera" : "microphone";
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return `${action} permission was not granted. Check your browser permissions and try again.`;
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return `No ${device} was found. Connect one or join with it off.`;
    }
    if (error.name === "NotReadableError") {
      return `Your ${device} is unavailable. Check whether another app is using it.`;
    }
  }
  return error instanceof Error ? error.message : `${action} could not be started. Please try again.`;
}

/** Browser media is requested only in explicit connect/toggle actions. */
export function useVoiceRoom({ preview, roomId, displayName, settings, getToken }: VoiceRoomOptions) {
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [connectionState, setConnectionState] = useState<VoiceConnectionState>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenTracks, setScreenTracks] = useState<VoiceScreenTrack[]>([]);
  const [handRaised, setHandRaised] = useState(false);
  const [reactions, setReactions] = useState<VoiceReaction[]>([]);
  const [noiseStatus, setNoiseStatus] = useState<NoiseStatus>("off");
  /** Set when the host removed you, so the app can say so instead of "disconnected". */
  const [removedByHost, setRemovedByHost] = useState(false);
  const [levels] = useState(createLevelStore);
  const roomRef = useRef<Room | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterTrackIdRef = useRef<string | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const localLevelRef = useRef(0);
  const previewSpeakingRef = useRef(false);
  const microphonePendingRef = useRef<number | null>(null);
  const cameraPendingRef = useRef<number | null>(null);
  const screenPendingRef = useRef<number | null>(null);
  const inputRequestRef = useRef(0);
  const noiseRequestRef = useRef(0);
  const deafenedRef = useRef(false);
  const microphoneRef = useRef(false);
  const handRaisedRef = useRef(false);
  const handsRef = useRef(new Map<string, boolean>());
  const reactionTimersRef = useRef(new Set<number>());
  const connectionRef = useRef<VoiceConnectionState>("disconnected");
  const generationRef = useRef(0);
  const outputDeviceRef = useRef("default");
  const krispRef = useRef<KrispModule | null>(null);
  const appliedModeRef = useRef<NoiseMode | null>(null);
  const participantNameRef = useRef(displayName);
  const mountedRef = useRef(true);
  const optionsRef = useRef({ displayName, getToken });
  optionsRef.current = { displayName, getToken };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Load Krisp in the background so it is ready (or known unsupported) before joining.
  useEffect(() => {
    let cancelled = false;
    void import("@livekit/krisp-noise-filter").then((module) => { if (!cancelled) krispRef.current = module; }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const krispAvailable = () => {
    try { return Boolean(krispRef.current?.isKrispNoiseFilterSupported()); } catch { return false; }
  };

  const updateConnection = useCallback((state: VoiceConnectionState) => {
    connectionRef.current = state;
    if (mountedRef.current) setConnectionState(state);
  }, []);

  const updateMicrophone = useCallback((enabled: boolean) => {
    microphoneRef.current = enabled;
    if (mountedRef.current) setMicrophoneEnabled(enabled);
  }, []);

  const stopMeter = useCallback(() => {
    if (meterFrameRef.current !== null) cancelAnimationFrame(meterFrameRef.current);
    meterFrameRef.current = null;
    if (audioContextRef.current) void audioContextRef.current.close().catch(() => {});
    audioContextRef.current = null;
    meterTrackIdRef.current = null;
    localLevelRef.current = 0;
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    stopMeter();
    if (typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    audioContextRef.current = context;
    meterTrackIdRef.current = stream.getAudioTracks()[0]?.id ?? null;
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    context.createMediaStreamSource(stream).connect(analyser);
    const values = new Uint8Array(analyser.fftSize);
    let lastUpdate = 0;
    const sample = (time: number) => {
      if (audioContextRef.current !== context || !mountedRef.current) return;
      if (time - lastUpdate > 50) {
        analyser.getByteTimeDomainData(values);
        let sum = 0;
        for (const value of values) sum += ((value - 128) / 128) ** 2;
        const level = microphoneRef.current ? Math.min(1, Math.sqrt(sum / values.length) * 6) : 0;
        // Fast attack, slow release, so the speaking ring feels natural.
        localLevelRef.current = level > localLevelRef.current ? level : localLevelRef.current * 0.82 + level * 0.18;
        if (preview) {
          const speaking = localLevelRef.current > 0.06;
          if (speaking !== previewSpeakingRef.current) {
            previewSpeakingRef.current = speaking;
            setParticipants((current) => current.map((participant) => participant.isLocal
              ? { ...participant, isSpeaking: speaking, isMuted: !microphoneRef.current }
              : participant));
          }
        }
        lastUpdate = time;
      }
      meterFrameRef.current = requestAnimationFrame(sample);
    };
    void context.resume().catch(() => {});
    meterFrameRef.current = requestAnimationFrame(sample);
  }, [preview, stopMeter]);

  const clearAudioElements = useCallback(() => {
    audioElementsRef.current.forEach((element) => { element.pause(); element.srcObject = null; element.remove(); });
    audioElementsRef.current.clear();
    audioContainerRef.current?.remove();
    audioContainerRef.current = null;
  }, []);

  const resetSignals = useCallback(() => {
    handRaisedRef.current = false;
    handsRef.current.clear();
    reactionTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    reactionTimersRef.current.clear();
    if (mountedRef.current) { setHandRaised(false); setReactions([]); }
  }, []);

  const pushReaction = useCallback((emoji: string, name: string, isLocal: boolean) => {
    if (!mountedRef.current) return;
    const reaction = { id: crypto.randomUUID(), emoji, name, isLocal };
    setReactions((current) => [...current.slice(-20), reaction]);
    const timer = window.setTimeout(() => {
      reactionTimersRef.current.delete(timer);
      if (mountedRef.current) setReactions((current) => current.filter((item) => item.id !== reaction.id));
    }, 4200);
    reactionTimersRef.current.add(timer);
  }, []);

  /** Local preview mode has no room: keep the single local participant in sync by hand. */
  const updatePreviewLocal = useCallback((patch: Partial<VoiceParticipant>) => {
    setParticipants((current) => current.map((participant) => participant.isLocal ? { ...participant, ...patch } : participant));
  }, []);

  const resetVisibleState = useCallback(() => {
    if (!mountedRef.current) return;
    setParticipants([]);
    setScreenTracks([]);
    setScreenSharing(false);
    setCameraEnabled(false);
    setDeafened(false);
    setAudioBlocked(false);
    setNoiseStatus("off");
  }, []);

  const disconnect = useCallback(async () => {
    generationRef.current += 1;
    const room = roomRef.current;
    roomRef.current = null;
    room?.removeAllListeners();
    [micStreamRef, cameraStreamRef, displayStreamRef].forEach((ref) => { ref.current?.getTracks().forEach((track) => track.stop()); ref.current = null; });
    stopMeter();
    clearAudioElements();
    resetSignals();
    updateMicrophone(false);
    deafenedRef.current = false;
    previewSpeakingRef.current = false;
    updateConnection("disconnected");
    resetVisibleState();
    if (mountedRef.current) setError(null);
    if (room) await room.disconnect(true);
  }, [clearAudioElements, resetSignals, resetVisibleState, stopMeter, updateConnection, updateMicrophone]);

  useEffect(() => {
    mountedRef.current = true;
    // The previous room's cleanup runs while mountedRef is false. Reset visible
    // state here as well so callers can switch roomId without an explicit leave.
    resetVisibleState();
    setHandRaised(false);
    setReactions([]);
    setError(null);
    updateMicrophone(false);
    updateConnection("disconnected");
    return () => { mountedRef.current = false; void disconnect(); };
  }, [roomId, preview, disconnect, resetVisibleState, updateConnection, updateMicrophone]);

  // Publish audio levels ~10 times a second while in a call.
  useEffect(() => {
    if (connectionState !== "connected" && connectionState !== "reconnecting") { levels.publish(new Map()); return; }
    const quantize = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 20) / 20;
    const timer = window.setInterval(() => {
      const next = new Map<string, number>();
      const local = quantize(microphoneRef.current ? localLevelRef.current : 0);
      const room = roomRef.current;
      if (room) {
        next.set(room.localParticipant.identity, local);
        room.remoteParticipants.forEach((participant) => {
          next.set(participant.identity, participant.isSpeaking ? quantize(Math.max(0.3, participant.audioLevel * 3)) : 0);
        });
      } else if (preview) {
        next.set("preview-local", local);
      }
      levels.publish(next);
    }, 100);
    return () => window.clearInterval(timer);
  }, [connectionState, levels, preview]);

  const syncRoom = useCallback((room: Room) => {
    if (!mountedRef.current || roomRef.current !== room) return;
    const allParticipants: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
    setParticipants(allParticipants.map((participant) => {
      const isLocal = participant === room.localParticipant;
      const camera = participant.getTrackPublication(Track.Source.Camera);
      return {
        id: participant.identity,
        name: isLocal ? participantNameRef.current : participant.name || "Guest",
        isLocal,
        isSpeaking: participant.isSpeaking,
        isMuted: !participant.isMicrophoneEnabled,
        handRaised: isLocal ? handRaisedRef.current : handsRef.current.get(participant.identity) === true,
        connectionQuality: participant.connectionQuality,
        video: camera?.track && !camera.isMuted ? { track: camera.track.mediaStreamTrack, source: camera.track } : undefined,
      };
    }));
    updateMicrophone(room.localParticipant.isMicrophoneEnabled);
    setCameraEnabled(room.localParticipant.isCameraEnabled);
    setScreenSharing(room.localParticipant.isScreenShareEnabled);
    const screens: VoiceScreenTrack[] = [];
    allParticipants.forEach((participant) => {
      participant.videoTrackPublications.forEach((publication) => {
        if (publication.source === Track.Source.ScreenShare && publication.track && !publication.isMuted) {
          const isLocal = participant === room.localParticipant;
          screens.push({
            id: publication.trackSid,
            name: isLocal ? participantNameRef.current : participant.name || "Guest",
            track: publication.track.mediaStreamTrack,
            source: publication.track,
            isLocal,
          });
        }
      });
    });
    // Show the most recent presenter first, and remote presenters before your own preview.
    setScreenTracks(screens.reverse().sort((a, b) => Number(a.isLocal) - Number(b.isLocal)));
    const micTrack = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (micTrack?.mediaStreamTrack && meterTrackIdRef.current !== micTrack.mediaStreamTrack.id) {
      startMeter(new MediaStream([micTrack.mediaStreamTrack]));
    } else if (!micTrack) {
      stopMeter();
    }
  }, [startMeter, stopMeter, updateMicrophone]);

  /** Puts the right noise filter on the published microphone: Krisp, then the keyboard gate, then the browser's own. */
  const applyNoiseFilter = useCallback(async (room: Room) => {
    const request = ++noiseRequestRef.current;
    const current = () => request === noiseRequestRef.current && roomRef.current === room && mountedRef.current;
    const noise = settingsRef.current.noise;
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    const fallbackStatus: NoiseStatus = noise === "off" ? "off" : "browser";
    if (!track) { if (current()) setNoiseStatus(fallbackStatus); return; }
    const active = track.getProcessor();
    if (!isAiMode(noise)) {
      appliedModeRef.current = null;
      if (active) await track.stopProcessor().catch(() => {});
      if (current()) setNoiseStatus(fallbackStatus);
      return;
    }
    const voices = noise === "max";
    if (active?.name === "livekit-noise-filter" && appliedModeRef.current === noise) { if (current()) setNoiseStatus(voices ? "krisp-voices" : "krisp"); return; }
    if (active?.name === "orbit-keyboard-gate" && !krispAvailable()) { if (current()) setNoiseStatus("keyboard-gate"); return; }
    if (krispAvailable() && krispRef.current) {
      // Maximum also removes other voices nearby (background voice cancellation). If the
      // project's plan doesn't include it, fall back to normal Krisp noise removal.
      for (const useBVC of voices ? [true, false] : [false]) {
        try {
          await track.setProcessor(krispRef.current.KrispNoiseFilter({ quality: krispQuality(), useBVC }));
          appliedModeRef.current = noise;
          if (current()) setNoiseStatus(useBVC ? "krisp-voices" : "krisp");
          return;
        } catch { /* try the next option */ }
      }
    }
    if (KeyboardGateProcessor.isSupported()) {
      try {
        await track.setProcessor(new KeyboardGateProcessor());
        if (current()) setNoiseStatus("keyboard-gate");
        return;
      } catch { /* the browser's own suppression still runs */ }
    }
    if (current()) setNoiseStatus("browser");
  }, []);

  const publishSignal = useCallback((room: Room, signal: Signal, destinationIdentities?: string[]) => {
    void room.localParticipant.publishData(encoder.encode(JSON.stringify(signal)), { reliable: true, topic: SIGNAL_TOPIC, destinationIdentities }).catch(() => {});
  }, []);

  const connect = useCallback(async (connectOptions: ConnectOptions = {}) => {
    if (connectionRef.current !== "disconnected") return;
    setError(null);
    const generation = ++generationRef.current;
    const wantsMicrophone = connectOptions.microphoneEnabled === true;
    const wantsCamera = connectOptions.cameraEnabled === true;
    const prefs = settingsRef.current;
    participantNameRef.current = connectOptions.displayName?.trim() || optionsRef.current.displayName;
    const current = () => generation === generationRef.current && mountedRef.current;
    const micUnavailable = () => { if (current()) setError("You joined muted because the microphone could not start. Check your browser permissions and audio settings."); };
    const cameraUnavailable = () => { if (current()) setError("Your camera could not start. Check your browser permissions or whether another app is using it."); };
    updateConnection("connecting");
    setRemovedByHost(false);
    try {
      if (preview) {
        let stream: MediaStream | null = null;
        let camera: MediaStream | null = null;
        if (wantsMicrophone) {
          try {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone is unavailable.");
            stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(prefs.inputDeviceId, prefs.noise) });
          } catch { micUnavailable(); }
        }
        if (wantsCamera) {
          try {
            const preset = VIDEO_PRESETS[prefs.videoQuality].resolution;
            camera = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceOrUndefined(prefs.cameraDeviceId) ? { exact: prefs.cameraDeviceId } : undefined, width: { ideal: preset.width }, height: { ideal: preset.height } } });
          } catch { cameraUnavailable(); }
        }
        if (!current()) {
          stream?.getTracks().forEach((track) => track.stop());
          camera?.getTracks().forEach((track) => track.stop());
          return;
        }
        micStreamRef.current = stream;
        cameraStreamRef.current = camera;
        updateMicrophone(Boolean(stream));
        const cameraTrack = camera?.getVideoTracks()[0];
        setCameraEnabled(Boolean(cameraTrack));
        setNoiseStatus(prefs.noise === "off" ? "off" : "browser");
        setParticipants([{ id: "preview-local", name: participantNameRef.current, isLocal: true, isSpeaking: false, isMuted: !stream, handRaised: false, connectionQuality: "excellent", video: cameraTrack ? { track: cameraTrack } : undefined }]);
        updateConnection("connected");
        if (stream) startMeter(stream);
        return;
      }

      const credentials = await optionsRef.current.getToken();
      if (!current()) return;
      const videoPreset = VIDEO_PRESETS[prefs.videoQuality];
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: microphoneCapture(prefs.inputDeviceId, prefs.noise, krispAvailable()),
        videoCaptureDefaults: cameraCapture(prefs.cameraDeviceId, prefs.videoQuality),
        audioOutput: outputDeviceRef.current !== "default" ? { deviceId: outputDeviceRef.current } : undefined,
        publishDefaults: {
          // 48 kbps Opus with redundancy: clear, full-band voice that survives packet loss.
          audioPreset: AudioPresets.music,
          dtx: true,
          red: true,
          simulcast: true,
          videoEncoding: videoPreset.encoding,
          screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
          screenShareSimulcastLayers: [ScreenSharePresets.h720fps5],
        },
      });
      roomRef.current = room;
      let joined = false;
      const sync = () => syncRoom(room);
      const attachAudio = (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio || audioElementsRef.current.has(track.sid || track.mediaStreamTrack.id)) return;
        const element = track.attach() as HTMLAudioElement;
        element.autoplay = true;
        element.setAttribute("playsinline", "");
        element.muted = deafenedRef.current;
        if (!audioContainerRef.current) {
          const container = document.createElement("div");
          container.style.display = "none";
          container.dataset.orbitAudio = "true";
          document.body.appendChild(container);
          audioContainerRef.current = container;
        }
        audioContainerRef.current.appendChild(element);
        audioElementsRef.current.set(track.sid || track.mediaStreamTrack.id, element);
        if (outputDeviceRef.current !== "default" && "setSinkId" in element) {
          void (element as SinkAudioElement).setSinkId?.(outputDeviceRef.current).catch(() => {});
        }
        void element.play().catch(() => {
          if (current() && !deafenedRef.current) setAudioBlocked(true);
        });
      };
      room.on(RoomEvent.TrackSubscribed, (track) => { attachAudio(track); sync(); });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) track.detach().forEach((element) => element.remove());
        audioElementsRef.current.delete(track.sid || track.mediaStreamTrack.id);
        sync();
      });
      room.on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) => {
        if (handRaisedRef.current) publishSignal(room, { type: "hand", raised: true }, [participant.identity]);
        sync();
      });
      room.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
        handsRef.current.delete(participant.identity);
        sync();
      });
      room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        if (topic !== SIGNAL_TOPIC || !participant || !current()) return;
        const signal = readSignal(payload);
        if (signal?.type === "reaction") pushReaction(signal.emoji, participant.name || "Guest", false);
        if (signal?.type === "hand") { handsRef.current.set(participant.identity, signal.raised); sync(); }
      });
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (current()) setAudioBlocked(!room.canPlaybackAudio && !deafenedRef.current);
      });
      room.on(RoomEvent.LocalTrackPublished, (publication: LocalTrackPublication) => {
        if (publication.source === Track.Source.Microphone) void applyNoiseFilter(room);
        sync();
      });
      room.on(RoomEvent.ParticipantNameChanged, sync);
      room.on(RoomEvent.ActiveSpeakersChanged, sync);
      room.on(RoomEvent.TrackMuted, sync);
      room.on(RoomEvent.TrackUnmuted, sync);
      room.on(RoomEvent.TrackPublished, sync);
      room.on(RoomEvent.TrackUnpublished, sync);
      room.on(RoomEvent.LocalTrackUnpublished, sync);
      room.on(RoomEvent.ConnectionQualityChanged, sync);
      room.on(RoomEvent.MediaDevicesError, (mediaError) => {
        if (joined && current()) setError(mediaMessage(mediaError, "Microphone"));
      });
      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (!joined || roomRef.current !== room || !current() || state === ConnectionState.Disconnected) return;
        updateConnection(state === ConnectionState.SignalReconnecting ? "reconnecting" : state as VoiceConnectionState);
      });
      room.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (!joined || roomRef.current !== room) return;
        if (mountedRef.current) setRemovedByHost(reason === DisconnectReason.PARTICIPANT_REMOVED);
        generationRef.current += 1;
        roomRef.current = null;
        room.removeAllListeners();
        stopMeter();
        clearAudioElements();
        resetSignals();
        updateMicrophone(false);
        updateConnection("disconnected");
        deafenedRef.current = false;
        resetVisibleState();
      });
      await room.connect(credentials.serverUrl, credentials.token);
      if (!current()) return;
      void room.startAudio().catch(() => { if (current() && !deafenedRef.current) setAudioBlocked(true); });
      if (wantsMicrophone) {
        try { await room.localParticipant.setMicrophoneEnabled(true); }
        catch { micUnavailable(); }
      }
      if (wantsCamera && current()) {
        try { await room.localParticipant.setCameraEnabled(true, cameraCapture(settingsRef.current.cameraDeviceId, settingsRef.current.videoQuality)); }
        catch { cameraUnavailable(); }
      }
      if (!current()) return;
      if (room.state === ConnectionState.Disconnected) throw new Error("The call disconnected while joining. Try joining again.");
      room.remoteParticipants.forEach((participant) => participant.audioTrackPublications.forEach((publication) => {
        if (publication.track) attachAudio(publication.track);
      }));
      syncRoom(room);
      joined = true;
      updateConnection(room.state === ConnectionState.Connected ? "connected" : "reconnecting");
    } catch (cause) {
      if (!current()) return;
      await disconnect();
      throw new Error(cause instanceof Error && cause.message ? cause.message : "Could not connect to the voice call. Try joining again.");
    }
  }, [applyNoiseFilter, clearAudioElements, disconnect, preview, publishSignal, pushReaction, resetSignals, resetVisibleState, startMeter, stopMeter, syncRoom, updateConnection, updateMicrophone]);

  const toggleMicrophone = useCallback(async () => {
    if (connectionRef.current !== "connected") throw new Error("Join the room before turning on your microphone.");
    const generation = generationRef.current;
    if (microphonePendingRef.current === generation) return;
    microphonePendingRef.current = generation;
    setError(null);
    const enable = !microphoneRef.current;
    try {
      if (preview) {
        if (enable && !micStreamRef.current) {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires HTTPS or localhost.");
          const stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(settingsRef.current.inputDeviceId, settingsRef.current.noise) });
          if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
          micStreamRef.current = stream;
          startMeter(stream);
        }
        micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = enable; });
        updateMicrophone(enable);
        previewSpeakingRef.current = false;
        updatePreviewLocal({ isMuted: !enable, isSpeaking: false });
      } else if (roomRef.current) {
        const room = roomRef.current;
        await room.localParticipant.setMicrophoneEnabled(enable);
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    } finally {
      if (microphonePendingRef.current === generation) microphonePendingRef.current = null;
    }
  }, [preview, startMeter, syncRoom, updateMicrophone, updatePreviewLocal]);

  const startPreviewCamera = useCallback(async (generation: number) => {
    const prefs = settingsRef.current;
    const preset = VIDEO_PRESETS[prefs.videoQuality].resolution;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access requires HTTPS or localhost.");
    const stream = await navigator.mediaDevices.getUserMedia({ video: {
      deviceId: deviceOrUndefined(prefs.cameraDeviceId) ? { exact: prefs.cameraDeviceId } : undefined,
      width: { ideal: preset.width }, height: { ideal: preset.height },
    } });
    if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    setCameraEnabled(Boolean(track));
    updatePreviewLocal({ video: track ? { track } : undefined });
  }, [updatePreviewLocal]);

  const toggleCamera = useCallback(async () => {
    if (connectionRef.current !== "connected") throw new Error("Join the room before turning on your camera.");
    const generation = generationRef.current;
    if (cameraPendingRef.current === generation) return;
    cameraPendingRef.current = generation;
    setError(null);
    try {
      if (preview) {
        if (cameraStreamRef.current) {
          cameraStreamRef.current.getTracks().forEach((track) => track.stop());
          cameraStreamRef.current = null;
          setCameraEnabled(false);
          updatePreviewLocal({ video: undefined });
        } else {
          await startPreviewCamera(generation);
        }
      } else if (roomRef.current) {
        const room = roomRef.current;
        const enable = !room.localParticipant.isCameraEnabled;
        await room.localParticipant.setCameraEnabled(enable, enable ? cameraCapture(settingsRef.current.cameraDeviceId, settingsRef.current.videoQuality) : undefined);
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Camera"); setError(message); throw new Error(message);
    } finally {
      if (cameraPendingRef.current === generation) cameraPendingRef.current = null;
    }
  }, [preview, startPreviewCamera, syncRoom, updatePreviewLocal]);

  const toggleDeafen = useCallback(() => {
    if (audioBlocked && !deafenedRef.current) {
      const room = roomRef.current;
      void room?.startAudio().then(() => { if (roomRef.current === room) setAudioBlocked(false); }).catch(() => {
        if (roomRef.current === room) setError("Your browser is blocking call audio. Check the site’s sound permissions.");
      });
      audioElementsRef.current.forEach((element) => { void element.play().catch(() => {}); });
      return;
    }
    const value = !deafenedRef.current;
    deafenedRef.current = value;
    setDeafened(value);
    audioElementsRef.current.forEach((element) => {
      element.muted = value;
      if (!value) void element.play().catch(() => {});
    });
    if (!value) void roomRef.current?.startAudio().catch(() => {});
  }, [audioBlocked]);

  const toggleScreenShare = useCallback(async (choice?: { quality: ScreenQuality; audio: boolean; surface: ScreenSurface }) => {
    if (connectionRef.current !== "connected") throw new Error("Join the room before sharing your screen.");
    const generation = generationRef.current;
    if (screenPendingRef.current === generation) return;
    screenPendingRef.current = generation;
    setError(null);
    const screenQuality = choice?.quality ?? settingsRef.current.screenQuality;
    const screenAudio = choice?.audio ?? settingsRef.current.screenAudio;
    const displaySurface = choice?.surface ?? settingsRef.current.screenSurface;
    const motion = screenQuality === "motion";
    const frameRate = motion ? 30 : 15;
    try {
      if (preview) {
        if (displayStreamRef.current) {
          displayStreamRef.current.getTracks().forEach((track) => track.stop());
          displayStreamRef.current = null;
          setScreenSharing(false); setScreenTracks([]);
          return;
        }
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Screen sharing is not supported by this browser. Try a desktop browser over HTTPS or localhost.");
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate, displaySurface }, audio: screenAudio });
        if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
        const track = stream.getVideoTracks()[0];
        if (!track) { stream.getTracks().forEach((item) => item.stop()); return; }
        track.contentHint = motion ? "motion" : "detail";
        displayStreamRef.current = stream;
        track.addEventListener("ended", () => {
          if (displayStreamRef.current !== stream) return;
          stream.getTracks().forEach((item) => item.stop());
          displayStreamRef.current = null;
          if (mountedRef.current) { setScreenSharing(false); setScreenTracks([]); }
        }, { once: true });
        setScreenSharing(true);
        setScreenTracks([{ id: track.id, name: participantNameRef.current, track, isLocal: true }]);
      } else if (roomRef.current) {
        const room = roomRef.current;
        const enable = !room.localParticipant.isScreenShareEnabled;
        const capture: ScreenShareCaptureOptions = {
          // Shared tab/system audio is music or video, not a voice: send it untouched.
          audio: screenAudio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
          contentHint: motion ? "motion" : "detail",
          video: { displaySurface },
          selfBrowserSurface: "exclude",
          surfaceSwitching: "include",
          systemAudio: screenAudio ? "include" : "exclude",
          // Safari captures at low resolution when any resolution is given.
          resolution: isSafari() ? undefined : { width: 1920, height: 1080, frameRate },
        };
        const publish: TrackPublishOptions = {
          audioPreset: AudioPresets.musicHighQualityStereo,
          dtx: false,
          screenShareEncoding: motion ? ScreenSharePresets.h1080fps30.encoding : ScreenSharePresets.h1080fps15.encoding,
          screenShareSimulcastLayers: motion ? [ScreenSharePresets.h720fps15] : [ScreenSharePresets.h720fps5],
          degradationPreference: motion ? "maintain-framerate" : "maintain-resolution",
        };
        await room.localParticipant.setScreenShareEnabled(enable, enable ? capture : undefined, enable ? publish : undefined);
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      if (cause instanceof DOMException && cause.name === "NotAllowedError") return; // the person closed the picker
      const message = mediaMessage(cause, "Screen sharing"); setError(message); throw new Error(message);
    } finally {
      if (screenPendingRef.current === generation) screenPendingRef.current = null;
    }
  }, [preview, syncRoom]);

  const toggleHand = useCallback(() => {
    if (connectionRef.current !== "connected" && connectionRef.current !== "reconnecting") return;
    const raised = !handRaisedRef.current;
    handRaisedRef.current = raised;
    setHandRaised(raised);
    const room = roomRef.current;
    if (room) { publishSignal(room, { type: "hand", raised }); syncRoom(room); }
    else updatePreviewLocal({ handRaised: raised });
  }, [publishSignal, syncRoom, updatePreviewLocal]);

  /** Renames you in the live call; everyone sees the new name right away. */
  const setDisplayName = useCallback(async (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    participantNameRef.current = clean;
    const room = roomRef.current;
    if (room) {
      await room.localParticipant.setName(clean).catch(() => {});
      syncRoom(room);
    } else if (connectionRef.current === "connected") {
      updatePreviewLocal({ name: clean });
    }
  }, [syncRoom, updatePreviewLocal]);

  const sendReaction = useCallback((emoji: string) => {
    if (!(REACTION_EMOJIS as readonly string[]).includes(emoji)) return;
    if (connectionRef.current !== "connected" && connectionRef.current !== "reconnecting") return;
    pushReaction(emoji, participantNameRef.current, true);
    const room = roomRef.current;
    if (room) publishSignal(room, { type: "reaction", emoji });
  }, [publishSignal, pushReaction]);

  const replacePreviewStream = useCallback(async (deviceId: string | undefined, noise: NoiseMode, generation: number, request: number) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(deviceId, noise) });
    if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return false; }
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    stream.getAudioTracks().forEach((track) => { track.enabled = microphoneRef.current; });
    micStreamRef.current = stream;
    startMeter(stream);
    return true;
  }, [startMeter]);

  const setInputDevice = useCallback(async (deviceId: string) => {
    settingsRef.current = { ...settingsRef.current, inputDeviceId: deviceId };
    setError(null);
    const generation = generationRef.current;
    const request = ++inputRequestRef.current;
    try {
      if (preview && connectionRef.current === "connected" && micStreamRef.current) {
        await replacePreviewStream(deviceId, settingsRef.current.noise, generation, request);
      } else if (roomRef.current) {
        const room = roomRef.current;
        const switched = await room.switchActiveDevice("audioinput", deviceId);
        if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current || roomRef.current !== room) return;
        if (!switched) throw new Error("The selected microphone could not be activated.");
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    }
  }, [preview, replacePreviewStream, syncRoom]);

  const setCameraDevice = useCallback(async (deviceId: string) => {
    settingsRef.current = { ...settingsRef.current, cameraDeviceId: deviceId };
    setError(null);
    const generation = generationRef.current;
    try {
      if (preview) {
        if (cameraStreamRef.current) await startPreviewCamera(generation);
      } else if (roomRef.current) {
        const room = roomRef.current;
        const switched = await room.switchActiveDevice("videoinput", deviceId);
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        if (!switched) throw new Error("The selected camera could not be activated.");
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Camera"); setError(message); throw new Error(message);
    }
  }, [preview, startPreviewCamera, syncRoom]);

  /** Applies a new video quality to a camera that is already on. */
  const setVideoQuality = useCallback(async (quality: VideoQuality) => {
    settingsRef.current = { ...settingsRef.current, videoQuality: quality };
    const generation = generationRef.current;
    try {
      if (preview) {
        if (cameraStreamRef.current) await startPreviewCamera(generation);
        return;
      }
      const room = roomRef.current;
      if (!room) return;
      room.options.videoCaptureDefaults = { ...room.options.videoCaptureDefaults, ...cameraCapture(settingsRef.current.cameraDeviceId, quality) };
      room.options.publishDefaults = { ...room.options.publishDefaults, videoEncoding: VIDEO_PRESETS[quality].encoding };
      const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
      if (track) await track.restartTrack(cameraCapture(settingsRef.current.cameraDeviceId, quality));
      if (generation === generationRef.current && mountedRef.current && roomRef.current === room) syncRoom(room);
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Camera"); setError(message); throw new Error(message);
    }
  }, [preview, startPreviewCamera, syncRoom]);

  const setNoiseMode = useCallback(async (noise: NoiseMode) => {
    settingsRef.current = { ...settingsRef.current, noise };
    if (connectionRef.current !== "connected") return;
    const generation = generationRef.current;
    const request = ++inputRequestRef.current;
    try {
      if (preview) {
        setNoiseStatus(noise === "off" ? "off" : "browser");
        if (micStreamRef.current) await replacePreviewStream(settingsRef.current.inputDeviceId, noise, generation, request);
        return;
      }
      const room = roomRef.current;
      if (!room) return;
      const capture = microphoneCapture(settingsRef.current.inputDeviceId, noise, krispAvailable());
      room.options.audioCaptureDefaults = { ...room.options.audioCaptureDefaults, ...capture };
      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      if (track) await track.restartTrack(capture);
      if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
      settingsRef.current = { ...settingsRef.current, noise };
      await applyNoiseFilter(room);
      syncRoom(room);
    } catch (cause) {
      if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    }
  }, [applyNoiseFilter, preview, replacePreviewStream, syncRoom]);

  const setOutputDevice = useCallback(async (deviceId: string) => {
    setError(null);
    const generation = generationRef.current;
    try {
      if (deviceId !== "default" && !HTMLMediaElement.prototype.hasOwnProperty("setSinkId") && !("setSinkId" in HTMLMediaElement.prototype)) {
        throw new Error("This browser does not support choosing an output device. Change your system audio output instead.");
      }
      if (roomRef.current) {
        const room = roomRef.current;
        const switched = await room.switchActiveDevice("audiooutput", deviceId);
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        if (!switched) throw new Error("The selected output device could not be activated.");
      }
      await Promise.all([...audioElementsRef.current.values()].map((element) => (element as SinkAudioElement).setSinkId?.(deviceId)));
      if (generation !== generationRef.current || !mountedRef.current) return;
      outputDeviceRef.current = deviceId;
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Audio output"); setError(message); throw new Error(message);
    }
  }, []);

  return {
    participants, connectionState, error, removedByHost, microphoneEnabled, cameraEnabled, deafened, audioBlocked, screenSharing, screenTracks, handRaised, reactions, levels, noiseStatus,
    connect, disconnect, setDisplayName, toggleMicrophone, toggleCamera, toggleDeafen, toggleScreenShare, toggleHand, sendReaction,
    setInputDevice, setOutputDevice, setCameraDevice, setVideoQuality, setNoiseMode,
  };
}
