"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ConnectionState,
  Participant,
  RemoteTrack,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";

export type VoiceConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

export interface VoiceParticipant {
  id: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  connectionQuality: string;
}

export interface VoiceScreenTrack {
  id: string;
  name: string;
  track: MediaStreamTrack;
  isLocal: boolean;
}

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
}

type SinkAudioElement = HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };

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
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenTracks, setScreenTracks] = useState<VoiceScreenTrack[]>([]);
  const [microphoneLevel, setMicrophoneLevel] = useState(0);
  const roomRef = useRef<Room | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterTrackIdRef = useRef<string | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const microphonePendingRef = useRef<number | null>(null);
  const screenPendingRef = useRef<number | null>(null);
  const inputRequestRef = useRef(0);
  const deafenedRef = useRef(false);
  const microphoneRef = useRef(false);
  const connectionRef = useRef<VoiceConnectionState>("disconnected");
  const generationRef = useRef(0);
  const inputDeviceRef = useRef<string | undefined>(undefined);
  const outputDeviceRef = useRef("default");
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
    if (mountedRef.current) setMicrophoneLevel(0);
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    stopMeter();
    if (typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    audioContextRef.current = context;
    meterTrackIdRef.current = stream.getAudioTracks()[0]?.id ?? null;
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    context.createMediaStreamSource(stream).connect(analyser);
    const values = new Uint8Array(analyser.fftSize);
    let lastUpdate = 0;
    const sample = (time: number) => {
      if (audioContextRef.current !== context || !mountedRef.current) return;
      if (time - lastUpdate > 80) {
        analyser.getByteTimeDomainData(values);
        const rms = Math.sqrt(values.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / values.length);
        const level = microphoneRef.current ? Math.min(1, rms * 5) : 0;
        setMicrophoneLevel(level);
        if (preview) {
          setParticipants((current) => current.map((participant) => participant.isLocal
            ? { ...participant, isSpeaking: level > 0.05, isMuted: !microphoneRef.current }
            : participant));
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
    updateMicrophone(false);
    deafenedRef.current = false;
    updateConnection("disconnected");
    if (mountedRef.current) {
      setParticipants([]);
      setScreenTracks([]);
      setScreenSharing(false);
      setDeafened(false);
      setError(null);
    }
    if (room) await room.disconnect(true);
  }, [clearAudioElements, stopMeter, updateConnection, updateMicrophone]);

  useEffect(() => {
    mountedRef.current = true;
    // The previous room's cleanup runs while mountedRef is false. Reset visible
    // state here as well so callers can switch roomId without an explicit leave.
    setParticipants([]);
    setScreenTracks([]);
    setScreenSharing(false);
    setDeafened(false);
    setMicrophoneLevel(0);
    setError(null);
    updateMicrophone(false);
    updateConnection("disconnected");
    return () => { mountedRef.current = false; void disconnect(); };
  }, [roomId, preview, disconnect, updateConnection, updateMicrophone]);

  const syncRoom = useCallback((room: Room) => {
    if (!mountedRef.current || roomRef.current !== room) return;
    const allParticipants: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
    setParticipants(allParticipants.map((participant) => ({
      id: participant.identity,
      name: participant === room.localParticipant ? participantNameRef.current : participant.name || "Guest",
      isLocal: participant === room.localParticipant,
      isSpeaking: participant.isSpeaking,
      isMuted: !participant.isMicrophoneEnabled,
      connectionQuality: participant.connectionQuality,
    })));
    updateMicrophone(room.localParticipant.isMicrophoneEnabled);
    setScreenSharing(room.localParticipant.isScreenShareEnabled);
    const screens: VoiceScreenTrack[] = [];
    allParticipants.forEach((participant) => {
      participant.videoTrackPublications.forEach((publication) => {
        if (publication.source === Track.Source.ScreenShare && publication.track && !publication.isMuted) {
          screens.push({
            id: publication.trackSid,
            name: participant === room.localParticipant ? participantNameRef.current : participant.name || "Guest",
            track: publication.track.mediaStreamTrack,
            isLocal: participant === room.localParticipant,
          });
        }
      });
    });
    setScreenTracks(screens);
    const micTrack = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (micTrack?.mediaStreamTrack && meterTrackIdRef.current !== micTrack.mediaStreamTrack.id) {
      startMeter(new MediaStream([micTrack.mediaStreamTrack]));
    } else if (!micTrack) {
      stopMeter();
    }
  }, [startMeter, stopMeter, updateMicrophone]);

  const connect = useCallback(async (connectOptions: ConnectOptions = {}) => {
    if (connectionRef.current !== "disconnected") return;
    setError(null);
    const generation = ++generationRef.current;
    const micEnabled = connectOptions.microphoneEnabled !== false;
    participantNameRef.current = connectOptions.displayName?.trim() || optionsRef.current.displayName;
    inputDeviceRef.current = connectOptions.deviceId;
    updateConnection("connecting");
    try {
      if (preview) {
        let stream: MediaStream | null = null;
        if (micEnabled) {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires HTTPS or localhost and a supported browser.");
          stream = await navigator.mediaDevices.getUserMedia({ audio: {
            deviceId: connectOptions.deviceId ? { exact: connectOptions.deviceId } : undefined,
            echoCancellation: true, noiseSuppression: true, autoGainControl: true,
          } });
        }
        if (generation !== generationRef.current || !mountedRef.current) {
          stream?.getTracks().forEach((track) => track.stop());
          return;
        }
        micStreamRef.current = stream;
        updateMicrophone(micEnabled);
        setParticipants([{ id: "preview-local", name: participantNameRef.current, isLocal: true, isSpeaking: false, isMuted: !micEnabled, connectionQuality: "unknown" }]);
        updateConnection("connected");
        if (stream) startMeter(stream);
        return;
      }

      const credentials = await optionsRef.current.getToken();
      if (generation !== generationRef.current || !mountedRef.current) return;
      const room = new Room({ adaptiveStream: true, dynacast: true, audioCaptureDefaults: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true,
        deviceId: connectOptions.deviceId,
      } });
      roomRef.current = room;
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
          if (mountedRef.current) setError("Audio playback was blocked. Click the headphones control to enable audio.");
        });
      };
      room.on(RoomEvent.TrackSubscribed, (track) => { attachAudio(track); sync(); });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => element.remove());
        audioElementsRef.current.delete(track.sid || track.mediaStreamTrack.id);
        sync();
      });
      room.on(RoomEvent.ParticipantConnected, sync);
      room.on(RoomEvent.ParticipantDisconnected, sync);
      room.on(RoomEvent.ParticipantNameChanged, sync);
      room.on(RoomEvent.ActiveSpeakersChanged, sync);
      room.on(RoomEvent.TrackMuted, sync);
      room.on(RoomEvent.TrackUnmuted, sync);
      room.on(RoomEvent.LocalTrackPublished, sync);
      room.on(RoomEvent.LocalTrackUnpublished, sync);
      room.on(RoomEvent.ConnectionQualityChanged, sync);
      room.on(RoomEvent.MediaDevicesError, (mediaError) => {
        if (mountedRef.current) setError(mediaMessage(mediaError, "Microphone"));
      });
      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (roomRef.current !== room || !mountedRef.current) return;
        updateConnection(state === ConnectionState.SignalReconnecting ? "reconnecting" : state as VoiceConnectionState);
      });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== room) return;
        generationRef.current += 1;
        roomRef.current = null;
        room.removeAllListeners();
        stopMeter();
        clearAudioElements();
        updateMicrophone(false);
        updateConnection("disconnected");
        deafenedRef.current = false;
        if (mountedRef.current) { setParticipants([]); setScreenTracks([]); setScreenSharing(false); setDeafened(false); }
      });
      await room.connect(credentials.serverUrl, credentials.token);
      if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) { await room.disconnect(true); return; }
      await room.startAudio();
      if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) { await room.disconnect(true); return; }
      await room.localParticipant.setMicrophoneEnabled(micEnabled);
      if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) { await room.disconnect(true); return; }
      room.remoteParticipants.forEach((participant) => participant.audioTrackPublications.forEach((publication) => {
        if (publication.track) attachAudio(publication.track);
      }));
      syncRoom(room);
      updateConnection("connected");
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      await disconnect();
      const message = mediaMessage(cause, "Microphone");
      if (mountedRef.current) setError(message);
      throw new Error(message);
    }
  }, [clearAudioElements, disconnect, preview, startMeter, stopMeter, syncRoom, updateConnection, updateMicrophone]);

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
          const stream = await navigator.mediaDevices.getUserMedia({ audio: {
            deviceId: inputDeviceRef.current ? { exact: inputDeviceRef.current } : undefined,
            echoCancellation: true, noiseSuppression: true,
          } });
          if (generation !== generationRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
          micStreamRef.current = stream;
          startMeter(stream);
        }
        micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = enable; });
        updateMicrophone(enable);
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
    const value = !deafenedRef.current;
    deafenedRef.current = value;
    setDeafened(value);
    audioElementsRef.current.forEach((element) => {
      element.muted = value;
      if (!value) void element.play().catch(() => {});
    });
    if (!value) void roomRef.current?.startAudio().catch(() => {});
  }, []);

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
        await room.localParticipant.setScreenShareEnabled(!room.localParticipant.isScreenShareEnabled, { audio: true });
        if (generation !== generationRef.current || !mountedRef.current || roomRef.current !== room) return;
        syncRoom(room);
      }
    } catch (cause) {
      if (generation !== generationRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Screen sharing"); setError(message); throw new Error(message);
    } finally {
      if (screenPendingRef.current === generation) screenPendingRef.current = null;
    }
  }, [preview, syncRoom]);

  const setInputDevice = useCallback(async (deviceId: string) => {
    setError(null);
    const generation = generationRef.current;
    const request = ++inputRequestRef.current;
    try {
      if (preview && connectionRef.current === "connected" && microphoneRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true } });
        if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
        micStreamRef.current?.getTracks().forEach((track) => track.stop());
        stream.getAudioTracks().forEach((track) => { track.enabled = microphoneRef.current; });
        micStreamRef.current = stream;
        startMeter(stream);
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
      inputDeviceRef.current = deviceId;
    } catch (cause) {
      if (generation !== generationRef.current || request !== inputRequestRef.current || !mountedRef.current) return;
      const message = mediaMessage(cause, "Microphone"); setError(message); throw new Error(message);
    }
  }, [preview, startMeter, stopMeter, syncRoom]);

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
    participants, connectionState, error, microphoneEnabled, deafened, screenSharing, screenTracks, microphoneLevel,
    connect, disconnect, toggleMicrophone, toggleDeafen, toggleScreenShare, setInputDevice, setOutputDevice,
  };
}
