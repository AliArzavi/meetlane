"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppWindow, ArrowRight, AudioLines, Bell, Check, Command, Keyboard, Laptop, PanelTop, RotateCcw, Zap, ChevronDown, Copy, FlipHorizontal2, Hand, Headphones, Info, Link2, LoaderCircle, LockKeyhole, MessageSquareText, Mic, Monitor, MonitorUp, ShieldCheck, SlidersHorizontal, Sparkles, Video, VideoOff, Volume2 } from "lucide-react";
import { DEFAULT_SHORTCUTS, SHORTCUT_ACTIONS, comboFromEvent, formatCombo, type MeetingSettings, type NoiseMode, type NoiseStatus, type ScreenQuality, type ScreenSurface, type ShortcutAction, type VideoQuality } from "@/lib/settings";
import { Dialog } from "./ui/dialog";
import { comboToAccelerator, desktop, formatAccelerator, hasModifier, type DesktopSettings } from "@/lib/desktop";
import "./orbit-dialogs.css";

type ControlledDialog = { open: boolean; onOpenChange: (open: boolean) => void };
type RoomCategory = "voice" | "focus" | "hangout";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="od-notice"><Info size={16} aria-hidden="true" /><span>{children}</span></div>;
}

function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <button className="od-primary od-full" type="submit" disabled={busy}>{busy ? <LoaderCircle className="od-spin" size={17} /> : null}{children}{!busy ? <ArrowRight size={17} /> : null}</button>;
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

  return <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }} title="New meeting" description="Choose a name and who can join.">
    <form className="od-form" onSubmit={submit}>
      <label className="od-label" htmlFor="od-room-name">Meeting name<span className="od-field-count">{name.length}/40</span></label>
      <div className="od-input-wrap"><AudioLines size={17} /><input id="od-room-name" className="od-input" autoComplete="off" maxLength={40} placeholder="Name your meeting" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} /></div>
      <label className="od-label" htmlFor="od-room-description">Description<span className="od-optional">optional</span></label>
      <textarea id="od-room-description" className="od-textarea" rows={2} placeholder="What is this meeting for?" maxLength={160} value={description} onChange={(event) => setDescription(event.target.value)} />
      <button type="button" role="switch" aria-checked={isPrivate} className="od-toggle-row" onClick={() => setIsPrivate(!isPrivate)}><span className="od-toggle-icon"><LockKeyhole size={18} /></span><span className="od-toggle-copy"><strong>Keep it invite-only</strong><small>Only people with your invitation can join.</small></span><span className={`od-switch ${isPrivate ? "od-on" : ""}`} /></button>
      {error ? <p className="od-error" role="alert">{error}</p> : null}
      <SubmitButton busy={busy}>{busy ? "Creating meeting…" : "Create meeting"}</SubmitButton>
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

  return <Dialog open={open} onOpenChange={onOpenChange} title={`Invite to ${roomName}`} description={preview ? "This preview link opens this room on this browser. Other devices need live services." : "Share the room link with someone you'd like to invite."}>
    <label className="od-label" htmlFor="od-invite-link">Your invitation link</label>
    <div className="od-invite-input"><Link2 size={17} /><input ref={inputRef} id="od-invite-link" readOnly value={inviteUrl} onClick={(event) => event.currentTarget.select()} /><button className={`od-copy ${copied ? "od-copied" : ""}`} type="button" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Copied" : "Copy"}</button></div>
    <p className="od-copy-status" role="status">{copied ? "Link copied." : copyError ? "Select the link and copy it with Ctrl+C or ⌘C." : preview ? "Available in this browser only." : "Ready to share."}</p>
    {!preview ? <Notice>Anyone with this invitation can join the room. Only share it with people you trust.</Notice> : null}
  </Dialog>;
}

export type SettingsTab = "audio" | "video" | "screen" | "shortcuts" | "desktop" | "general";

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

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; title: string; text: string }[]; onChange: (value: T) => void }) {
  return <div className="od-choice" role="radiogroup" aria-label={label}>{options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={value === option.value ? "od-choice-on" : ""} onClick={() => onChange(option.value)}>
    <span className="od-choice-dot" aria-hidden="true" /><strong>{option.title}</strong><small>{option.text}</small>
  </button>)}</div>;
}

function Toggle({ icon, title, text, checked, onChange }: { icon: ReactNode; title: string; text: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} className="od-toggle-row" onClick={() => onChange(!checked)}><span className="od-toggle-icon">{icon}</span><span className="od-toggle-copy"><strong>{title}</strong><small>{text}</small></span><span className={`od-switch ${checked ? "od-on" : ""}`} /></button>;
}

function DeviceSelect({ id, icon, label, value, devices, fallback, disabled, onChange }: { id: string; icon: ReactNode; label: string; value: string; devices: MediaDeviceInfo[]; fallback: string; disabled?: boolean; onChange: (id: string) => void }) {
  return <>
    <label className="od-label" htmlFor={id}>{icon}{label}</label>
    <div className="od-select-wrap"><select id={id} className="od-select" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="default">{fallback}</option>{devices.filter((device) => device.deviceId && device.deviceId !== "default").map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}</select><ChevronDown size={16} /></div>
  </>;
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

  return <Dialog open={open} onOpenChange={onOpenChange} title="Settings" className="od-settings-dialog">
    <div className="od-settings-layout">
      <nav className="od-settings-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical">{tabs.map((item) => <button key={item.id} id={`od-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`od-panel-${item.id}`} className={tab === item.id ? "od-nav-active" : ""} onClick={() => { stopTest(); setRecording(null); setTab(item.id); }}>{item.icon}<span>{item.label}</span></button>)}</nav>
      <div className="od-settings-content" id={`od-panel-${tab}`} role="tabpanel" aria-labelledby={`od-tab-${tab}`} key={tab}>
        {tab === "audio" && <>
          {permissions.audio === "denied" ? <div className="od-permission-card od-blocked"><strong>Microphone is blocked</strong><p>Click the lock icon next to the address bar, allow the microphone, then reload the page.</p></div>
            : !audioGranted && <div className="od-permission-card"><strong>Allow microphone access</strong><p>Your browser only shows device names after you allow access. Your mic turns off right after.</p><button type="button" className="od-secondary" onClick={() => void requestAccess("audio")} disabled={busy}>{busy ? <LoaderCircle size={15} className="od-spin" /> : <Mic size={15} />}Allow access</button></div>}
          <DeviceSelect id="od-input-device" icon={<Mic size={14} />} label="Microphone" value={settings.inputDeviceId} devices={microphones} fallback="System default microphone" disabled={!audioGranted || testing} onChange={(id) => onSettingsChange({ inputDeviceId: id })} />
          <DeviceSelect id="od-output-device" icon={<Volume2 size={14} />} label="Speaker" value={settings.outputDeviceId} devices={speakers} fallback="System default speaker" disabled={!audioGranted || !outputSupported} onChange={(id) => onSettingsChange({ outputDeviceId: id })} />
          {!outputSupported && <p className="od-inline-hint">This browser uses your system’s default speaker.</p>}
          <div className="od-mic-test"><div><strong>Microphone test</strong><p>{testing ? "Speak to check your level." : "Check your level before you talk."}</p></div><button type="button" className="od-secondary" onClick={() => void toggleMicTest()} disabled={busy}>{busy ? <LoaderCircle size={15} className="od-spin" /> : <AudioLines size={15} />}{testing ? "Stop test" : "Test mic"}</button></div>
          <div className="od-meter" role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>{Array.from({ length: 32 }, (_, index) => <i className={testing && index / 32 < level ? "od-meter-lit" : ""} key={index} />)}</div>
          <h3 className="od-section-title"><Sparkles size={16} />Noise cancellation</h3>
          <Choice label="Noise cancellation" value={settings.noise} options={NOISE_OPTIONS} onChange={(noise) => onSettingsChange({ noise })} />
          <p className="od-status"><span className={`od-status-dot ${inCall && noiseStatus !== "off" ? "od-status-live" : ""}`} />{inCall ? NOISE_STATUS[noiseStatus] : "Applies when you join a call."}</p>
        </>}
        {tab === "video" && <>
          <div className={`od-camera-preview ${settings.mirrorVideo ? "od-mirrored" : ""}`}>{cameraTest ? <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview" /> : <div className="od-camera-empty"><VideoOff size={26} /><span>{inCall ? "Your camera preview shows in the call." : "Camera is off"}</span></div>}</div>
          <button type="button" className="od-secondary od-camera-button" onClick={() => void toggleCameraTest()} disabled={busy}>{busy ? <LoaderCircle size={15} className="od-spin" /> : <Video size={15} />}{cameraTest ? "Stop preview" : "Preview camera"}</button>
          <DeviceSelect id="od-camera-device" icon={<Video size={14} />} label="Camera" value={settings.cameraDeviceId} devices={cameras} fallback={videoGranted ? "System default camera" : "Allow camera access to choose"} disabled={!videoGranted || Boolean(cameraTest)} onChange={(id) => onSettingsChange({ cameraDeviceId: id })} />
          {!videoGranted && <button type="button" className="od-link-button" onClick={() => void requestAccess("video")} disabled={busy}>Allow camera access</button>}
          <h3 className="od-section-title">Send resolution</h3>
          <Choice label="Video quality" value={settings.videoQuality} options={VIDEO_OPTIONS} onChange={(videoQuality) => onSettingsChange({ videoQuality })} />
          <p className="od-inline-hint">Others receive a lower resolution automatically when their connection is slow.</p>
          <Toggle icon={<FlipHorizontal2 size={18} />} title="Mirror my video" text="Only changes how you see yourself. Others always see you the right way round." checked={settings.mirrorVideo} onChange={(mirrorVideo) => onSettingsChange({ mirrorVideo })} />
        </>}
        {tab === "screen" && <>
          <h3 className="od-section-title od-first">Optimize for</h3>
          <Choice label="Screen share quality" value={settings.screenQuality} options={SCREEN_OPTIONS} onChange={(screenQuality) => onSettingsChange({ screenQuality })} />
          <Toggle icon={<Volume2 size={18} />} title="Share audio" text="Include the sound from a tab or your computer when the browser allows it." checked={settings.screenAudio} onChange={(screenAudio) => onSettingsChange({ screenAudio })} />
          <Notice>Changes apply the next time you present. Your own tab is hidden from the picker so you don’t share a mirror of the call.</Notice>
        </>}
        {tab === "shortcuts" && <>
          <Toggle icon={<Command size={18} />} title="Keyboard shortcuts" text="Control the call from your keyboard. They pause while you type." checked={settings.shortcutsEnabled} onChange={(shortcutsEnabled) => onSettingsChange({ shortcutsEnabled })} />
          <div className={`od-shortcut-list ${settings.shortcutsEnabled ? "" : "od-disabled"}`}>
            {SHORTCUT_ACTIONS.map(({ action, label }) => <div className="od-shortcut-row" key={action}>
              <span>{label}</span>
              <button type="button" className={`od-key-button ${recording === action ? "od-recording" : ""}`} disabled={!settings.shortcutsEnabled} aria-label={`Change shortcut for ${label}`} onClick={() => { setShortcutNote(""); setRecording(recording === action ? null : action); }}>
                {recording === action ? <em>Press keys…</em> : formatCombo(settings.shortcuts[action]).map((key) => <kbd key={key}>{key}</kbd>)}
              </button>
            </div>)}
          </div>
          <p className="od-inline-hint" role="status">{recording ? "Press the new key or combination. Esc cancels." : shortcutNote || "Click a shortcut to change it. Combinations like Ctrl+Shift+M work too."}</p>
          <button type="button" className="od-secondary od-reset" onClick={() => { onSettingsChange({ shortcuts: { ...DEFAULT_SHORTCUTS } }); setShortcutNote("Shortcuts reset to defaults."); }}><RotateCcw size={15} />Reset to defaults</button>
        </>}
        {tab === "desktop" && desktopApp && <DesktopPanel />}
        {tab === "general" && <form className="od-form" onSubmit={(event) => { event.preventDefault(); if (name.trim().length < 2) { setError("Your name needs at least 2 characters."); return; } onDisplayNameChange(name.trim()); setSaved(true); setError(""); }}>
          <div className="od-profile-preview"><span className="od-profile-avatar">{(name.trim() || "You").slice(0, 2).toUpperCase()}</span><div><strong>{name.trim() || "Your name"}</strong><span>How you appear in meetings and chat</span></div></div>
          <label className="od-label" htmlFor="od-profile-name">Display name</label>
          <div className="od-inline-form"><input id="od-profile-name" className="od-input od-standalone-input" value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} maxLength={32} minLength={2} required autoComplete="nickname" /><button className="od-primary" type="submit">{saved ? <Check size={17} /> : null}{saved ? "Saved" : "Save"}</button></div>
          <p className="od-inline-hint">Your name updates the next time you join.</p>
          <Toggle icon={<Bell size={18} />} title="Sound effects" text="Sounds for joining, leaving, mute, hands, reactions and messages." checked={settings.sounds} onChange={(sounds) => onSettingsChange({ sounds })} />
          <p className="od-privacy-note"><ShieldCheck size={14} />Settings are saved in this browser. Nothing is recorded.</p>
        </form>}
        {error ? <p className="od-error" role="alert">{error}</p> : null}
      </div>
    </div>
  </Dialog>;
}

export function HelpDialog({ open, onOpenChange, shortcuts, enabled, onCustomize }: ControlledDialog & { shortcuts: Record<ShortcutAction, string>; enabled: boolean; onCustomize: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" description={enabled ? "Quick controls while you're in a call." : "Shortcuts are turned off in Settings."}>
    <div className="od-shortcuts">{SHORTCUT_ACTIONS.map(({ action, label }) => <div className="od-shortcut" key={action}><span>{label}</span><span className="od-key-group">{formatCombo(shortcuts[action]).map((key) => <kbd key={key}>{key}</kbd>)}</span></div>)}
      <div className="od-shortcut"><span>Search meetings and messages</span><span className="od-key-group"><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
      <div className="od-shortcut"><span>Close a dialog</span><span className="od-key-group"><kbd>Esc</kbd></span></div>
    </div>
    <button type="button" className="od-secondary od-reset" onClick={onCustomize}><Command size={15} />Customize shortcuts</button>
  </Dialog>;
}

const SURFACES: { value: ScreenSurface; title: string; text: string; icon: ReactNode }[] = [
  { value: "browser", title: "A tab", text: "Best for videos and sound", icon: <PanelTop size={26} /> },
  { value: "window", title: "A window", text: "One app, like slides or code", icon: <AppWindow size={26} /> },
  { value: "monitor", title: "Entire screen", text: "Everything on your display", icon: <Monitor size={26} /> },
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

  return <Dialog open={open} onOpenChange={onOpenChange} title="Present your screen" description="Choose what to share. Your browser will ask you to pick it next." className="od-present-dialog">
    <div className="od-surfaces" role="radiogroup" aria-label="What to share">{SURFACES.map((item) => <button key={item.value} type="button" role="radio" aria-checked={surface === item.value} className={surface === item.value ? "od-surface-on" : ""} onClick={() => setSurface(item.value)}>
      <span className="od-surface-art">{item.icon}</span><strong>{item.title}</strong><small>{item.text}</small>
    </button>)}</div>
    <h3 className="od-section-title">Optimize for</h3>
    <Choice label="Screen share quality" value={quality} options={SCREEN_OPTIONS} onChange={setQuality} />
    <Toggle icon={<Volume2 size={18} />} title="Share audio" text={audioHint} checked={audio} onChange={setAudio} />
    <div className="od-present-actions">
      <button type="button" className="od-secondary od-plain" onClick={() => onOpenChange(false)}>Cancel</button>
      <button type="button" className="od-primary" onClick={() => onPresent({ surface, quality, audio })}><MonitorUp size={18} />Present</button>
    </div>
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

  if (!value) return <p className="od-inline-hint">{error || "Loading desktop settings…"}</p>;

  // Use each system's own words: tray vs menu bar, "Start with Windows" vs "Open at login".
  const mac = platform === "macos";
  const system = mac ? "macOS" : platform === "linux" ? "Linux" : "Windows";
  const trayPlace = mac ? "in the menu bar" : platform === "linux" ? "in the system tray" : "in the tray next to the clock";

  const keyButton = (kind: "mute" | "talk", accelerator: string | null, label: string) => <button type="button" className={`od-key-button ${recording === kind ? "od-recording" : ""}`} aria-label={`Change ${label}`} onClick={() => { setError(""); setSaved(""); setRecording(recording === kind ? null : kind); }}>
    {recording === kind ? <em>Press keys…</em> : accelerator ? formatAccelerator(accelerator).map((key) => <kbd key={key}>{key}</kbd>) : <em>Not set</em>}
  </button>;

  return <>
    <h3 className="od-section-title od-first"><Keyboard size={16} />Shortcuts that work everywhere</h3>
    <p className="od-inline-hint">These work even when Orbit Meet is in the background, for example while you’re in a game.</p>
    <div className="od-shortcut-list">
      <div className="od-shortcut-row"><span>Mute or unmute</span>{keyButton("mute", value.muteShortcut, "mute shortcut")}</div>
      <div className="od-shortcut-row"><span>Push to talk (hold)</span><span className="od-key-group">{keyButton("talk", value.pushToTalkShortcut, "push-to-talk shortcut")}{value.pushToTalkShortcut && <button type="button" className="od-link-button" onClick={() => void save({ ...value, pushToTalkShortcut: null }, "Push to talk turned off.")}>Turn off</button>}</span></div>
    </div>
    {!value.pushToTalkShortcut && <p className="od-inline-hint">Push to talk: stay muted and hold the keys to speak, like a walkie-talkie.</p>}
    <Toggle icon={<PanelTop size={18} />} title="Keep running when closed" text={`Closing the window keeps Orbit Meet ${trayPlace}.`} checked={value.closeToTray} onChange={(closeToTray) => void save({ ...value, closeToTray }, "")} />
    <Toggle icon={<Zap size={18} />} title={platform === "windows" ? "Start with Windows" : "Open at login"} text={`Opens quietly ${trayPlace} when you sign in.`} checked={value.startWithSystem} onChange={(startWithSystem) => void save({ ...value, startWithSystem }, "")} />
    <Toggle icon={<Bell size={18} />} title={`${system} notifications`} text="When someone joins, knocks, raises a hand or messages while Orbit Meet is in the background." checked={value.notifications} onChange={(notifications) => void save({ ...value, notifications }, "")} />
    {error ? <p className="od-error" role="alert">{error}</p> : saved ? <p className="od-inline-hint" role="status">{saved}</p> : null}
    {version && <p className="od-privacy-note"><ShieldCheck size={14} />Orbit Meet for {system} {version}</p>}
  </>;
}
