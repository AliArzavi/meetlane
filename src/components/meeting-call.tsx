"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Check, ChevronDown, ChevronUp, CircleHelp, Copy, Hand, Headphones, HeadphoneOff, Info, Keyboard, Link2, LockKeyhole,
  Maximize2, MessageSquareText, Mic, MicOff, Minimize2, Monitor, MonitorUp, MoreVertical, PhoneOff, Pin, PinOff,
  Bookmark, Crown, PictureInPicture2, DoorOpen, LoaderCircle, Settings2, ShieldCheck, SignalLow, Smile, UserMinus, UserPlus, Users, Video, VideoOff, Volume2, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { JoinRequest, OrbitRoom } from "@/lib/backend";
import type { ShortcutAction } from "@/lib/settings";
import {
  REACTION_EMOJIS, useAudioLevel, type AudioLevelStore, type VoiceParticipant, type VoiceReaction, type VoiceScreenTrack,
} from "@/hooks/use-voice-room";
import { SharedScreen } from "./shared-screen";
import { Avatar, Tip, avatarColor } from "./meeting-ui";

export type CallPanel = "chat" | "people" | "info";

/** Whether your own camera is shown mirrored, like a mirror (others always see you unmirrored). */
const MirrorContext = createContext(true);

/* ───────────────────────── Tiles ───────────────────────── */

function SpeakingBars({ level, active }: { level: number; active: boolean }) {
  const scale = (factor: number) => ({ transform: `scaleY(${active ? Math.min(1, 0.28 + level * factor) : 0.28})` });
  return <span className={cn("speaking-bars", active && "is-active")} aria-hidden="true"><i style={scale(0.9)} /><i style={scale(1.6)} /><i style={scale(1.1)} /></span>;
}

function ParticipantTile({ person, levels, pinned, compact, floating, onPin }: {
  person: VoiceParticipant; levels: AudioLevelStore; pinned: boolean; compact?: boolean; floating?: boolean; onPin: (id: string | null) => void;
}) {
  const level = useAudioLevel(levels, person.id);
  const speaking = !person.isMuted && (level > 0.05 || person.isSpeaking);
  const poor = person.connectionQuality === "poor" || person.connectionQuality === "lost";
  const mirror = useContext(MirrorContext) && person.isLocal;
  return <article className={cn("tile", person.video && "has-video", speaking && "is-speaking", person.handRaised && "has-hand", compact && "is-compact", floating && "is-floating")} style={{ "--level": speaking ? Math.max(level, 0.3) : 0, "--tile-accent": avatarColor(person.name) } as CSSProperties} aria-label={`${person.name}${person.isLocal ? " (you)" : ""}${person.isMuted ? ", muted" : ""}${person.handRaised ? ", hand raised" : ""}`}>
    {person.video ? <SharedScreen track={person.video.track} source={person.video.source} local={person.isLocal} label={`${person.isLocal ? "Your" : `${person.name}'s`} camera`} className={cn("tile-video", mirror && "is-mirrored")} /> : <div className="tile-avatar-wrap">
      <span className="tile-ring" aria-hidden="true" />
      <span className="tile-ring tile-ring-outer" aria-hidden="true" />
      <Avatar name={person.name} className="tile-avatar" />
    </div>}
    <span className="tile-status">{person.isMuted ? <span className="tile-muted" title="Microphone off"><MicOff size={compact || floating ? 14 : 17} /></span> : <SpeakingBars level={level} active={speaking} />}</span>
    {person.handRaised && <span className="tile-hand" title="Hand raised"><Hand size={compact ? 14 : 17} /></span>}
    <div className="tile-name">{poor && <SignalLow size={15} className="tile-signal" aria-label="Weak connection" />}<span>{person.isLocal ? "You" : person.name}</span></div>
    {!floating && <div className="tile-actions"><Tip label={pinned ? "Unpin" : `Pin ${person.isLocal ? "yourself" : person.name}`}><button aria-label={pinned ? "Unpin" : `Pin ${person.name}`} onClick={() => onPin(pinned ? null : person.id)}>{pinned ? <PinOff size={17} /> : <Pin size={17} />}</button></Tip></div>}
  </article>;
}

function PresentationTile({ screen, preview, onStop }: { screen: VoiceScreenTrack; preview: boolean; onStop: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [showSelf, setShowSelf] = useState(false);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void ref.current?.requestFullscreen?.().catch(() => {});
  };
  return <section ref={ref} className={cn("presentation", screen.isLocal && !showSelf && "is-self")} aria-label={screen.isLocal ? "Your presentation" : `${screen.name}'s presentation`}>
    <SharedScreen track={screen.track} source={screen.source} local={screen.isLocal} className="presentation-video" />
    {screen.isLocal && !showSelf && <div className="presenting-overlay"><div className="presenting-card">
      <span className="presenting-icon"><MonitorUp size={26} /></span>
      <strong>You’re presenting to everyone</strong>
      <div><button className="pill-button danger" onClick={onStop}>Stop presenting</button><button className="pill-button ghost" onClick={() => setShowSelf(true)}>Show preview</button></div>
    </div></div>}
    <div className="presentation-label"><Monitor size={15} /><span>{screen.isLocal ? "You (presenting)" : `${screen.name} (presenting)`}</span>{preview && <em>Local preview</em>}</div>
    <div className="presentation-actions">
      {screen.isLocal && showSelf && <Tip label="Hide your preview"><button aria-label="Hide your preview" onClick={() => setShowSelf(false)}><X size={19} /></button></Tip>}
      <Tip label={fullscreen ? "Exit full screen" : "Full screen"}><button aria-label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}</button></Tip>
    </div>
  </section>;
}

function ReactionLayer({ reactions }: { reactions: VoiceReaction[] }) {
  return <div className="reaction-layer" aria-live="polite">{reactions.map((reaction) => {
    let hash = 0;
    for (const char of reaction.id) hash = (hash * 17 + char.charCodeAt(0)) % 997;
    return <div key={reaction.id} className="reaction-bubble" style={{ "--drift": `${(hash % 60) - 10}px`, "--x": `${hash % 90}px` } as CSSProperties}>
      <span className="reaction-emoji">{reaction.emoji}</span><span className="reaction-name">{reaction.isLocal ? "You" : reaction.name}</span>
    </div>;
  })}</div>;
}

function gridShape(count: number) {
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
  return { cols, rows: Math.max(1, Math.ceil(count / cols)) };
}

export function CallStage({ participants, levels, screenTracks, preview, pinnedId, mirrorSelf, reactions, reconnecting, audioBlocked, onPin, onStopPresenting, onEnableAudio, overlay }: {
  participants: VoiceParticipant[]; levels: AudioLevelStore; screenTracks: VoiceScreenTrack[]; preview: boolean; pinnedId: string | null; mirrorSelf: boolean;
  reactions: VoiceReaction[]; reconnecting: boolean; audioBlocked: boolean;
  onPin: (id: string | null) => void; onStopPresenting: () => void; onEnableAudio: () => void; overlay?: ReactNode;
}) {
  const screen = screenTracks[0];
  const pinned = pinnedId ? participants.find((person) => person.id === pinnedId) : undefined;
  const local = participants.find((person) => person.isLocal);
  const remote = participants.filter((person) => !person.isLocal);
  const ordered = local ? [...remote, local] : remote;
  const spotlight = Boolean(screen || pinned);
  const pictureInPicture = !spotlight && remote.length === 1 && local;
  const gridPeople = pictureInPicture ? remote : ordered;
  const { cols, rows } = gridShape(gridPeople.length);
  const stripPeople = pinned ? ordered.filter((person) => person.id !== pinned.id) : ordered;

  return <MirrorContext.Provider value={mirrorSelf}><section className={cn("call-stage", spotlight && "is-spotlight")} aria-label="Meeting stage">
    {spotlight ? <>
      <div className="spotlight-main">
        {screen ? <PresentationTile key={screen.id} screen={screen} preview={preview} onStop={onStopPresenting} /> : pinned && <ParticipantTile person={pinned} levels={levels} pinned onPin={onPin} />}
      </div>
      {stripPeople.length > 0 && <div className="spotlight-strip">{stripPeople.slice(0, 6).map((person) => <ParticipantTile key={person.id} person={person} levels={levels} compact pinned={person.id === pinnedId} onPin={onPin} />)}
        {stripPeople.length > 6 && <div className="tile is-compact tile-more"><Users size={20} /><span>+{stripPeople.length - 6} more</span></div>}
      </div>}
    </> : <div className="tile-grid" style={{ "--cols": cols, "--rows": rows } as CSSProperties}>
      {gridPeople.map((person) => <ParticipantTile key={person.id} person={person} levels={levels} pinned={false} onPin={onPin} />)}
    </div>}
    {pictureInPicture && <ParticipantTile person={local} levels={levels} floating pinned={false} onPin={onPin} />}
    <ReactionLayer reactions={reactions} />
    {(reconnecting || audioBlocked) && <div className="stage-banner" role="status">
      {reconnecting ? <><span className="banner-spinner" />Reconnecting…</> : <><Volume2 size={17} />Your browser paused call audio.<button onClick={onEnableAudio}>Turn on sound</button></>}
    </div>}
    {overlay}
  </section></MirrorContext.Provider>;
}

/* ───────────────────────── Control bar ───────────────────────── */

export function ControlBar(props: {
  clock: string; meetingName: string; microphoneEnabled: boolean; cameraEnabled: boolean; deafened: boolean; audioBlocked: boolean; screenSharing: boolean;
  handRaised: boolean; panel: CallPanel | null; unread: number; participantCount: number; savedCount: number; waitingCount: number;
  trayOpen: boolean; onTray: () => void; hints: Partial<Record<ShortcutAction, string>>;
  onMic: () => void; onCamera: () => void; onVideoSettings: () => void; onAudioSettings: () => void; onSound: () => void; onPresent: () => void; onHand: () => void; onReaction: (emoji: string) => void;
  onLeave: () => void; onPanel: (panel: CallPanel) => void; onSettings: () => void; onHelp: () => void; onSaved: () => void;
  /** Desktop app only: the small always-on-top window. Undefined in the browser. */
  miniWindow?: boolean; onMiniWindow?: () => void;
  /** Chosen devices, and a way to switch them without leaving the call. */
  devices: { inputDeviceId: string; outputDeviceId: string; cameraDeviceId: string };
  onDeviceChange: (patch: Partial<{ inputDeviceId: string; outputDeviceId: string; cameraDeviceId: string }>) => void;
}) {
  const { trayOpen, hints } = props;
  const tip = (label: string, action: ShortcutAction) => hints[action] ? `${label} (${hints[action]})` : label;
  const [menuOpen, setMenuOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const soundOff = props.deafened || props.audioBlocked;

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest(".more-wrap")) setMenuOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [menuOpen]);

  const menu = (action: () => void) => () => { setMenuOpen(false); action(); };

  // Device panel above the buttons (like Meet): opened by the small arrows next to mic and camera.
  const [devicePanel, setDevicePanel] = useState<"audio" | "video" | null>(null);
  const [shownPanel, setShownPanel] = useState<"audio" | "video">("audio");
  useEffect(() => { if (devicePanel) setShownPanel(devicePanel); }, [devicePanel]);
  const [mediaDevices, setMediaDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (!devicePanel || !navigator.mediaDevices?.enumerateDevices) return;
    const refresh = () => { void navigator.mediaDevices.enumerateDevices().then(setMediaDevices).catch(() => {}); };
    refresh();
    navigator.mediaDevices.addEventListener?.("devicechange", refresh);
    const outside = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest(".control-dock")) setDevicePanel(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setDevicePanel(null); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      navigator.mediaDevices.removeEventListener?.("devicechange", refresh);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [devicePanel]);
  const outputSupported = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  const listOf = (kind: MediaDeviceKind) => mediaDevices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== "default");
  const devicePicker = (icon: ReactNode, label: string, kind: MediaDeviceKind, value: string, onChange: (id: string) => void, disabled = false) => {
    const list = listOf(kind);
    return <label className="dock-select" title={label}>
      {icon}<span className="sr-only">{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="default">{list.some((device) => device.label) ? `Default ${label.toLowerCase()}` : label}</option>
        {list.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>;
  };

  return <footer className="control-bar">
    {trayOpen && <div className="reaction-tray" role="toolbar" aria-label="Send a reaction">{REACTION_EMOJIS.map((emoji) => <button key={emoji} aria-label={`Send ${emoji}`} onClick={() => props.onReaction(emoji)}>{emoji}</button>)}</div>}
    <div className="control-details"><span>{props.clock}</span><span className="control-divider" aria-hidden="true" /><span className="control-name">{props.meetingName}</span></div>
    <div className={cn("control-dock", devicePanel && "has-devices")} data-panel={shownPanel}>
    <div className="dock-devices-wrap" aria-hidden={!devicePanel} inert={!devicePanel || undefined}>
    <div className="dock-devices" role="group" aria-label={shownPanel === "audio" ? "Audio devices" : "Camera"}>
      {shownPanel === "audio" ? <>
        {devicePicker(<Mic size={16} />, "Microphone", "audioinput", props.devices.inputDeviceId, (id) => props.onDeviceChange({ inputDeviceId: id }))}
        {devicePicker(<Volume2 size={16} />, "Speaker", "audiooutput", props.devices.outputDeviceId, (id) => props.onDeviceChange({ outputDeviceId: id }), !outputSupported)}
      </> : devicePicker(<Video size={16} />, "Camera", "videoinput", props.devices.cameraDeviceId, (id) => props.onDeviceChange({ cameraDeviceId: id }))}
      <Tip label={shownPanel === "audio" ? "Audio settings" : "Video settings"}><button className="dock-gear" aria-label={shownPanel === "audio" ? "Audio settings" : "Video settings"} onClick={() => { setDevicePanel(null); if (shownPanel === "audio") props.onAudioSettings(); else props.onVideoSettings(); }}><Settings2 size={18} /></button></Tip>
    </div>
    </div>
    <div className="control-center">
      <div className={cn("split-control", !props.microphoneEnabled && "is-off")}>
        <Tip label="Microphone and speaker"><button className={cn("split-caret", devicePanel === "audio" && "is-open")} aria-label="Choose microphone and speaker" aria-expanded={devicePanel === "audio"} onClick={() => setDevicePanel(devicePanel === "audio" ? null : "audio")}><ChevronUp size={18} /></button></Tip>
        <Tip label={tip(props.microphoneEnabled ? "Turn off microphone" : "Turn on microphone", "mic")}><button className="round-control" aria-pressed={!props.microphoneEnabled} aria-label={props.microphoneEnabled ? "Turn off microphone" : "Turn on microphone"} onClick={props.onMic}>{props.microphoneEnabled ? <Mic size={21} /> : <MicOff size={21} />}</button></Tip>
      </div>
      <div className={cn("split-control", !props.cameraEnabled && "is-off")}>
        <Tip label="Camera"><button className={cn("split-caret", devicePanel === "video" && "is-open")} aria-label="Choose camera" aria-expanded={devicePanel === "video"} onClick={() => setDevicePanel(devicePanel === "video" ? null : "video")}><ChevronUp size={18} /></button></Tip>
        <Tip label={tip(props.cameraEnabled ? "Turn off camera" : "Turn on camera", "camera")}><button className="round-control" aria-pressed={!props.cameraEnabled} aria-label={props.cameraEnabled ? "Turn off camera" : "Turn on camera"} onClick={props.onCamera}>{props.cameraEnabled ? <Video size={21} /> : <VideoOff size={21} />}</button></Tip>
      </div>
      <Tip label={tip(soundOff ? "Turn on sound" : "Turn off sound", "sound")}><button className={cn("round-control desktop-control", soundOff && "is-off")} aria-pressed={soundOff} aria-label={soundOff ? "Turn on sound" : "Turn off sound"} onClick={props.onSound}>{soundOff ? <HeadphoneOff size={21} /> : <Headphones size={21} />}</button></Tip>
      <Tip label={tip("Send a reaction", "reactions")}><button className={cn("round-control", trayOpen && "is-active")} aria-pressed={trayOpen} aria-label="Send a reaction" onClick={props.onTray}><Smile size={21} /></button></Tip>
      <Tip label={tip(props.screenSharing ? "Stop presenting" : "Present now", "present")}><button className={cn("round-control present-control", props.screenSharing && "is-active")} aria-pressed={props.screenSharing} aria-label={props.screenSharing ? "Stop presenting" : "Present now"} onClick={props.onPresent}><MonitorUp size={21} /></button></Tip>
      <Tip label={tip(props.handRaised ? "Lower hand" : "Raise hand", "hand")}><button className={cn("round-control", props.handRaised && "is-active")} aria-pressed={props.handRaised} aria-label={props.handRaised ? "Lower hand" : "Raise hand"} onClick={props.onHand}><Hand size={21} /></button></Tip>
      <div className="more-wrap">
        <Tip label="More options"><button className={cn("round-control", menuOpen && "is-pressed")} aria-label="More options" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><MoreVertical size={21} /></button></Tip>
        {menuOpen && <div className="call-menu" role="menu">
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("people"))}><Users size={19} />People<span className="menu-badge">{props.participantCount}</span></button>
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("chat"))}><MessageSquareText size={19} />In-call messages{props.unread > 0 && <span className="menu-badge">{props.unread}</span>}</button>
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("info"))}><Info size={19} />Meeting details</button>
          <button role="menuitem" className="mobile-only" onClick={menu(props.onSound)}>{soundOff ? <Headphones size={19} /> : <HeadphoneOff size={19} />}{soundOff ? "Turn on sound" : "Turn off sound"}</button>
          <span className="menu-divider mobile-only" />
          <button role="menuitem" onClick={menu(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else void document.documentElement.requestFullscreen?.().catch(() => {}); })}>{fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}{fullscreen ? "Exit full screen" : "Full screen"}</button>
          {props.miniWindow !== undefined && props.onMiniWindow && <button role="menuitem" onClick={menu(props.onMiniWindow)}><PictureInPicture2 size={19} />{props.miniWindow ? "Back to full window" : "Mini window (always on top)"}</button>}
          <button role="menuitem" onClick={menu(props.onSaved)}><Bookmark size={19} />Saved messages{props.savedCount > 0 && <span className="menu-badge">{props.savedCount}</span>}</button>
          <span className="menu-divider" />
          <button role="menuitem" onClick={menu(props.onSettings)}><Settings2 size={19} />Settings</button>
          <button role="menuitem" className="keyboard-only" onClick={menu(props.onHelp)}><Keyboard size={19} />Keyboard shortcuts</button>
        </div>}
      </div>
      <Tip label="Leave call"><button className="leave-control" aria-label="Leave call" onClick={props.onLeave}><PhoneOff size={20} /><span className="leave-label">Leave</span></button></Tip>
    </div>
    </div>
    <div className="control-side">
      <Tip label="Meeting details"><button className={cn("side-control", props.panel === "info" && "is-active")} aria-pressed={props.panel === "info"} aria-label="Meeting details" onClick={() => props.onPanel("info")}><Info size={22} /></button></Tip>
      <Tip label={tip("Show everyone", "people")}><button className={cn("side-control", props.panel === "people" && "is-active")} aria-pressed={props.panel === "people"} aria-label="Show everyone" onClick={() => props.onPanel("people")}><Users size={22} /><span className={cn("side-badge", props.waitingCount > 0 && "is-waiting")}>{props.waitingCount > 0 ? `+${props.waitingCount}` : props.participantCount}</span></button></Tip>
      <Tip label={tip("Chat with everyone", "chat")}><button className={cn("side-control", props.panel === "chat" && "is-active")} aria-pressed={props.panel === "chat"} aria-label="Chat with everyone" onClick={() => props.onPanel("chat")}><MessageSquareText size={22} />{props.unread > 0 && <span className="side-dot" aria-label={`${props.unread} unread`} />}</button></Tip>
    </div>
  </footer>;
}

/* ───────────────────────── Side panel ───────────────────────── */

export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <aside className="side-panel" aria-label={title}>
    <header className="side-panel-header"><h2>{title}</h2><Tip label="Close"><button className="icon-button" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><X size={21} /></button></Tip></header>
    {children}
  </aside>;
}

export interface HostTools {
  isHost: boolean;
  hostId?: string | null;
  waiting: JoinRequest[];
  onAdmit: (userId: string) => void;
  onDeny: (userId: string) => void;
  onAdmitAll: () => void;
  onMute: (person: VoiceParticipant) => void;
  onRemove: (person: VoiceParticipant) => void;
}

function PersonRow({ person, levels, host }: { person: VoiceParticipant; levels: AudioLevelStore; host?: HostTools }) {
  const level = useAudioLevel(levels, person.id);
  const speaking = !person.isMuted && (level > 0.05 || person.isSpeaking);
  const isHostPerson = host?.hostId === person.id;
  const canModerate = host?.isHost && !person.isLocal;
  return <li className="person-row">
    <Avatar name={person.name} size={36} />
    <div className="person-copy"><strong>{person.name}{person.isLocal && <span> (You)</span>}</strong>{isHostPerson ? <small className="person-host"><Crown size={12} />Meeting host</small> : person.isLocal && <small>Meeting participant</small>}</div>
    {person.handRaised && <span className="person-hand" title="Hand raised"><Hand size={16} /></span>}
    {canModerate && <span className="person-actions">
      {!person.isMuted && <Tip label={`Mute ${person.name}`}><button aria-label={`Mute ${person.name}`} onClick={() => host.onMute(person)}><MicOff size={17} /></button></Tip>}
      <Tip label={`Remove ${person.name} from the call`}><button className="danger" aria-label={`Remove ${person.name} from the call`} onClick={() => host.onRemove(person)}><UserMinus size={17} /></button></Tip>
    </span>}
    <span className="person-mic">{person.isMuted ? <MicOff size={18} aria-label="Muted" /> : <SpeakingBars level={level} active={speaking} />}</span>
  </li>;
}

export function PeoplePanel({ participants, levels, onInvite, host }: { participants: VoiceParticipant[]; levels: AudioLevelStore; onInvite: () => void; host?: HostTools }) {
  const [query, setQuery] = useState("");
  const raised = participants.filter((person) => person.handRaised);
  const visible = participants.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()));
  const waiting = host?.isHost ? host.waiting : [];
  return <div className="panel-body">
    <button className="pill-button primary panel-cta" onClick={onInvite}><UserPlus size={18} />Add people</button>
    <label className="panel-search"><span className="sr-only">Search for people</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search for people" /></label>
    {waiting.length > 0 && <section className="people-group waiting-group"><h3>Waiting to join<span>{waiting.length}</span></h3>
      <ul>{waiting.map((request) => <li className="person-row" key={request.userId}>
        <Avatar name={request.name} size={36} />
        <div className="person-copy"><strong>{request.name}</strong><small>Asking to join</small></div>
        <span className="waiting-actions"><button className="pill-button text" onClick={() => host!.onDeny(request.userId)}>Deny</button><button className="pill-button primary" onClick={() => host!.onAdmit(request.userId)}>Admit</button></span>
      </li>)}</ul>
      {waiting.length > 1 && <button className="pill-button text admit-all" onClick={host!.onAdmitAll}>Admit all</button>}
    </section>}
    {raised.length > 0 && <section className="people-group"><h3>Raised hands<span>{raised.length}</span></h3><ul>{raised.map((person) => <PersonRow key={person.id} person={person} levels={levels} host={host} />)}</ul></section>}
    <section className="people-group"><h3>In the meeting<span>{participants.length}</span></h3>
      <ul>{visible.map((person) => <PersonRow key={person.id} person={person} levels={levels} host={host} />)}</ul>
      {!visible.length && <p className="panel-empty">No one matches “{query.trim()}”.</p>}
    </section>
  </div>;
}

/** Meet-style card that pops up for the host when someone asks to join. */
export function AdmitCard({ requests, onAdmit, onDeny, onViewAll }: { requests: JoinRequest[]; onAdmit: (userId: string) => void; onDeny: (userId: string) => void; onViewAll: () => void }) {
  const first = requests[0];
  if (!first) return null;
  return <div className="admit-card" role="alertdialog" aria-label="Someone wants to join">
    <span className="admit-icon"><DoorOpen size={20} /></span>
    {requests.length === 1 ? <>
      <div className="admit-copy"><strong>Someone wants to join this call</strong><span><Avatar name={first.name} size={24} />{first.name}</span></div>
      <div className="admit-actions"><button className="pill-button text" onClick={() => onDeny(first.userId)}>Deny entry</button><button className="pill-button primary" onClick={() => onAdmit(first.userId)}>Admit</button></div>
    </> : <>
      <div className="admit-copy"><strong>{requests.length} people want to join this call</strong><span>{requests.slice(0, 3).map((request) => request.name).join(", ")}{requests.length > 3 ? "…" : ""}</span></div>
      <div className="admit-actions"><button className="pill-button primary" onClick={onViewAll}>View all</button></div>
    </>}
  </div>;
}

export function InfoPanel({ room, inviteUrl, preview, isHost, onToggleApproval }: { room: OrbitRoom; inviteUrl: string; preview: boolean; isHost: boolean; onToggleApproval: (value: boolean) => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2400); return () => clearTimeout(timer); }, [copied]);
  return <div className="panel-body">
    <h3 className="panel-subtitle">Joining info</h3>
    <p className="panel-link">{inviteUrl.replace(/^https?:\/\//, "")}</p>
    <button className="pill-button text" onClick={() => void navigator.clipboard.writeText(inviteUrl).then(() => setCopied(true)).catch(() => {})}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? "Copied" : "Copy joining info"}</button>
    <div className="panel-divider" />
    <h3 className="panel-subtitle">{room.name}</h3>
    {room.description && <p className="panel-text">{room.description}</p>}
    <p className="panel-meta">{room.isPrivate ? <LockKeyhole size={16} /> : <Link2 size={16} />}{room.isPrivate ? "Invite only — people need your link to join" : "Anyone with the meeting code can join"}</p>
    {preview && <p className="panel-meta"><CircleHelp size={16} />Local preview: this meeting stays in this browser.</p>}
    {!preview && <>
      <div className="panel-divider" />
      <h3 className="panel-subtitle host-title"><ShieldCheck size={17} />Host controls</h3>
      {isHost ? <button type="button" role="switch" aria-checked={Boolean(room.requireApproval)} className="host-toggle" onClick={() => onToggleApproval(!room.requireApproval)}>
        <span><strong>Ask to join</strong><small>People must be admitted by you before they enter the call.</small></span>
        <span className={cn("mini-switch", room.requireApproval && "is-on")} aria-hidden="true" />
      </button> : <p className="panel-meta">{room.requireApproval ? <><LockKeyhole size={16} />The host admits each person before they join.</> : <><Users size={16} />Anyone in this meeting can join the call.</>}</p>}
      {isHost && <p className="panel-meta"><Crown size={16} />You’re the host. You can admit, mute and remove people from the People panel.</p>}
    </>}
  </div>;
}

export function MeetingReadyCard({ inviteUrl, onInvite, onClose }: { inviteUrl: string; onInvite: () => void; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return <div className="ready-card" role="dialog" aria-label="Your meeting’s ready">
    <header><h2>Your meeting’s ready</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></header>
    <button className="pill-button primary" onClick={onInvite}><UserPlus size={18} />Add others</button>
    <p>Or share this meeting link with others you want in the meeting</p>
    <div className="ready-link"><span>{inviteUrl.replace(/^https?:\/\//, "")}</span><Tip label={copied ? "Copied" : "Copy joining info"}><button className="icon-button" aria-label="Copy joining info" onClick={() => void navigator.clipboard.writeText(inviteUrl).then(() => setCopied(true)).catch(() => {})}>{copied ? <Check size={19} /> : <Copy size={19} />}</button></Tip></div>
  </div>;
}
