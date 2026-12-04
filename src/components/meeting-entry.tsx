"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  ArrowRight, AudioLines, CalendarPlus, ChevronDown, Keyboard, Link2, LoaderCircle, LockKeyhole, Mic, MicOff,
  MonitorUp, MoreVertical, Plus, Radio, ShieldCheck, Sparkles, Video, VideoOff, Volume2, Zap,
} from "lucide-react";
import type { MeetingSettings } from "@/lib/settings";
import type { OrbitRoom } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Avatar } from "./meeting-ui";

/* ───────────────────────── Home ───────────────────────── */

const SLIDES = [
  { title: "Get a link you can share", text: "Click New meeting to get a link you can send to people you want to meet with.", icon: Link2 },
  { title: "Crystal-clear voice", text: "Wideband audio with noise cancellation, tuned for talking — not for typing.", icon: AudioLines },
  { title: "Present in one click", text: "Share a tab, a window or your whole screen, with sound, in sharp 1080p.", icon: MonitorUp },
];

const ORBITERS = [
  { name: "Sara Kim", angle: 0 },
  { name: "Leo Grant", angle: 90 },
  { name: "Mina Rahimi", angle: 180 },
  { name: "Tom Ade", angle: 270 },
];

function HeroArt({ slide }: { slide: number }) {
  return <div className="hero-art" aria-hidden="true">
    <div className="hero-glow" />
    <div className="hero-ring hero-ring-1" />
    <div className="hero-ring hero-ring-2" />
    <div className="hero-orbit">{ORBITERS.map((person, index) => <span key={person.name} className="hero-orbiter" style={{ "--angle": `${person.angle}deg`, "--delay": `${index * -0.6}s` } as CSSProperties}>
      <span className={cn("hero-person", index === slide % ORBITERS.length && "is-talking")}><Avatar name={person.name} size={54} /></span>
    </span>)}</div>
    <div className="hero-core">
      <span className="hero-pulse" /><span className="hero-pulse hero-pulse-2" />
      <span className="hero-core-button">{(() => { const Icon = SLIDES[slide].icon; return <Icon size={34} />; })()}</span>
    </div>
  </div>;
}

interface MeetingLobbyProps {
  rooms: OrbitRoom[];
  preview: boolean;
  ready: boolean;
  startupError: string;
  incomingLinkError: string;
  onCreate: () => void;
  onInstant: () => Promise<void>;
  onRetry: () => void;
  onSelect: (room: OrbitRoom) => void;
  onOpenLink: (value: string) => Promise<void>;
}

export function MeetingLobby({ rooms, preview, ready, startupError, incomingLinkError, onCreate, onInstant, onRetry, onSelect, onOpenLink }: MeetingLobbyProps) {
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [slide, setSlide] = useState(0);
  const linkError = error ?? incomingLinkError;

  useEffect(() => { const timer = setInterval(() => setSlide((value) => (value + 1) % SLIDES.length), 5200); return () => clearInterval(timer); }, [slide]);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest(".new-meeting-wrap")) setMenuOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [menuOpen]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || opening || !link.trim()) return;
    setOpening(true);
    setError("");
    try { await onOpenLink(link); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open this meeting. Try again."); }
    finally { setOpening(false); }
  }

  async function instant() {
    setMenuOpen(false);
    setOpening(true);
    setError("");
    try { await onInstant(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start a meeting. Try again."); }
    finally { setOpening(false); }
  }

  const Slide = SLIDES[slide];
  return <div className="home-page">
    <section className="home-hero" aria-labelledby="lobby-title">
      <div className="home-copy">
        <span className="home-eyebrow"><Sparkles size={15} />HD voice · Screen sharing · Chat</span>
        <h1 id="lobby-title">Voice meetings that sound <span className="gradient-text">crystal clear</span>.</h1>
        <p className="home-lead">Talk, present your screen and chat with anyone — right in your browser, no installs.</p>
        <div className="home-actions">
          <div className="new-meeting-wrap">
            <button className="pill-button primary large" disabled={!ready || opening} aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen((open) => !open)}>{opening ? <LoaderCircle className="spin" size={20} /> : <Plus size={20} />}New meeting</button>
            {menuOpen && <div className="pop-menu" role="menu">
              <button role="menuitem" onClick={() => void instant()}><Zap size={19} />Start an instant meeting</button>
              <button role="menuitem" onClick={() => { setMenuOpen(false); onCreate(); }}><CalendarPlus size={19} />Create a meeting for later</button>
            </div>}
          </div>
          <form className="code-form" onSubmit={submit}>
            <label className={cn("code-field", linkError && "is-invalid")}>
              <Keyboard size={21} aria-hidden="true" />
              <input value={link} onChange={(event) => { setLink(event.target.value); setError(""); }} placeholder="Enter a code or link" aria-label="Meeting link or code" aria-describedby={linkError ? "meeting-link-error" : undefined} aria-invalid={Boolean(linkError)} maxLength={2048} autoComplete="off" spellCheck={false} disabled={!ready || opening} />
            </label>
            <button className={cn("pill-button text join-text", link.trim() && "is-ready")} type="submit" disabled={!ready || opening || !link.trim()}>{opening ? "Opening…" : "Join"}</button>
          </form>
        </div>
        {linkError && <p className="entry-error" id="meeting-link-error" role="alert">{linkError}</p>}
        {startupError && <div className="entry-error" role="alert">{startupError} <button className="pill-button text" onClick={onRetry}>Retry</button></div>}
        <div className="home-divider" />
        <p className="home-foot">{ready && preview ? <><ShieldCheck size={16} />Local preview — meetings stay in this browser.</> : <><ShieldCheck size={16} />Your audio is encrypted in transit and never recorded.</>}</p>
      </div>
      <div className="home-visual">
        <HeroArt slide={slide} />
        <div className="hero-wave" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ "--i": index } as CSSProperties} />)}</div>
        <div className="home-slide" key={slide}><h2>{Slide.title}</h2><p>{Slide.text}</p></div>
        <div className="home-dots" role="tablist" aria-label="Features">{SLIDES.map((item, index) => <button key={item.title} role="tab" aria-selected={slide === index} aria-label={item.title} className={cn(slide === index && "is-active")} onClick={() => setSlide(index)} />)}</div>
      </div>
    </section>
    <section className="home-meetings" aria-labelledby="meetings-title">
      <div className="home-meetings-head"><h2 id="meetings-title">Your meetings</h2>{rooms.length > 0 && <span>{rooms.length}</span>}</div>
      {rooms.length > 0 ? <ul className="meeting-cards">{rooms.map((room, index) => <li key={room.id} style={{ "--i": index } as CSSProperties}>
        <button className="meeting-card" disabled={opening} onClick={() => onSelect(room)}>
          <span className="meeting-card-icon">{room.isPrivate ? <LockKeyhole size={20} /> : <Radio size={20} />}</span>
          <span className="meeting-card-copy"><strong>{room.name}</strong><small>{room.description || (room.isPrivate ? "Invite only" : "Open meeting")}</small></span>
          <ArrowRight className="meeting-card-arrow" size={18} />
        </button>
      </li>)}</ul> : <div className="meetings-empty">
        <span className="meetings-empty-icon"><Radio size={24} /></span>
        <p role="status">{ready ? "No meetings yet — start one and it will show up here." : startupError ? "Meetings couldn’t load" : "Loading meetings…"}</p>
      </div>}
    </section>
  </div>;
}

/* ───────────────────────── Green room ───────────────────────── */

interface MeetingPrejoinProps {
  room: OrbitRoom;
  displayName: string;
  preview: boolean;
  voiceAvailable: boolean;
  settings: MeetingSettings;
  onSettingsChange: (patch: Partial<MeetingSettings>) => void;
  /** The host must admit this person before they enter. */
  askToJoin: boolean;
  onJoin: (options: { microphoneEnabled: boolean; cameraEnabled: boolean; displayName: string; signal: AbortSignal; onWaiting: () => void }) => Promise<void>;
  onInvite: () => void;
  onOpenSettings: () => void;
}

const PREVIEW_RESOLUTION = { "360": [640, 360], "720": [1280, 720], "1080": [1920, 1080] } as const;

export function MeetingPrejoin({ room, displayName, preview, voiceAvailable, settings, askToJoin, onSettingsChange, onJoin, onInvite, onOpenSettings }: MeetingPrejoinProps) {
  const [waiting, setWaiting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [name, setName] = useState(displayName);
  const [microphone, setMicrophone] = useState(false);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [micBusy, setMicBusy] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef(0);
  const operationRef = useRef(0);
  const cameraOperationRef = useRef(0);

  const stopPreview = useCallback(() => {
    operationRef.current += 1;
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    setLevel(0);
  }, []);

  const stopCamera = useCallback(() => {
    cameraOperationRef.current += 1;
    cameraRef.current?.getTracks().forEach((track) => track.stop());
    cameraRef.current = null;
    setCamera(null);
  }, []);

  const refreshDevices = useCallback(async () => {
    try { setDevices(await navigator.mediaDevices.enumerateDevices()); } catch { /* devices stay hidden */ }
  }, []);

  /** Mic preview: shows a live level ring so people can check their mic before joining. */
  const startPreview = useCallback(async (deviceId: string) => {
    stopPreview();
    const operation = operationRef.current;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access needs HTTPS or localhost and a supported browser.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: {
      deviceId: deviceId !== "default" ? { exact: deviceId } : undefined,
      echoCancellation: true, noiseSuppression: settings.noise !== "off", autoGainControl: true, channelCount: 1,
    } });
    if (operation !== operationRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
    streamRef.current = stream;
    void refreshDevices();
    if (typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    contextRef.current = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const values = new Uint8Array(analyser.fftSize);
    let smooth = 0;
    let last = 0;
    const measure = (time: number) => {
      if (operation !== operationRef.current) return;
      if (time - last > 60) {
        analyser.getByteTimeDomainData(values);
        let sum = 0;
        for (const value of values) sum += ((value - 128) / 128) ** 2;
        const raw = Math.min(1, Math.sqrt(sum / values.length) * 5);
        smooth = raw > smooth ? raw : smooth * 0.8 + raw * 0.2;
        setLevel(Math.round(smooth * 20) / 20);
        last = time;
      }
      frameRef.current = requestAnimationFrame(measure);
    };
    void context.resume().catch(() => {});
    frameRef.current = requestAnimationFrame(measure);
  }, [settings.noise, refreshDevices, stopPreview]);

  const startCamera = useCallback(async (deviceId: string) => {
    const operation = ++cameraOperationRef.current;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access needs HTTPS or localhost and a supported browser.");
    const [width, height] = PREVIEW_RESOLUTION[settings.videoQuality];
    const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId !== "default" ? { exact: deviceId } : undefined, width: { ideal: width }, height: { ideal: height } } });
    if (operation !== cameraOperationRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
    cameraRef.current?.getTracks().forEach((track) => track.stop());
    cameraRef.current = stream;
    setCamera(stream);
    void refreshDevices();
  }, [refreshDevices, settings.videoQuality]);

  useEffect(() => () => { stopPreview(); stopCamera(); abortRef.current?.abort(); }, [stopPreview, stopCamera]);
  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = camera; }, [camera]);
  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;
    void refreshDevices();
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
  }, [refreshDevices]);

  async function toggleMicrophone() {
    if (microphone) { stopPreview(); setMicrophone(false); return; }
    setMicBusy(true); setError("");
    try { await startPreview(settings.inputDeviceId); setMicrophone(true); }
    catch { setError("Microphone permission was not granted. Check your browser’s site settings, or join with your mic off."); }
    finally { setMicBusy(false); }
  }

  async function toggleCamera() {
    if (camera) { stopCamera(); return; }
    setCameraBusy(true); setError("");
    try { await startCamera(settings.cameraDeviceId); }
    catch { setError("Camera permission was not granted, or another app is using it. You can still join without video."); }
    finally { setCameraBusy(false); }
  }

  async function changeInput(id: string) {
    onSettingsChange({ inputDeviceId: id });
    if (!microphone) return;
    try { await startPreview(id); } catch { setError("That microphone could not start. Choose another one."); }
  }

  async function changeCamera(id: string) {
    onSettingsChange({ cameraDeviceId: id });
    if (!camera) return;
    try { await startCamera(id); } catch { setError("That camera could not start. Choose another one."); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (joining || !name.trim()) return;
    setJoining(true);
    setError("");
    const cameraOn = Boolean(camera);
    // Release the preview devices so the call can open them with call settings.
    stopPreview();
    stopCamera();
    const controller = new AbortController();
    abortRef.current = controller;
    try { await onJoin({ microphoneEnabled: microphone, cameraEnabled: cameraOn, displayName: name.trim(), signal: controller.signal, onWaiting: () => setWaiting(true) }); }
    catch (cause) {
      const cancelled = cause instanceof DOMException && cause.name === "AbortError";
      if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not join this meeting. Try again.");
      if (microphone) void startPreview(settings.inputDeviceId).catch(() => setMicrophone(false));
      if (cameraOn) void startCamera(settings.cameraDeviceId).catch(() => {});
    }
    finally { setJoining(false); setWaiting(false); if (abortRef.current === controller) abortRef.current = null; }
  }

  const microphones = devices.filter((device) => device.kind === "audioinput" && device.deviceId && device.deviceId !== "default");
  const speakers = devices.filter((device) => device.kind === "audiooutput" && device.deviceId && device.deviceId !== "default");
  const cameras = devices.filter((device) => device.kind === "videoinput" && device.deviceId && device.deviceId !== "default");
  const micLabelled = microphones.some((device) => device.label);
  const cameraLabelled = cameras.some((device) => device.label);
  const outputSupported = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  const status = micBusy ? "Starting your microphone…" : microphone ? level > 0.06 ? "Sounds good — we can hear you" : "Microphone is on. Say something to test it" : "Microphone is off";

  return <section className="prejoin" aria-labelledby="prejoin-title">
    <div className="prejoin-stage">
      <div className={cn("prejoin-preview", camera && "has-video", microphone && level > 0.06 && "is-speaking")} style={{ "--level": microphone ? level : 0 } as CSSProperties}>
        {camera ? <video ref={videoRef} className={cn("prejoin-video", settings.mirrorVideo && "is-mirrored")} autoPlay muted playsInline aria-label="Your camera preview" /> : <div className="prejoin-avatar-wrap tile-avatar-wrap">
          <span className="tile-ring" aria-hidden="true" /><span className="tile-ring tile-ring-outer" aria-hidden="true" />
          <Avatar name={name.trim() || displayName} className="prejoin-avatar" />
        </div>}
        <span className="prejoin-name">{name.trim() || "You"}</span>
        <button type="button" className="prejoin-settings" aria-label="Settings" onClick={onOpenSettings}><MoreVertical size={20} /></button>
        {!camera && <p className="prejoin-status" aria-live="polite">{status}</p>}
        <div className="prejoin-controls">
          <button type="button" className={cn("round-control large", !microphone && "is-off")} aria-pressed={microphone} aria-label={microphone ? "Turn off microphone" : "Turn on microphone"} disabled={joining || micBusy} onClick={() => void toggleMicrophone()}>{micBusy ? <LoaderCircle className="spin" size={24} /> : microphone ? <Mic size={24} /> : <MicOff size={24} />}</button>
          <button type="button" className={cn("round-control large", !camera && "is-off")} aria-pressed={Boolean(camera)} aria-label={camera ? "Turn off camera" : "Turn on camera"} disabled={joining || cameraBusy} onClick={() => void toggleCamera()}>{cameraBusy ? <LoaderCircle className="spin" size={24} /> : camera ? <Video size={24} /> : <VideoOff size={24} />}</button>
        </div>
        <div className="prejoin-meter" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} className={cn(microphone && index / 12 < level && "is-lit")} />)}</div>
      </div>
      <div className="device-row">
        <label className="device-pill"><Mic size={17} aria-hidden="true" /><span className="sr-only">Microphone</span>
          <select value={settings.inputDeviceId} disabled={!micLabelled || joining} onChange={(event) => void changeInput(event.target.value)}>
            <option value="default">{micLabelled ? "Default microphone" : "Permission needed"}</option>
            {microphones.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
          </select><ChevronDown size={15} aria-hidden="true" /></label>
        <label className="device-pill"><Volume2 size={17} aria-hidden="true" /><span className="sr-only">Speaker</span>
          <select value={settings.outputDeviceId} disabled={!micLabelled || !outputSupported || joining} onChange={(event) => onSettingsChange({ outputDeviceId: event.target.value })}>
            <option value="default">{!micLabelled ? "Permission needed" : outputSupported ? "Default speaker" : "System speaker"}</option>
            {outputSupported && speakers.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}
          </select><ChevronDown size={15} aria-hidden="true" /></label>
        <label className="device-pill"><Video size={17} aria-hidden="true" /><span className="sr-only">Camera</span>
          <select value={settings.cameraDeviceId} disabled={!cameraLabelled || joining} onChange={(event) => void changeCamera(event.target.value)}>
            <option value="default">{cameraLabelled ? "Default camera" : "Permission needed"}</option>
            {cameras.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
          </select><ChevronDown size={15} aria-hidden="true" /></label>
      </div>
    </div>
    <form className="prejoin-side" onSubmit={submit}>
      <h1 id="prejoin-title">Ready to join?</h1>
      <p className="prejoin-room"><span className="prejoin-room-icon">{room.isPrivate ? <LockKeyhole size={15} /> : <Radio size={15} />}</span>{room.name}</p>
      {room.description && <p className="prejoin-description">{room.description}</p>}
      <label className="prejoin-label" htmlFor="meeting-display-name">Your name</label>
      <input id="meeting-display-name" className="prejoin-input" autoComplete="nickname" maxLength={32} required value={name} onChange={(event) => setName(event.target.value)} disabled={joining} placeholder="What’s your name?" />
      {waiting ? <div className="prejoin-waiting" role="status">
        <span className="waiting-orb"><span /><span /><span /></span>
        <strong>Asking to be let in…</strong>
        <p>You’ll join the call as soon as the host lets you in.</p>
        <button className="pill-button outline" type="button" onClick={() => abortRef.current?.abort()}>Cancel</button>
      </div> : <div className="prejoin-actions">
        <button className="pill-button primary large join-now" type="submit" disabled={joining || !name.trim()}>{joining ? <><LoaderCircle className="spin" size={18} />{askToJoin ? "Asking…" : "Joining…"}</> : <>{preview ? "Enter preview" : askToJoin ? "Ask to join" : "Join now"}</>}</button>
        <button className="pill-button outline large" type="button" disabled={joining} onClick={onInvite}><Link2 size={18} />Invite</button>
      </div>}
      {error && <p className="entry-error" role="alert">{error}</p>}
      {!error && !waiting && askToJoin && <p className="entry-caption">The host will be asked to let you in.</p>}
      {!error && !waiting && !askToJoin && <p className="entry-caption">{preview ? "Local preview · Audio and video stay on this device." : !voiceAvailable ? "Voice is currently unavailable. Chat is still available." : `You’ll join with your microphone ${microphone ? "on" : "off"} and camera ${camera ? "on" : "off"}.`}</p>}
      {settings.noise === "strong" && <p className="prejoin-badge"><Sparkles size={14} />AI noise cancellation is on</p>}
    </form>
  </section>;
}

/* ───────────────────────── After leaving ───────────────────────── */

export function LeftMeeting({ onRejoin, onHome }: { onRejoin: () => void; onHome: () => void }) {
  const [seconds, setSeconds] = useState(60);
  const [rating, setRating] = useState<string | null>(null);
  useEffect(() => {
    if (seconds <= 0) { onHome(); return; }
    const timer = setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds, onHome]);
  return <section className="left-meeting" aria-labelledby="left-title">
    <div className="left-countdown" style={{ "--progress": seconds / 60 } as CSSProperties}><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" /><circle className="left-countdown-bar" cx="18" cy="18" r="16" /></svg><span>{seconds}</span></div>
    <p className="left-countdown-label">Returning to home screen</p>
    <h1 id="left-title">You left the meeting</h1>
    <div className="left-actions">
      <button className="pill-button outline large" onClick={onRejoin}>Rejoin</button>
      <button className="pill-button primary large" onClick={onHome}>Return to home screen</button>
    </div>
    <div className="left-feedback">
      {rating ? <p className="left-thanks">Thanks for the feedback! {rating}</p> : <><p>How was the audio?</p><div>{[["😞", "Poor"], ["😐", "Okay"], ["😊", "Good"], ["🤩", "Excellent"]].map(([emoji, label]) => <button key={label} aria-label={label} onClick={() => setRating(emoji)}>{emoji}</button>)}</div></>}
    </div>
  </section>;
}
