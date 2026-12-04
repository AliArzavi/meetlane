"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Check, ChevronUp, CircleHelp, Copy, Hand, Headphones, HeadphoneOff, Info, Keyboard, Link2, LockKeyhole,
  Maximize2, MessageSquareText, Mic, MicOff, Minimize2, Monitor, MonitorUp, MoreVertical, PhoneOff, Pin, PinOff,
  Bookmark, Settings2, SignalLow, Smile, UserPlus, Users, Video, VideoOff, Volume2, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrbitRoom } from "@/lib/backend";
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
  handRaised: boolean; panel: CallPanel | null; unread: number; participantCount: number; savedCount: number;
  onMic: () => void; onCamera: () => void; onVideoSettings: () => void; onAudioSettings: () => void; onSound: () => void; onPresent: () => void; onHand: () => void; onReaction: (emoji: string) => void;
  onLeave: () => void; onPanel: (panel: CallPanel) => void; onSettings: () => void; onHelp: () => void; onSaved: () => void;
}) {
  const [trayOpen, setTrayOpen] = useState(false);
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

  return <footer className="control-bar">
    {trayOpen && <div className="reaction-tray" role="toolbar" aria-label="Send a reaction">{REACTION_EMOJIS.map((emoji) => <button key={emoji} aria-label={`Send ${emoji}`} onClick={() => props.onReaction(emoji)}>{emoji}</button>)}</div>}
    <div className="control-details"><span>{props.clock}</span><span className="control-divider" aria-hidden="true" /><span className="control-name">{props.meetingName}</span></div>
    <div className="control-center">
      <div className={cn("split-control", !props.microphoneEnabled && "is-off")}>
        <Tip label="Audio settings"><button className="split-caret" aria-label="Audio settings" onClick={props.onAudioSettings}><ChevronUp size={18} /></button></Tip>
        <Tip label={props.microphoneEnabled ? "Turn off microphone (M)" : "Turn on microphone (M)"}><button className="round-control" aria-pressed={!props.microphoneEnabled} aria-label={props.microphoneEnabled ? "Turn off microphone" : "Turn on microphone"} onClick={props.onMic}>{props.microphoneEnabled ? <Mic size={21} /> : <MicOff size={21} />}</button></Tip>
      </div>
      <div className={cn("split-control", !props.cameraEnabled && "is-off")}>
        <Tip label="Video settings"><button className="split-caret" aria-label="Video settings" onClick={props.onVideoSettings}><ChevronUp size={18} /></button></Tip>
        <Tip label={props.cameraEnabled ? "Turn off camera (E)" : "Turn on camera (E)"}><button className="round-control" aria-pressed={!props.cameraEnabled} aria-label={props.cameraEnabled ? "Turn off camera" : "Turn on camera"} onClick={props.onCamera}>{props.cameraEnabled ? <Video size={21} /> : <VideoOff size={21} />}</button></Tip>
      </div>
      <Tip label={soundOff ? "Turn on sound (D)" : "Turn off sound (D)"}><button className={cn("round-control", soundOff && "is-off")} aria-pressed={soundOff} aria-label={soundOff ? "Turn on sound" : "Turn off sound"} onClick={props.onSound}>{soundOff ? <HeadphoneOff size={21} /> : <Headphones size={21} />}</button></Tip>
      <Tip label="Send a reaction"><button className={cn("round-control", trayOpen && "is-active")} aria-pressed={trayOpen} aria-label="Send a reaction" onClick={() => setTrayOpen((open) => !open)}><Smile size={21} /></button></Tip>
      <Tip label={props.screenSharing ? "Stop presenting (Shift+S)" : "Present now (Shift+S)"}><button className={cn("round-control", props.screenSharing && "is-active")} aria-pressed={props.screenSharing} aria-label={props.screenSharing ? "Stop presenting" : "Present now"} onClick={props.onPresent}><MonitorUp size={21} /></button></Tip>
      <Tip label={props.handRaised ? "Lower hand (H)" : "Raise hand (H)"}><button className={cn("round-control", props.handRaised && "is-active")} aria-pressed={props.handRaised} aria-label={props.handRaised ? "Lower hand" : "Raise hand"} onClick={props.onHand}><Hand size={21} /></button></Tip>
      <div className="more-wrap">
        <Tip label="More options"><button className={cn("round-control", menuOpen && "is-pressed")} aria-label="More options" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><MoreVertical size={21} /></button></Tip>
        {menuOpen && <div className="call-menu" role="menu">
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("people"))}><Users size={19} />People<span className="menu-badge">{props.participantCount}</span></button>
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("chat"))}><MessageSquareText size={19} />In-call messages{props.unread > 0 && <span className="menu-badge">{props.unread}</span>}</button>
          <button role="menuitem" className="mobile-only" onClick={menu(() => props.onPanel("info"))}><Info size={19} />Meeting details</button>
          <button role="menuitem" onClick={menu(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else void document.documentElement.requestFullscreen?.().catch(() => {}); })}>{fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}{fullscreen ? "Exit full screen" : "Full screen"}</button>
          <button role="menuitem" onClick={menu(props.onSaved)}><Bookmark size={19} />Saved messages{props.savedCount > 0 && <span className="menu-badge">{props.savedCount}</span>}</button>
          <span className="menu-divider" />
          <button role="menuitem" onClick={menu(props.onSettings)}><Settings2 size={19} />Settings</button>
          <button role="menuitem" onClick={menu(props.onHelp)}><Keyboard size={19} />Keyboard shortcuts</button>
        </div>}
      </div>
      <Tip label="Leave call"><button className="leave-control" aria-label="Leave call" onClick={props.onLeave}><PhoneOff size={22} /></button></Tip>
    </div>
    <div className="control-side">
      <Tip label="Meeting details"><button className={cn("side-control", props.panel === "info" && "is-active")} aria-pressed={props.panel === "info"} aria-label="Meeting details" onClick={() => props.onPanel("info")}><Info size={22} /></button></Tip>
      <Tip label="Show everyone"><button className={cn("side-control", props.panel === "people" && "is-active")} aria-pressed={props.panel === "people"} aria-label="Show everyone" onClick={() => props.onPanel("people")}><Users size={22} /><span className="side-badge">{props.participantCount}</span></button></Tip>
      <Tip label="Chat with everyone (C)"><button className={cn("side-control", props.panel === "chat" && "is-active")} aria-pressed={props.panel === "chat"} aria-label="Chat with everyone" onClick={() => props.onPanel("chat")}><MessageSquareText size={22} />{props.unread > 0 && <span className="side-dot" aria-label={`${props.unread} unread`} />}</button></Tip>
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

function PersonRow({ person, levels }: { person: VoiceParticipant; levels: AudioLevelStore }) {
  const level = useAudioLevel(levels, person.id);
  const speaking = !person.isMuted && (level > 0.05 || person.isSpeaking);
  return <li className="person-row">
    <Avatar name={person.name} size={36} />
    <div className="person-copy"><strong>{person.name}{person.isLocal && <span> (You)</span>}</strong>{person.isLocal && <small>Meeting participant</small>}</div>
    {person.handRaised && <span className="person-hand" title="Hand raised"><Hand size={16} /></span>}
    <span className="person-mic">{person.isMuted ? <MicOff size={18} aria-label="Muted" /> : <SpeakingBars level={level} active={speaking} />}</span>
  </li>;
}

export function PeoplePanel({ participants, levels, onInvite }: { participants: VoiceParticipant[]; levels: AudioLevelStore; onInvite: () => void }) {
  const [query, setQuery] = useState("");
  const raised = participants.filter((person) => person.handRaised);
  const visible = participants.filter((person) => person.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="panel-body">
    <button className="pill-button primary panel-cta" onClick={onInvite}><UserPlus size={18} />Add people</button>
    <label className="panel-search"><span className="sr-only">Search for people</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search for people" /></label>
    {raised.length > 0 && <section className="people-group"><h3>Raised hands<span>{raised.length}</span></h3><ul>{raised.map((person) => <PersonRow key={person.id} person={person} levels={levels} />)}</ul></section>}
    <section className="people-group"><h3>In the meeting<span>{participants.length}</span></h3>
      <ul>{visible.map((person) => <PersonRow key={person.id} person={person} levels={levels} />)}</ul>
      {!visible.length && <p className="panel-empty">No one matches “{query.trim()}”.</p>}
    </section>
  </div>;
}

export function InfoPanel({ room, inviteUrl, preview }: { room: OrbitRoom; inviteUrl: string; preview: boolean }) {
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
