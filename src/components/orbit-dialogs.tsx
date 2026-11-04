"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, AudioLines, Check, ChevronDown, Copy, Headphones, Info, Link2, LoaderCircle, LockKeyhole, Mic, MicOff, Monitor, Radio, ShieldCheck, Users, Volume2 } from "lucide-react";
import { Dialog } from "./ui/dialog";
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
      <div className="od-input-wrap"><AudioLines size={17} /><input id="od-room-name" className="od-input" autoComplete="off" maxLength={40} placeholder="e.g. Team catch-up" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} /></div>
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

export function PrejoinDialog({ open, onOpenChange, roomName, displayName, onDisplayNameChange, onJoin, preview }: ControlledDialog & {
  roomName: string;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  onJoin: (options: { microphoneEnabled: boolean; deviceId?: string; displayName?: string }) => Promise<void>;
  preview: boolean;
}) {
  const [name, setName] = useState(displayName);
  const [microphone, setMicrophone] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (open) { setName(displayName); setError(""); } }, [open, displayName]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) { setError("Enter a name with at least 2 characters."); return; }
    setBusy(true); setError("");
    try { onDisplayNameChange(name.trim()); await onJoin({ microphoneEnabled: microphone, displayName: name.trim() }); onOpenChange(false); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }} title={`Join ${roomName}`} description="Check your name and microphone before joining.">
    <form className="od-form" onSubmit={submit}>
      <div className="od-prejoin-card"><span className="od-prejoin-avatar">{(name.trim() || "You").slice(0, 2).toUpperCase()}</span><span className="od-prejoin-state"><span className="od-live-dot" />{preview ? "Local preview" : "Ready to join"}</span></div>
      <label className="od-label" htmlFor="od-display-name">Display name</label>
      <input id="od-display-name" className="od-input od-standalone-input" minLength={2} maxLength={32} value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" autoComplete="nickname" required />
      <button className="od-toggle-row" type="button" role="switch" aria-checked={microphone} onClick={() => setMicrophone(!microphone)}><span className="od-toggle-icon">{microphone ? <Mic size={18} /> : <MicOff size={18} />}</span><span className="od-toggle-copy"><strong>Join with your microphone {microphone ? "on" : "off"}</strong><small>You can change this any time in the room.</small></span><span className={`od-switch ${microphone ? "od-on" : ""}`} /></button>
      {preview ? <Notice>Preview is a local experience. Your mic stays on this device; example members are not on a call.</Notice> : <p className="od-privacy-note"><ShieldCheck size={14} />Your browser will ask before accessing your microphone.</p>}
      {error ? <p className="od-error" role="alert">{error}</p> : null}
      <SubmitButton busy={busy}>{busy ? "Getting you connected…" : preview ? "Enter preview room" : "Join voice room"}</SubmitButton>
    </form>
  </Dialog>;
}

export function SettingsDialog({ open, onOpenChange, displayName, onDisplayNameChange, inputDeviceId, onInputDeviceChange, outputDeviceId, onOutputDeviceChange }: ControlledDialog & {
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  inputDeviceId: string;
  onInputDeviceChange: (id: string) => void;
  outputDeviceId: string;
  onOutputDeviceChange: (id: string) => void;
}) {
  const [name, setName] = useState(displayName);
  const [tab, setTab] = useState<"audio" | "profile">("audio");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [granted, setGranted] = useState(false);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const [saved, setSaved] = useState(false);
  const [outputSupported, setOutputSupported] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number>(0);
  const activeRef = useRef(false);
  const operationRef = useRef(0);

  const stopTest = useCallback(() => {
    operationRef.current += 1;
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    setTesting(false); setLevel(0);
  }, []);

  useEffect(() => {
    activeRef.current = open;
    if (open) {
      setName(displayName); setError(""); setSaved(false); setBusy(false);
      setOutputSupported("setSinkId" in HTMLMediaElement.prototype);
    } else { stopTest(); }
    return () => { activeRef.current = false; stopTest(); };
  }, [open, displayName, stopTest]);

  async function requestDevices() {
    const operation = ++operationRef.current;
    setBusy(true); setError("");
    let permissionStream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access needs HTTPS or localhost and a supported browser.");
      permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const available = await navigator.mediaDevices.enumerateDevices();
      if (activeRef.current && operationRef.current === operation) { setDevices(available); setGranted(true); }
    } catch (cause) { if (activeRef.current && operationRef.current === operation) setError(errorText(cause)); }
    finally { permissionStream?.getTracks().forEach((track) => track.stop()); if (activeRef.current && operationRef.current === operation) setBusy(false); }
  }

  async function toggleTest() {
    if (testing) { stopTest(); return; }
    const operation = ++operationRef.current;
    setError(""); setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone testing needs HTTPS or localhost and a supported browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: inputDeviceId && inputDeviceId !== "default" ? { exact: inputDeviceId } : undefined, echoCancellation: true, noiseSuppression: true } });
      if (!activeRef.current || operationRef.current !== operation) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const context = new AudioContext(); audioContextRef.current = context;
      if (context.state === "suspended") await context.resume();
      if (!activeRef.current || operationRef.current !== operation) {
        stream.getTracks().forEach((track) => track.stop());
        if (context.state !== "closed") await context.close().catch(() => {});
        return;
      }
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
      const available = await navigator.mediaDevices.enumerateDevices();
      if (activeRef.current && operationRef.current === operation) { setDevices(available); setGranted(true); }
    } catch (cause) {
      if (operationRef.current === operation) { stopTest(); if (activeRef.current) { setError(errorText(cause)); setBusy(false); } }
    }
    finally { if (activeRef.current && operationRef.current === operation) setBusy(false); }
  }

  const microphones = devices.filter((device) => device.kind === "audioinput");
  const speakers = devices.filter((device) => device.kind === "audiooutput");

  return <Dialog open={open} onOpenChange={onOpenChange} title="Settings" description="Manage your profile and audio devices." className="od-settings-dialog">
    <div className="od-tabs" role="tablist" aria-label="Settings sections"><button id="od-audio-tab" type="button" role="tab" aria-selected={tab === "audio"} aria-controls="od-audio-panel" className={tab === "audio" ? "od-tab-active" : ""} onClick={() => setTab("audio")}><Headphones size={16} />Voice & audio</button><button id="od-profile-tab" type="button" role="tab" aria-selected={tab === "profile"} aria-controls="od-profile-panel" className={tab === "profile" ? "od-tab-active" : ""} onClick={() => { stopTest(); setTab("profile"); }}><Users size={16} />Your profile</button></div>
    {tab === "audio" ? <div id="od-audio-panel" role="tabpanel" aria-labelledby="od-audio-tab" className="od-settings-panel">
      {!granted ? <div className="od-permission-card"><span className="od-permission-icon"><Mic size={22} /></span><strong>Audio device access</strong><p>Allow access to see your microphones and speakers. Your mic will turn off right after the check.</p><button type="button" className="od-secondary" onClick={requestDevices} disabled={busy}>{busy ? <LoaderCircle size={15} className="od-spin" /> : <Mic size={15} />}Enable device access</button></div> : null}
      <label className="od-label" htmlFor="od-input-device"><Mic size={14} />Microphone</label>
      <div className="od-select-wrap"><select id="od-input-device" className="od-select" value={inputDeviceId} disabled={!granted || testing} onChange={(event) => onInputDeviceChange(event.target.value)}><option value="default">System default microphone</option>{microphones.filter((device) => device.deviceId !== "default").map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}</select><ChevronDown size={16} /></div>
      <label className="od-label" htmlFor="od-output-device"><Volume2 size={14} />Speaker</label>
      <div className="od-select-wrap"><select id="od-output-device" className="od-select" value={outputDeviceId} disabled={!granted || !outputSupported} onChange={(event) => onOutputDeviceChange(event.target.value)}><option value="default">System default speaker</option>{speakers.filter((device) => device.deviceId !== "default").map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}</select><ChevronDown size={16} /></div>
      {!outputSupported ? <p className="od-inline-hint">This browser uses your system's default speaker.</p> : null}
      <div className="od-mic-test"><div><strong>Microphone test</strong><p>{testing ? "Speak to check your input level." : "Check your level before joining."}</p></div><button type="button" className={`od-secondary ${testing ? "od-testing" : ""}`} onClick={toggleTest} disabled={busy}>{busy ? <LoaderCircle size={15} className="od-spin" /> : <AudioLines size={15} />}{testing ? "Stop test" : "Test mic"}</button></div>
      <div className="od-meter" role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>{Array.from({ length: 32 }, (_, index) => <i className={testing && index / 32 < level ? "od-meter-lit" : ""} key={index} />)}</div>
      <p className="od-privacy-note"><ShieldCheck size={14} />Mic tests stay on this device. Nothing is recorded.</p>
    </div> : <form id="od-profile-panel" role="tabpanel" aria-labelledby="od-profile-tab" className="od-settings-panel od-form" onSubmit={(event) => { event.preventDefault(); if (name.trim().length < 2) { setError("Your name needs at least 2 characters."); return; } onDisplayNameChange(name.trim()); setSaved(true); setError(""); }}>
      <div className="od-profile-preview"><span className="od-profile-avatar">{(name.trim() || "You").slice(0, 2).toUpperCase()}</span><div><strong>{name.trim() || "Your name"}</strong><span><i className="od-live-dot" />Around for a good conversation</span></div></div>
      <label className="od-label" htmlFor="od-profile-name">Display name</label><input id="od-profile-name" className="od-input od-standalone-input" value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} maxLength={32} minLength={2} required autoComplete="nickname" />
      <p className="od-inline-hint">This is how you appear in the room and in chat. Your name updates the next time you join.</p>
      <button className="od-primary od-full" type="submit">{saved ? <Check size={17} /> : null}{saved ? "Changes saved" : "Save changes"}</button>
    </form>}
    {error ? <p className="od-error" role="alert">{error}</p> : null}
  </Dialog>;
}

export function HelpDialog({ open, onOpenChange }: ControlledDialog) {
  const shortcuts = [
    { icon: Mic, label: "Toggle microphone", keys: ["M"] },
    { icon: Headphones, label: "Toggle deafen", keys: ["D"] },
    { icon: Radio, label: "Open or close chat", keys: ["C"] },
    { icon: Monitor, label: "Start or stop screen sharing", keys: ["Shift", "S"] },
    { icon: ArrowRight, label: "Close a dialog", keys: ["Esc"] },
  ];
  return <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" description="Quick controls while you're in a room.">
    <div className="od-shortcuts">{shortcuts.map(({ icon: Icon, label, keys }) => <div className="od-shortcut" key={label}><span><Icon size={17} />{label}</span><span className="od-key-group">{keys.map((key) => <kbd key={key}>{key}</kbd>)}</span></div>)}</div>
    <Notice>Shortcuts work while you're in the room, and pause when you're typing or have a dialog open.</Notice>
  </Dialog>;
}
