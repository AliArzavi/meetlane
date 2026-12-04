"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AudioPresets,
  ConnectionState,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  type AudioCaptureOptions,
  type LocalAudioTrack,
} from "livekit-client";

export type VoiceConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

export interface VoiceParticipant {
  id: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  handRaised: boolean;
  connectionQuality: string;
}

export interface VoiceScreenTrack {
  id: string;
  name: string;
  track: MediaStreamTrack;
  /** The LiveKit track, when there is one. Remote tracks must be attached through it so adaptive stream keeps them playing. */
  source?: Track;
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
  getToken: () => Promise<{ token: string; serverUrl: string }>;
}

interface ConnectOptions {
  deviceId?: string;
  microphoneEnabled?: boolean;
  displayName?: string;
  noiseCancellation?: boolean;
}

type SinkAudioElement = HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };
type Signal = { type: "reaction"; emoji: string } | { type: "hand"; raised: boolean };

const SIGNAL_TOPIC = "orbit";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

/** Wideband voice capture: echo cancellation always on, the rest follows the noise cancellation setting. */
function microphoneCapture(deviceId: string | undefined, noiseCancellation: boolean): AudioCaptureOptions {
  return {
    deviceId: deviceId && deviceId !== "default" ? deviceId : undefined,
    echoCancellation: true,
    noiseSuppression: noiseCancellation,
    autoGainControl: true,
    voiceIsolation: noiseCancellation,
    channelCount: 1,
    sampleRate: 48000,
  };
}

function previewConstraints(deviceId: string | undefined, noiseCancellation: boolean): MediaTrackConstraints {
  return {
    deviceId: deviceId && deviceId !== "default" ? { exact: deviceId } : undefined,
    echoCancellation: true,
    noiseSuppression: noiseCancellation,
    autoGainControl: true,
    channelCount: 1,
    sampleRate: 48000,
  };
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
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return `${action} permission was not granted. Check your browser permissions and try again.`;
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "No microphone was found. Connect a microphone or join with your mic off.";
    }
    if (error.name === "NotReadableError") {
      return "Your microphone is unavailable. Check whether another app is using it.";
    }
  }
  return error instanceof Error ? error.message : `${action} could not be started. Please try again.`;
}

/** Browser media is requested only in explicit connect/toggle actions. */
export function useVoiceRoom({ preview, roomId, displayName, getToken }: VoiceRoomOptions) {
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [connectionState, setConnectionState] = useState<VoiceConnectionState>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenTracks, setScreenTracks] = useState<VoiceScreenTrack[]>([]);
  const [handRaised, setHandRaised] = useState(false);
  const [reactions, setReactions] = useState<VoiceReaction[]>([]);
  const [levels] = useState(createLevelStore);
  const roomRef = useRef<Room | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterTrackIdRef = useRef<string | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const localLevelRef = useRef(0);
  const previewSpeakingRef = useRef(false);
  const microphonePendingRef = useRef<number | null>(null);
  const screenPendingRef = useRef<number | null>(null);
  const inputRequestRef = useRef(0);
  const deafenedRef = useRef(false);
  const microphoneRef = useRef(false);
  const handRaisedRef = useRef(false);
  const handsRef = useRef(new Map<string, boolean>());
  const reactionTimersRef = useRef(new Set<number>());
  const connectionRef = useRef<VoiceConnectionState>("disconnected");
  const generationRef = useRef(0);
  const inputDeviceRef = useRef<string | undefined>(undefined);
  const outputDeviceRef = useRef("default");
  const noiseCancellationRef = useRef(true);
  const participantNameRef = useRef(displayName);
  const mountedRef = useRef(true);
  const optionsRef = useRef({ displayName, getToken });
  optionsRef.current = { displayName, getToken };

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

  const disconnect = useCallback(async () => {
    generationRef.current += 1;
    const room = roomRef.current;
    roomRef.current = null;
    room?.removeAllListeners();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    displayStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    displayStreamRef.current = null;
    stopMeter();
    clearAudioElements();
    resetSignals();
    updateMicrophone(false);
    deafenedRef.current = false;
    previewSpeakingRef.current = false;
    updateConnection("disconnected");
    if (mountedRef.current) {
      setParticipants([]);
      setScreenTracks([]);
      setScreenSharing(false);
      setDeafened(false);
      setAudioBlocked(false);
      setError(null);
    }
    if (room) await room.disconnect(true);
  }, [clearAudioElements, resetSignals, stopMeter, updateConnection, updateMicrophone]);

  useEffect(() => {
    mountedRef.current = true;
    // The previous room's cleanup runs while mountedRef is false. Reset visible
    // state here as well so callers can switch roomId without an explicit leave.
    setParticipants([]);
    setScreenTracks([]);
    setScreenSharing(false);
    setDeafened(false);
    setAudioBlocked(false);
    setHandRaised(false);
    setReactions([]);
    setError(null);
    updateMicrophone(false);
    updateConnection("disconnected");
    return () => { mountedRef.current = false; void disconnect(); };
  }, [roomId, preview, disconnect, updateConnection, updateMicrophone]);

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
      return {
        id: participant.identity,
        name: isLocal ? participantNameRef.current : participant.name || "Guest",
        isLocal,
        isSpeaking: participant.isSpeaking,
        isMuted: !participant.isMicrophoneEnabled,
        handRaised: isLocal ? handRaisedRef.current : handsRef.current.get(participant.identity) === true,
        connectionQuality: participant.connectionQuality,
      };
    }));
    updateMicrophone(room.localParticipant.isMicrophoneEnabled);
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

  const publishSignal = useCallback((room: Room, signal: Signal, destinationIdentities?: string[]) => {
    void room.localParticipant.publishData(encoder.encode(JSON.stringify(signal)), { reliable: true, topic: SIGNAL_TOPIC, destinationIdentities }).catch(() => {});
  }, []);

  const connect = useCallback(async (connectOptions: ConnectOptions = {}) => {
    if (connectionRef.current !== "disconnected") return;
    setError(null);
    const generation = ++generationRef.current;
    const wantsMicrophone = connectOptions.microphoneEnabled === true;
    const deviceId = connectOptions.deviceId === "default" ? undefined : connectOptions.deviceId;
    if (typeof connectOptions.noiseCancellation === "boolean") noiseCancellationRef.current = connectOptions.noiseCancellation;
    participantNameRef.current = connectOptions.displayName?.trim() || optionsRef.current.displayName;
    inputDeviceRef.current = deviceId;
    const current = () => generation === generationRef.current && mountedRef.current;
    const micUnavailable = () => { if (current()) setError("You joined muted because the microphone could not start. Check your browser permissions and audio settings."); };
    updateConnection("connecting");
    try {
      if (preview) {
        let stream: MediaStream | null = null;
        if (wantsMicrophone) {
          try {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone is unavailable.");
            stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(deviceId, noiseCancellationRef.current) });
          } catch { micUnavailable(); }
        }
        if (!current()) {
          stream?.getTracks().forEach((track) => track.stop());
          return;
        }
        micStreamRef.current = stream;
        updateMicrophone(Boolean(stream));
        setParticipants([{ id: "preview-local", name: participantNameRef.current, isLocal: true, isSpeaking: false, isMuted: !stream, handRaised: false, connectionQuality: "excellent" }]);
        updateConnection("connected");
        if (stream) startMeter(stream);
        return;
      }

      const credentials = await optionsRef.current.getToken();
      if (!current()) return;
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: microphoneCapture(deviceId, noiseCancellationRef.current),
        audioOutput: outputDeviceRef.current !== "default" ? { deviceId: outputDeviceRef.current } : undefined,
        publishDefaults: {
          // 48 kbps Opus with redundancy: clear, full-band voice that survives packet loss.
          audioPreset: AudioPresets.music,
          dtx: true,
          red: true,
          screenShareEncoding: ScreenSharePresets.h1080fps30.encoding,
          screenShareSimulcastLayers: [ScreenSharePresets.h720fps15],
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
      room.on(RoomEvent.ParticipantNameChanged, sync);
      room.on(RoomEvent.ActiveSpeakersChanged, sync);
      room.on(RoomEvent.TrackMuted, sync);
      room.on(RoomEvent.TrackUnmuted, sync);
      room.on(RoomEvent.TrackPublished, sync);
      room.on(RoomEvent.TrackUnpublished, sync);
      room.on(RoomEvent.LocalTrackPublished, sync);
      room.on(RoomEvent.LocalTrackUnpublished, sync);
      room.on(RoomEvent.ConnectionQualityChanged, sync);
      room.on(RoomEvent.MediaDevicesError, (mediaError) => {
        if (joined && current()) setError(mediaMessage(mediaError, "Microphone"));
      });
      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (!joined || roomRef.current !== room || !current() || state === ConnectionState.Disconnected) return;
        updateConnection(state === ConnectionState.SignalReconnecting ? "reconnecting" : state as VoiceConnectionState);
      });
      room.on(RoomEvent.Disconnected, () => {
        if (!joined || roomRef.current !== room) return;
        generationRef.current += 1;
        roomRef.current = null;
        room.removeAllListeners();
        stopMeter();
        clearAudioElements();
        resetSignals();
        updateMicrophone(false);
        updateConnection("disconnected");
        deafenedRef.current = false;
        if (mountedRef.current) { setParticipants([]); setScreenTracks([]); setScreenSharing(false); setDeafened(false); setAudioBlocked(false); }
      });
      await room.connect(credentials.serverUrl, credentials.token);
      if (!current()) return;
      void room.startAudio().catch(() => { if (current() && !deafenedRef.current) setAudioBlocked(true); });
      if (wantsMicrophone) {
        try { await room.localParticipant.setMicrophoneEnabled(true); }
        catch { micUnavailable(); }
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
  }, [clearAudioElements, disconnect, preview, publishSignal, pushReaction, resetSignals, startMeter, stopMeter, syncRoom, updateConnection, updateMicrophone]);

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
          const stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(inputDeviceRef.current, noiseCancellationRef.current) });
          if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
          micStreamRef.current = stream;
          startMeter(stream);
        }
        micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = enable; });
        updateMicrophone(enable);
        previewSpeakingRef.current = false;
        setParticipants((current) => current.map((participant) => participant.isLocal ? { ...participant, isMuted: !enable, isSpeaking: false } : participant));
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
  }, [preview, startMeter, syncRoom, updateMicrophone]);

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

  const toggleScreenShare = useCallback(async () => {
    if (connectionRef.current !== "connected") throw new Error("Join the room before sharing your screen.");
    const generation = generationRef.current;
    if (screenPendingRef.current === generation) return;
    screenPendingRef.current = generation;
    setError(null);
    try {
      if (preview) {
        if (displayStreamRef.current) {
          displayStreamRef.current.getTracks().forEach((track) => track.stop());
          displayStreamRef.current = null;
          setScreenSharing(false); setScreenTracks([]);
          return;
        }
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Screen sharing is not supported by this browser. Try a desktop browser over HTTPS or localhost.");
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
        const track = stream.getVideoTracks()[0];
        if (!track) { stream.getTracks().forEach((item) => item.stop()); return; }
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
        await room.localParticipant.setScreenShareEnabled(enable, enable ? {
          // Shared tab/system audio is music or video, not a voice: send it untouched.
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          contentHint: "detail",
          selfBrowserSurface: "exclude",
          surfaceSwitching: "include",
          systemAudio: "include",
        } : undefined, enable ? { audioPreset: AudioPresets.musicHighQualityStereo, dtx: false } : undefined);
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
    else setParticipants((current) => current.map((participant) => participant.isLocal ? { ...participant, handRaised: raised } : participant));
  }, [publishSignal, syncRoom]);

  const sendReaction = useCallback((emoji: string) => {
    if (!(REACTION_EMOJIS as readonly string[]).includes(emoji)) return;
    if (connectionRef.current !== "connected" && connectionRef.current !== "reconnecting") return;
    pushReaction(emoji, participantNameRef.current, true);
    const room = roomRef.current;
    if (room) publishSignal(room, { type: "reaction", emoji });
  }, [publishSignal, pushReaction]);

  const replacePreviewStream = useCallback(async (deviceId: string | undefined, generation: number, request: number) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: previewConstraints(deviceId, noiseCancellationRef.current) });
    if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return false; }
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    stream.getAudioTracks().forEach((track) => { track.enabled = microphoneRef.current; });
    micStreamRef.current = stream;
    startMeter(stream);
    return true;
  }, [startMeter]);

  const setInputDevice = useCallback(async (deviceId: string) => {
    setError(null);
    const generation = generationRef.current;
    const request = ++inputRequestRef.current;
    try {
      if (preview && connectionRef.current === "connected" && microphoneRef.current) {
        if (!await replacePreviewStream(deviceId, generation, request)) return;
      } else if (preview && micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((track) => track.stop());
        micStreamRef.current = null;
        stopMeter();
      } else if (roomRef.current) {
        const room = roomRef.current;
        const switched = await room.switchActiveDevice("audioinput", deviceId);
        if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current || roomRef.current !== room) return;
        if (!switched) throw new Error("The selected microphone could not be activated.");
        syncRoom(room);
      }
      inputDeviceRef.current = deviceId === "default" ? undefined : deviceId;
    } catch (cause) {
      if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    }
  }, [preview, replacePreviewStream, stopMeter, syncRoom]);

  const setNoiseCancellation = useCallback(async (enabled: boolean) => {
    noiseCancellationRef.current = enabled;
    if (connectionRef.current !== "connected") return;
    const generation = generationRef.current;
    const request = ++inputRequestRef.current;
    try {
      if (preview) {
        if (micStreamRef.current) await replacePreviewStream(inputDeviceRef.current, generation, request);
        return;
      }
      const room = roomRef.current;
      if (!room) return;
      const capture = microphoneCapture(inputDeviceRef.current, enabled);
      room.options.audioCaptureDefaults = { ...room.options.audioCaptureDefaults, ...capture };
      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      if (track) await track.restartTrack(capture);
      if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
      syncRoom(room);
    } catch (cause) {
      if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    }
  }, [preview, replacePreviewStream, syncRoom]);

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
    participants, connectionState, error, microphoneEnabled, deafened, audioBlocked, screenSharing, screenTracks, handRaised, reactions, levels,
    connect, disconnect, toggleMicrophone, toggleDeafen, toggleScreenShare, toggleHand, sendReaction, setInputDevice, setOutputDevice, setNoiseCancellation,
  };
}
