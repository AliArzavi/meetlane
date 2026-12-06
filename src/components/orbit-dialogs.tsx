"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppWindow, Check, Command, Keyboard, Laptop, PanelTop, RotateCcw, ChevronDown, Copy, Headphones, Info, Link2, LoaderCircle, LockKeyhole, Mic, Monitor, MonitorUp, ShieldCheck, SlidersHorizontal, Video, VideoOff, Volume2 } from "lucide-react";
import { DEFAULT_SHORTCUTS, SHORTCUT_ACTIONS, comboFromEvent, formatCombo, type MeetingSettings, type NoiseMode, type NoiseStatus, type ScreenQuality, type ScreenSurface, type ShortcutAction, type VideoQuality } from "@/lib/settings";
import { Dialog, DialogClose } from "./ui/dialog";
import { playUiSound, type UiSound } from "@/lib/sounds";
import { comboToAccelerator, desktop, formatAccelerator, hasModifier, type DesktopSettings } from "@/lib/desktop";
import "./orbit-dialogs.css";

type ControlledDialog = { open: boolean; onOpenChange: (open: boolean) => void };
type RoomCategory = "voice" | "focus" | "hangout";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="md-notice"><Info size={16} aria-hidden="true" /><span>{children}</span></div>;
}

/** A titled group of settings, like a section on a settings page. */
function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="md-section"><div className="md-section-head"><h3>{title}</h3>{description ? <p>{description}</p> : null}</div>{children}</section>;
}

export function CreateRoomDialog({ open, onOpenChange, onCreate }: ControlledDialog & {
  onCreate: (input: { name: string; description: string; category: RoomCategory; isPrivate: boolean }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (open) setError(""); }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 40) { setError("Give your meeting a name between 2 and 40 characters."); return; }
    if (description.trim().length > 160) { setError("Keep the description under 160 characters."); return; }
    setBusy(true); setError("");
    try {
      await onCreate({ name: cleanName, description: description.trim(), category: "voice", isPrivate });
      onOpenChange(false); setName(""); setDescription(""); setIsPrivate(true);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }} title="Create a meeting" description="Give it a name, then share the link whenever you’re ready."
    footer={<><DialogClose className="md-btn md-btn-ghost" disabled={busy}>Cancel</DialogClose><button className="md-btn md-btn-primary" type="submit" form="md-create-form" disabled={busy}>{busy ? <LoaderCircle className="md-spin" size={16} /> : null}{busy ? "Creating…" : "Create meeting"}</button></>}>
    <form id="md-create-form" className="md-form" onSubmit={submit}>
      <div className="md-field">
        <label className="md-label" htmlFor="od-room-name">Name<span className="md-count">{name.length}/40</span></label>
        <input id="od-room-name" className="md-input" autoComplete="off" maxLength={40} placeholder="e.g. Weekly design review" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} data-autofocus />
      </div>
      <div className="md-field">
        <label className="md-label" htmlFor="od-room-description">Description<span className="md-optional">Optional</span></label>
        <textarea id="od-room-description" className="md-input md-textarea" rows={2} placeholder="What’s this meeting about?" maxLength={160} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <div className="md-field">
        <span className="md-label">Who can join</span>
        <div className="md-options" role="radiogroup" aria-label="Who can join">
          <button type="button" role="radio" aria-checked={isPrivate} className="md-option" onClick={() => setIsPrivate(true)}><LockKeyhole size={18} /><span><strong>Invite only</strong><small>People need your invite link</small></span><i className="md-radio" aria-hidden="true" /></button>
          <button type="button" role="radio" aria-checked={!isPrivate} className="md-option" onClick={() => setIsPrivate(false)}><Link2 size={18} /><span><strong>Anyone with the link</strong><small>Shows up as an open meeting</small></span><i className="md-radio" aria-hidden="true" /></button>
        </div>
      </div>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </form>
  </Dialog>;
}

export function InviteDialog({ open, onOpenChange, inviteUrl, roomName, preview = false }: ControlledDialog & { inviteUrl: string; roomName: string; preview?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setCopied(false); setCopyError(false); }, [open, inviteUrl]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true); setCopyError(false);
    } catch {
      inputRef.current?.focus(); inputRef.current?.select();
      setCopyError(true);
    }
  }

  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return <Dialog open={open} onOpenChange={onOpenChange} title="Invite people" description={preview ? "This preview link only works in this browser." : `Share this link to bring people into ${roomName}.`}
    footerStart={!preview ? <a className="md-btn md-btn-ghost" href={`mailto:?subject=${encodeURIComponent(`Join ${roomName} on Meetlane`)}&body=${encodeURIComponent(inviteUrl)}`}>Send by email</a> : null}
    footer={<>{canShare && !preview ? <button type="button" className="md-btn md-btn-secondary" onClick={() => void navigator.share({ title: roomName, url: inviteUrl }).catch(() => {})}>Share…</button> : null}<DialogClose className="md-btn md-btn-secondary">Done</DialogClose></>}>
    <div className="md-field">
      <label className="md-label" htmlFor="od-invite-link">Meeting link</label>
      <div className="md-copy-field">
        <input ref={inputRef} id="od-invite-link" readOnly value={inviteUrl} onClick={(event) => event.currentTarget.select()} />
        <button className={`md-btn ${copied ? "md-btn-done" : "md-btn-primary"}`} type="button" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Copied" : "Copy link"}</button>
      </div>
      <p className="md-hint" role="status">{copyError ? "Select the link and press Ctrl+C (⌘C on Mac)." : copied ? "Link copied. Paste it anywhere." : preview ? "Live meetings work on any device." : "Anyone with this link can ask to join."}</p>
    </div>
    {!preview ? <Notice>Only share the link with people you trust. You can require approval for new people in Meeting details.</Notice> : null}
  </Dialog>;
}

export type SettingsTab = "audio" | "video" | "screen" | "shortcuts" | "desktop" | "general";

/** Sounds you can listen to in Settings → General. */
const SOUND_SAMPLES: { sound: UiSound; label: string }[] = [
  { sound: "join", label: "Join" },
  { sound: "leave", label: "Leave" },
  { sound: "unmute", label: "Mic on" },
  { sound: "mute", label: "Mic off" },
  { sound: "personJoined", label: "Someone joins" },
  { sound: "knock", label: "Asks to join" },
  { sound: "message", label: "Message" },
  { sound: "hand", label: "Raised hand" },
  { sound: "presentStart", label: "Presenting" },
  { sound: "reaction", label: "Reaction" },
];

const NOISE_OPTIONS: { value: NoiseMode; title: string; text: string }[] = [
  { value: "off", title: "Off", text: "Send your microphone as it is." },
  { value: "standard", title: "Standard", text: "Reduces steady noise like fans and hum." },
  { value: "strong", title: "Strong (AI)", text: "Removes keyboard typing, clicks, fans, dogs and traffic." },
  { value: "max", title: "Maximum (AI)", text: "Strong, plus removes other people talking or a TV near you." },
];
const NOISE_STATUS: Record<NoiseStatus, string> = {
  krisp: "Krisp AI noise filter is active on your microphone.",
  "krisp-voices": "Krisp AI is removing noise and other voices near you.",
  "keyboard-gate": "Keyboard and click filter is active (Krisp isn’t supported in this browser).",
  browser: "Browser noise suppression is active.",
  off: "No noise filtering.",
};
const VIDEO_OPTIONS: { value: VideoQuality; title: string; text: string }[] = [
  { value: "360", title: "360p", text: "Data saver" },
  { value: "720", title: "720p", text: "HD" },
  { value: "1080", title: "1080p", text: "Full HD" },
];
const SCREEN_OPTIONS: { value: ScreenQuality; title: string; text: string }[] = [
  { value: "text", title: "Text & images", text: "Sharp 1080p at 15 fps. Best for documents, code and slides." },
  { value: "motion", title: "Video & motion", text: "Smooth 30 fps. Best for videos, games and animations." },
];

/** A list of options, one per row. `segmented` shows short options side by side. */
function Choice<T extends string>({ label, value, options, onChange, segmented = false }: { label: string; value: T; options: { value: T; title: string; text: string }[]; onChange: (value: T) => void; segmented?: boolean }) {
  if (segmented) return <div className="md-segmented" role="radiogroup" aria-label={label}>{options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}><strong>{option.title}</strong><small>{option.text}</small></button>)}</div>;
  return <div className="md-options" role="radiogroup" aria-label={label}>{options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className="md-option" onClick={() => onChange(option.value)}>
    <span><strong>{option.title}</strong><small>{option.text}</small></span><i className="md-radio" aria-hidden="true" />
  </button>)}</div>;
}

/** A setting with an on/off switch. */
function Toggle({ title, text, checked, onChange }: { icon?: ReactNode; title: string; text: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} className="md-row md-toggle" onClick={() => onChange(!checked)}><span className="md-row-copy"><strong>{title}</strong><small>{text}</small></span><span className="md-switch" aria-hidden="true" /></button>;
}

function DeviceSelect({ id, label, value, devices, fallback, disabled, onChange }: { id: string; icon?: ReactNode; label: string; value: string; devices: MediaDeviceInfo[]; fallback: string; disabled?: boolean; onChange: (id: string) => void }) {
  return <div className="md-field">
    <label className="md-label" htmlFor={id}>{label}</label>
    <div className="md-select"><select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="default">{fallback}</option>{devices.filter((device) => device.deviceId && device.deviceId !== "default").map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></div>
  </div>;
}

export function SettingsDialog({ open, onOpenChange, initialTab = "audio", inCall, displayName, onDisplayNameChange, settings, onSettingsChange, noiseStatus, desktopApp = false }: ControlledDialog & {
  desktopApp?: boolean;
  initialTab?: SettingsTab;
  inCall: boolean;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  settings: MeetingSettings;
  onSettingsChange: (patch: Partial<MeetingSettings>) => void;
  noiseStatus: NoiseStatus;
}) {
  const [name, setName] = useState(displayName);
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testing, setTesting] = useState(false);
  const [cameraTest, setCameraTest] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const [saved, setSaved] = useState(false);
  const [outputSupported, setOutputSupported] = useState(false);
  const [permissions, setPermissions] = useState<{ audio?: PermissionState; video?: PermissionState }>({});
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [shortcutNote, setShortcutNote] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number>(0);
  const activeRef = useRef(false);
  const operationRef = useRef(0);

  const stopTest = useCallback(() => {
    operationRef.current += 1;
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    cameraRef.current?.getTracks().forEach((track) => track.stop());
    cameraRef.current = null;
    setCameraTest(null);
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    setTesting(false); setLevel(0);
  }, []);

  const refreshDevices = useCallback(async () => {
    try { const available = await navigator.mediaDevices.enumerateDevices(); if (activeRef.current) setDevices(available); } catch { /* device lists stay empty */ }
  }, []);

  useEffect(() => {
    activeRef.current = open;
    if (open) {
      setName(displayName); setError(""); setSaved(false); setBusy(false); setTab(initialTab);
      setOutputSupported("setSinkId" in HTMLMediaElement.prototype);
      void refreshDevices();
    } else { stopTest(); }
    return () => { activeRef.current = false; stopTest(); };
  }, [open, displayName, initialTab, refreshDevices, stopTest]);

  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = cameraTest; }, [cameraTest]);

  // Ask the browser whether access was already granted, so the "allow access" card only shows when it is really needed.
  useEffect(() => {
    if (!open || !navigator.permissions?.query) return;
    let cancelled = false;
    const statuses: PermissionStatus[] = [];
    const watch = async (name: "microphone" | "camera", kind: "audio" | "video") => {
      try {
        const status = await navigator.permissions.query({ name: name as PermissionName });
        if (cancelled) return;
        statuses.push(status);
        setPermissions((current) => ({ ...current, [kind]: status.state }));
        status.onchange = () => { setPermissions((current) => ({ ...current, [kind]: status.state })); void refreshDevices(); };
      } catch { /* this browser can't report the permission; device names decide instead */ }
    };
    void watch("microphone", "audio");
    void watch("camera", "video");
    const onDeviceChange = () => { void refreshDevices(); };
    navigator.mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    return () => { cancelled = true; statuses.forEach((status) => { status.onchange = null; }); navigator.mediaDevices?.removeEventListener?.("devicechange", onDeviceChange); };
  }, [open, refreshDevices]);

  // Shortcut recorder: the next key press (with any modifiers) becomes the new shortcut.
  useEffect(() => {
    if (!recording) return;
    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") { setRecording(null); return; }
      const combo = comboFromEvent(event);
      if (!combo) return;
      const shortcuts = { ...settings.shortcuts };
      const clash = SHORTCUT_ACTIONS.find(({ action }) => action !== recording && shortcuts[action] === combo);
      if (clash) { shortcuts[clash.action] = shortcuts[recording]; setShortcutNote(`Swapped with “${clash.label}”.`); }
      else setShortcutNote("");
      shortcuts[recording] = combo;
      onSettingsChange({ shortcuts });
      setRecording(null);
    };
    window.addEventListener("keydown", capture, true);
    return () => window.removeEventListener("keydown", capture, true);
  }, [recording, settings.shortcuts, onSettingsChange]);

  const microphones = devices.filter((device) => device.kind === "audioinput");
  const speakers = devices.filter((device) => device.kind === "audiooutput");
  const cameras = devices.filter((device) => device.kind === "videoinput");
  const audioGranted = microphones.some((device) => device.label) || permissions.audio === "granted";
  const videoGranted = cameras.some((device) => device.label) || permissions.video === "granted";

  async function requestAccess(kind: "audio" | "video") {
    const operation = ++operationRef.current;
    setBusy(true); setError("");
    let permissionStream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Device access needs HTTPS or localhost and a supported browser.");
      permissionStream = await navigator.mediaDevices.getUserMedia(kind === "audio" ? { audio: true } : { video: true });
      await refreshDevices();
    } catch (cause) { if (activeRef.current && operationRef.current === operation) setError(errorText(cause)); }
    finally { permissionStream?.getTracks().forEach((track) => track.stop()); if (activeRef.current && operationRef.current === operation) setBusy(false); }
  }

  async function toggleMicTest() {
    if (testing) { stopTest(); return; }
    stopTest();
    const operation = operationRef.current;
    setError(""); setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone testing needs HTTPS or localhost and a supported browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: settings.inputDeviceId !== "default" ? { exact: settings.inputDeviceId } : undefined, echoCancellation: true, noiseSuppression: settings.noise !== "off", autoGainControl: true } });
      if (!activeRef.current || operationRef.current !== operation) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const context = new AudioContext(); audioContextRef.current = context;
      if (context.state === "suspended") await context.resume();
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const values = new Uint8Array(analyser.frequencyBinCount);
      const measure = () => {
        if (!activeRef.current || operationRef.current !== operation || audioContextRef.current !== context) return;
        analyser.getByteTimeDomainData(values);
        let sum = 0;
        for (const value of values) sum += ((value - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / values.length) * 4));
        frameRef.current = requestAnimationFrame(measure);
      };
      setTesting(true); measure();
      void refreshDevices();
    } catch (cause) { if (operationRef.current === operation && activeRef.current) setError(errorText(cause)); }
    finally { if (activeRef.current && operationRef.current === operation) setBusy(false); }
  }

  async function toggleCameraTest() {
    if (cameraTest) { stopTest(); return; }
    stopTest();
    const operation = operationRef.current;
    setError(""); setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera testing needs HTTPS or localhost and a supported browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: settings.cameraDeviceId !== "default" ? { exact: settings.cameraDeviceId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!activeRef.current || operationRef.current !== operation) { stream.getTracks().forEach((track) => track.stop()); return; }
      cameraRef.current = stream;
      setCameraTest(stream);
      void refreshDevices();
    } catch (cause) { if (operationRef.current === operation && activeRef.current) setError(errorText(cause)); }
    finally { if (activeRef.current && operationRef.current === operation) setBusy(false); }
  }

  const tabs: { id: SettingsTab; label: string; icon: ReactNode }[] = [
    { id: "audio", label: "Audio", icon: <Headphones size={18} /> },
    { id: "video", label: "Video", icon: <Video size={18} /> },
    { id: "screen", label: "Screen share", icon: <MonitorUp size={18} /> },
    { id: "shortcuts", label: "Shortcuts", icon: <Command size={18} /> },
    ...(desktopApp ? [{ id: "desktop" as const, label: "Desktop app", icon: <Laptop size={18} /> }] : []),
    { id: "general", label: "General", icon: <SlidersHorizontal size={18} /> },
  ];

  const current = tabs.find((item) => item.id === tab) ?? tabs[0];
  const intro: Record<SettingsTab, string> = {
    audio: "Your microphone, speaker and noise filtering.",
    video: "Your camera and how sharp your video is.",
    screen: "How your screen looks when you present.",
    shortcuts: "Control a call from your keyboard.",
    desktop: "Options that only exist in the Meetlane app.",
    general: "Your name and app sounds.",
  };

  return <Dialog open={open} onOpenChange={onOpenChange} title="Settings" size="lg" className="md-settings">
    <div className="md-settings-layout">
      <nav className="md-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
        {tabs.map((item) => <button key={item.id} id={`od-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`od-panel-${item.id}`} onClick={() => { stopTest(); setRecording(null); setTab(item.id); }}>{item.icon}<span>{item.label}</span></button>)}
        <p className="md-nav-note">Changes save automatically.</p>
      </nav>
      <div className="md-panel" id={`od-panel-${tab}`} role="tabpanel" aria-labelledby={`od-tab-${tab}`} key={tab}>
        <div className="md-panel-head"><h2>{current.label}</h2><p>{intro[tab]}</p></div>
        {tab === "audio" && <>
          {permissions.audio === "denied" ? <div className="md-alert md-alert-danger"><strong>Microphone is blocked</strong><p>Click the lock icon next to the address bar, allow the microphone, then reload the page.</p></div>
            : !audioGranted && <div className="md-alert"><div><strong>Allow microphone access</strong><p>Your browser shows device names after you allow access. The mic turns off right after.</p></div><button type="button" className="md-btn md-btn-secondary" onClick={() => void requestAccess("audio")} disabled={busy}>{busy ? <LoaderCircle size={15} className="md-spin" /> : null}Allow</button></div>}
          <Section title="Devices">
            <div className="md-grid-2">
              <DeviceSelect id="od-input-device" label="Microphone" value={settings.inputDeviceId} devices={microphones} fallback="System default" disabled={!audioGranted || testing} onChange={(id) => onSettingsChange({ inputDeviceId: id })} />
              <DeviceSelect id="od-output-device" label="Speaker" value={settings.outputDeviceId} devices={speakers} fallback="System default" disabled={!audioGranted || !outputSupported} onChange={(id) => onSettingsChange({ outputDeviceId: id })} />
            </div>
            {!outputSupported && <p className="md-hint">This browser always uses your system’s default speaker.</p>}
            <div className="md-meter-row">
              <div className="md-meter" role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}><span style={{ transform: `scaleX(${testing ? Math.max(level, 0.02) : 0})` }} /></div>
              <button type="button" className="md-btn md-btn-secondary" onClick={() => void toggleMicTest()} disabled={busy}>{busy ? <LoaderCircle size={15} className="md-spin" /> : <Mic size={15} />}{testing ? "Stop" : "Test mic"}</button>
            </div>
            <p className="md-hint">{testing ? "Speak normally. The bar should move into the middle." : "Check your level before you talk."}</p>
          </Section>
          <Section title="Noise filtering" description={inCall ? NOISE_STATUS[noiseStatus] : "Applies when you join a call."}>
            <Choice label="Noise filtering" value={settings.noise} options={NOISE_OPTIONS} onChange={(noise) => onSettingsChange({ noise })} />
          </Section>
        </>}
        {tab === "video" && <>
          <Section title="Camera">
            <div className={`md-camera ${settings.mirrorVideo ? "md-mirrored" : ""}`}>{cameraTest ? <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview" /> : <div className="md-camera-empty"><VideoOff size={22} /><span>{inCall ? "Your camera shows in the call." : "Preview is off"}</span></div>}
              <button type="button" className="md-btn md-btn-overlay" onClick={() => void toggleCameraTest()} disabled={busy}>{busy ? <LoaderCircle size={15} className="md-spin" /> : <Video size={15} />}{cameraTest ? "Stop preview" : "Preview"}</button>
            </div>
            <DeviceSelect id="od-camera-device" label="Camera" value={settings.cameraDeviceId} devices={cameras} fallback={videoGranted ? "System default" : "Allow camera access to choose"} disabled={!videoGranted || Boolean(cameraTest)} onChange={(id) => onSettingsChange({ cameraDeviceId: id })} />
            {!videoGranted && <button type="button" className="md-link" onClick={() => void requestAccess("video")} disabled={busy}>Allow camera access</button>}
          </Section>
          <Section title="Quality" description="People on slow connections get a lower resolution automatically.">
            <Choice label="Video quality" value={settings.videoQuality} options={VIDEO_OPTIONS} onChange={(videoQuality) => onSettingsChange({ videoQuality })} segmented />
          </Section>
          <div className="md-rows"><Toggle title="Mirror my video" text="Only changes how you see yourself." checked={settings.mirrorVideo} onChange={(mirrorVideo) => onSettingsChange({ mirrorVideo })} /></div>
        </>}
        {tab === "screen" && <>
          <Section title="Optimize for">
            <Choice label="Screen share quality" value={settings.screenQuality} options={SCREEN_OPTIONS} onChange={(screenQuality) => onSettingsChange({ screenQuality })} />
          </Section>
          <div className="md-rows"><Toggle title="Share audio" text="Include sound from a tab or your computer when the browser allows it." checked={settings.screenAudio} onChange={(screenAudio) => onSettingsChange({ screenAudio })} /></div>
          <p className="md-hint">Changes apply the next time you present.</p>
        </>}
        {tab === "shortcuts" && <>
          <div className="md-rows"><Toggle title="Keyboard shortcuts" text="They pause while you’re typing in a field." checked={settings.shortcutsEnabled} onChange={(shortcutsEnabled) => onSettingsChange({ shortcutsEnabled })} /></div>
          <div className={`md-rows md-keys ${settings.shortcutsEnabled ? "" : "md-disabled"}`}>
            {SHORTCUT_ACTIONS.map(({ action, label }) => <div className="md-row" key={action}>
              <span className="md-row-copy"><strong>{label}</strong></span>
              <button type="button" className={`md-key-button ${recording === action ? "md-recording" : ""}`} disabled={!settings.shortcutsEnabled} aria-label={`Change shortcut for ${label}`} onClick={() => { setShortcutNote(""); setRecording(recording === action ? null : action); }}>
                {recording === action ? <em>Press keys…</em> : formatCombo(settings.shortcuts[action]).map((key) => <kbd key={key}>{key}</kbd>)}
              </button>
            </div>)}
          </div>
          <div className="md-inline-actions">
            <p className="md-hint" role="status">{recording ? "Press the new key or combination. Esc cancels." : shortcutNote || "Click a shortcut to change it."}</p>
            <button type="button" className="md-btn md-btn-ghost" onClick={() => { onSettingsChange({ shortcuts: { ...DEFAULT_SHORTCUTS } }); setShortcutNote("Shortcuts reset to defaults."); }}><RotateCcw size={15} />Reset</button>
          </div>
        </>}
        {tab === "desktop" && desktopApp && <DesktopPanel />}
        {tab === "general" && <form className="md-form" onSubmit={(event) => { event.preventDefault(); if (name.trim().length < 2) { setError("Your name needs at least 2 characters."); return; } onDisplayNameChange(name.trim()); setSaved(true); setError(""); }}>
          <Section title="Profile" description="How you appear in meetings and chat.">
            <div className="md-field">
              <label className="md-label" htmlFor="od-profile-name">Display name</label>
              <div className="md-input-row"><input id="od-profile-name" className="md-input" value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} maxLength={32} minLength={2} required autoComplete="nickname" /><button className={`md-btn ${saved ? "md-btn-done" : "md-btn-primary"}`} type="submit">{saved ? <Check size={16} /> : null}{saved ? "Saved" : "Save"}</button></div>
            </div>
          </Section>
          <div className="md-rows"><Toggle title="Sound effects" text="Join, leave, mute, hands, reactions and messages." checked={settings.sounds} onChange={(sounds) => onSettingsChange({ sounds })} /></div>
          <div className="md-sound-samples" role="group" aria-label="Listen to the sounds">
            {SOUND_SAMPLES.map(({ sound, label }) => <button key={sound} type="button" className="md-sample" onClick={() => playUiSound(sound, true)}><Volume2 size={14} />{label}</button>)}
          </div>
          <p className="md-hint md-with-icon"><ShieldCheck size={14} />Settings are saved in this browser. Nothing is recorded.</p>
        </form>}
        {error ? <p className="md-error" role="alert">{error}</p> : null}
      </div>
    </div>
  </Dialog>;
}

export function HelpDialog({ open, onOpenChange, shortcuts, enabled, onCustomize }: ControlledDialog & { shortcuts: Record<ShortcutAction, string>; enabled: boolean; onCustomize: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" description={enabled ? "Control a call without leaving the keyboard." : "Shortcuts are turned off. Turn them on in Settings."} size="md"
    footerStart={<button type="button" className="md-btn md-btn-ghost" onClick={onCustomize}><Command size={15} />Customize</button>}
    footer={<DialogClose className="md-btn md-btn-primary">Done</DialogClose>}>
    <div className={`md-rows md-keys ${enabled ? "" : "md-disabled"}`}>{SHORTCUT_ACTIONS.map(({ action, label }) => <div className="md-row" key={action}><span className="md-row-copy"><strong>{label}</strong></span><span className="md-key-group">{formatCombo(shortcuts[action]).map((key) => <kbd key={key}>{key}</kbd>)}</span></div>)}
      <div className="md-row"><span className="md-row-copy"><strong>Search meetings and messages</strong></span><span className="md-key-group"><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
      <div className="md-row"><span className="md-row-copy"><strong>Close a window like this one</strong></span><span className="md-key-group"><kbd>Esc</kbd></span></div>
    </div>
  </Dialog>;
}

const SURFACES: { value: ScreenSurface; title: string; text: string; icon: ReactNode }[] = [
  { value: "browser", title: "A tab", text: "Best for video and sound", icon: <PanelTop size={22} /> },
  { value: "window", title: "A window", text: "One app, like slides", icon: <AppWindow size={22} /> },
  { value: "monitor", title: "Entire screen", text: "Everything you see", icon: <Monitor size={22} /> },
];

/** Asked before presenting: what to share, how sharp, and with or without sound. */
export function PresentDialog({ open, onOpenChange, settings, onPresent }: ControlledDialog & {
  settings: MeetingSettings;
  onPresent: (choice: { surface: ScreenSurface; quality: ScreenQuality; audio: boolean }) => void;
}) {
  const [surface, setSurface] = useState<ScreenSurface>(settings.screenSurface);
  const [quality, setQuality] = useState<ScreenQuality>(settings.screenQuality);
  const [audio, setAudio] = useState(settings.screenAudio);
  useEffect(() => { if (open) { setSurface(settings.screenSurface); setQuality(settings.screenQuality); setAudio(settings.screenAudio); } }, [open, settings.screenSurface, settings.screenQuality, settings.screenAudio]);
  const audioHint = !audio ? "Only your screen is shared." : surface === "browser" ? "The tab’s sound is shared too." : surface === "monitor" ? "Your computer’s sound is shared where the browser allows it (Windows and ChromeOS)." : "Most browsers can’t share a window’s sound. Pick a tab for sound.";

  return <Dialog open={open} onOpenChange={onOpenChange} title="Present" description="Choose what to share. Your browser asks you to pick it next." size="md"
    footer={<><DialogClose className="md-btn md-btn-ghost">Cancel</DialogClose><button type="button" className="md-btn md-btn-primary" onClick={() => onPresent({ surface, quality, audio })}><MonitorUp size={16} />Start presenting</button></>}>
    <div className="md-surfaces" role="radiogroup" aria-label="What to share">{SURFACES.map((item) => <button key={item.value} type="button" role="radio" aria-checked={surface === item.value} onClick={() => setSurface(item.value)}>
      <span className="md-surface-art">{item.icon}</span><strong>{item.title}</strong><small>{item.text}</small>
    </button>)}</div>
    <Section title="Optimize for">
      <Choice label="Screen share quality" value={quality} options={SCREEN_OPTIONS} onChange={setQuality} segmented />
    </Section>
    <div className="md-rows"><Toggle title="Share audio" text={audioHint} checked={audio} onChange={setAudio} /></div>
  </Dialog>;
}

/** Settings that only exist in the desktop app: global shortcuts, tray and startup. */
function DesktopPanel() {
  const [value, setValue] = useState<DesktopSettings | null>(null);
  const [version, setVersion] = useState("");
  const [platform, setPlatform] = useState("windows");
  const [recording, setRecording] = useState<"mute" | "talk" | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    void desktop.getSettings().then((settings) => { if (settings) setValue(settings); }).catch(() => setError("Couldn’t read the desktop settings."));
    void desktop.appInfo().then((info) => { if (info) { setVersion(info.version); setPlatform(info.platform); } }).catch(() => {});
  }, []);

  const save = useCallback(async (next: DesktopSettings, note: string) => {
    setError("");
    try {
      const result = await desktop.setSettings(next);
      if (result) setValue(result);
      setSaved(note);
    } catch (cause) { setError(typeof cause === "string" ? cause : errorText(cause)); }
  }, []);

  // Record a global shortcut: the next key press with Ctrl, Alt or Win.
  useEffect(() => {
    if (!recording || !value) return;
    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") { setRecording(null); return; }
      const combo = comboFromEvent(event);
      if (!combo) return;
      if (!hasModifier(combo)) { setError("Use Ctrl, Alt or Win/Cmd in a global shortcut so it doesn’t block typing in other apps."); return; }
      const accelerator = comboToAccelerator(combo);
      setRecording(null);
      void save(recording === "mute" ? { ...value, muteShortcut: accelerator } : { ...value, pushToTalkShortcut: accelerator }, "Shortcut saved.");
    };
    window.addEventListener("keydown", capture, true);
    return () => window.removeEventListener("keydown", capture, true);
  }, [recording, value, save]);

  if (!value) return <p className="md-hint">{error || "Loading desktop settings…"}</p>;

  // Use each system's own words: tray vs menu bar, "Start with Windows" vs "Open at login".
  const mac = platform === "macos";
  const system = mac ? "macOS" : platform === "linux" ? "Linux" : "Windows";
  const trayPlace = mac ? "in the menu bar" : platform === "linux" ? "in the system tray" : "in the tray next to the clock";

  const keyButton = (kind: "mute" | "talk", accelerator: string | null, label: string) => <button type="button" className={`md-key-button ${recording === kind ? "md-recording" : ""}`} aria-label={`Change ${label}`} onClick={() => { setError(""); setSaved(""); setRecording(recording === kind ? null : kind); }}>
    {recording === kind ? <em>Press keys…</em> : accelerator ? formatAccelerator(accelerator).map((key) => <kbd key={key}>{key}</kbd>) : <em>Not set</em>}
  </button>;

  return <>
    <Section title="Shortcuts that work everywhere" description="They work even when Meetlane is in the background, for example during a game.">
      <div className="md-rows md-keys">
        <div className="md-row"><span className="md-row-copy"><strong>Mute or unmute</strong></span>{keyButton("mute", value.muteShortcut, "mute shortcut")}</div>
        <div className="md-row"><span className="md-row-copy"><strong>Push to talk</strong><small>{value.pushToTalkShortcut ? "Hold to speak" : "Stay muted and hold keys to speak"}</small></span><span className="md-key-group">{value.pushToTalkShortcut && <button type="button" className="md-link" onClick={() => void save({ ...value, pushToTalkShortcut: null }, "Push to talk turned off.")}>Turn off</button>}{keyButton("talk", value.pushToTalkShortcut, "push-to-talk shortcut")}</span></div>
      </div>
    </Section>
    <div className="md-rows">
      <Toggle title="Keep running when closed" text={`Closing the window keeps Meetlane ${trayPlace}.`} checked={value.closeToTray} onChange={(closeToTray) => void save({ ...value, closeToTray }, "")} />
      <Toggle title={platform === "windows" ? "Start with Windows" : "Open at login"} text={`Opens quietly ${trayPlace} when you sign in.`} checked={value.startWithSystem} onChange={(startWithSystem) => void save({ ...value, startWithSystem }, "")} />
      <Toggle title={`${system} notifications`} text="When someone joins, knocks, raises a hand or messages while Meetlane is in the background." checked={value.notifications} onChange={(notifications) => void save({ ...value, notifications }, "")} />
    </div>
    {error ? <p className="md-error" role="alert">{error}</p> : saved ? <p className="md-hint" role="status">{saved}</p> : null}
    {version && <p className="md-hint md-with-icon"><ShieldCheck size={14} />Meetlane for {system} {version}</p>}
  </>;
}
