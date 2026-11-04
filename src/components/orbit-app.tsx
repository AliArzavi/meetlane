"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight, Bookmark, Check, ChevronDown, CircleHelp, Headphones,
  HeadphoneOff, LayoutGrid, Link2, LoaderCircle, LockKeyhole, Maximize2,
  MessageCircle, Mic, MicOff, Monitor, MonitorUp, MoreHorizontal, Orbit,
  Plus, Search, Send, Settings2, Users, Volume2, X, PhoneOff,
} from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import {
  acceptInvite, createRoom, ensureSession, getLivekitToken, isBackendConfigured,
  joinRoom, listRooms, loadMessages, sendMessage, subscribeMessages,
  type ChatMessage, type OrbitRoom,
} from "@/lib/backend";
import { useVoiceRoom } from "@/hooks/use-voice-room";
import { SharedScreen } from "@/components/shared-screen";
import { CreateRoomDialog, HelpDialog, InviteDialog, PrejoinDialog, SettingsDialog } from "./orbit-dialogs";
import { Dialog } from "./ui/dialog";

type Toast = { id: number; text: string; type: "success" | "error" };
type StoredProfile = { name?: string; input?: string; output?: string };

const EMPTY_ROOM: OrbitRoom = { id: "", name: "Your meetings", description: "Create a meeting to start a conversation.", category: "voice", isPrivate: false };
const LEGACY_DEMO_ROOM_IDS = new Set(["preview-lounge", "preview-studio", "preview-focus", "preview-afterhours"]);

function storedRooms(value: unknown): OrbitRoom[] {
  return Array.isArray(value) ? value.filter((room): room is OrbitRoom => room && typeof room.id === "string" && !LEGACY_DEMO_ROOM_IDS.has(room.id) && !room.id.startsWith("sample-")) : [];
}
function storedMessages(value: unknown): ChatMessage[] {
  // Remove only generated sample identities; keep messages written by people,
  // including messages they saved from an old local starter room.
  return Array.isArray(value) ? value.filter((message): message is ChatMessage => message && typeof message.id === "string" && !message.id.startsWith("sample-") && typeof message.userId === "string" && !message.userId.startsWith("sample-")) : [];
}

function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  return <Tooltip.Root delayDuration={300}><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal><Tooltip.Content className="tooltip" sideOffset={8}>{label}<Tooltip.Arrow className="tooltip-arrow" /></Tooltip.Content></Tooltip.Portal></Tooltip.Root>;
}
function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = (name.trim() || "Guest").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <span className={cn("avatar", className)} aria-label={name} style={{ alignItems: "center", justifyContent: "center", fontSize: className === "meeting-avatar" ? "30px" : "12px" }}><span aria-hidden="true">{initials}</span></span>;
}
function Wave({ active = false, level = 0 }: { active?: boolean; level?: number }) {
  return <span className={cn("wave", active && "is-active")} aria-hidden="true">{[0.3, 0.6, 1, 0.45, 0.8].map((v, i) => <i key={i} style={{ height: `${active ? 5 + v * 12 : 4 + v * level * 14}px`, animationDelay: `${i * -0.17}s` }} />)}</span>;
}
function readStorage<T,>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function errorText(error: unknown) { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }
function ChatTime({ date }: { date: string }) {
  return <time dateTime={date}>{new Date(date).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })}</time>;
}

export function OrbitApp() {
  const [preview, setPreview] = useState(true);
  const [voiceConfigured, setVoiceConfigured] = useState(false);
  const [ready, setReady] = useState(false);
  const [rooms, setRooms] = useState<OrbitRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<OrbitRoom>(EMPTY_ROOM);
  const [displayName, setDisplayName] = useState("Guest");
  const [inputDeviceId, setInputDeviceId] = useState("default");
  const [outputDeviceId, setOutputDeviceId] = useState("default");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [dialog, setDialog] = useState<"create" | "invite" | "settings" | "prejoin" | "help" | "search" | "saved" | "explore" | "people" | null>(null);
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState<ChatMessage[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [compact, setCompact] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [screenFocus, setScreenFocus] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const initialized = useRef(false);
  const roomLoadGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const activeRoomIdRef = useRef(activeRoom.id);
  activeRoomIdRef.current = activeRoom.id;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const notify = useCallback((text: string, type: Toast["type"] = "success") => setToast({ id: Date.now(), text, type }), []);
  const tokenProvider = useCallback(() => getLivekitToken(activeRoom.id), [activeRoom.id]);
  const voice = useVoiceRoom({ preview, roomId: activeRoom.id, displayName, getToken: tokenProvider });
  const connected = voice.connectionState === "connected" || voice.connectionState === "reconnecting";
  const connecting = voice.connectionState === "connecting";
  const voiceAvailable = preview || voiceConfigured;

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const profile = readStorage<StoredProfile | null>("orbit.profile", {}) || {};
    const name = typeof profile.name === "string" ? profile.name.trim() : "";
    const restoredName = name && name !== "Alex Morgan" ? name : "Guest";
    if (window.innerWidth <= 1050) setChatOpen(false);
    setDisplayName(restoredName);
    if (profile.input) setInputDeviceId(profile.input);
    if (profile.output) setOutputDeviceId(profile.output);
    const savedMessages = storedMessages(readStorage<unknown>("orbit.saved", []));
    setSaved(savedMessages);
    const custom = storedRooms(readStorage<unknown>("orbit.rooms", []));
    try {
      localStorage.setItem("orbit.saved", JSON.stringify(savedMessages));
      localStorage.setItem("orbit.rooms", JSON.stringify(custom));
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.startsWith("orbit.messages.")) {
          localStorage.setItem(key, JSON.stringify(storedMessages(readStorage<unknown>(key, []))));
        }
      }
    } catch { /* Reading and using real local records still works without writes. */ }
    const useLocalRooms = () => {
      const url = new URL(window.location.href);
      const invite = url.searchParams.get("invite");
      const requested = url.searchParams.get("room");
      const selected = custom.find((room) => invite ? room.inviteCode === invite : room.id === requested);
      setRooms(custom);
      setActiveRoom(selected || custom[0] || EMPTY_ROOM);
      setMessages([]);
    };
    const init = async () => {
      if (!isBackendConfigured) { useLocalRooms(); setReady(true); return; }
      setInitializing(true);
      try {
        // Voice is optional: a missing token server must not disable rooms or chat.
        const voiceReady = fetch("/api/livekit", { cache: "no-store" })
          .then(async (response) => response.ok && (await response.json() as { livekitConfigured?: boolean }).livekitConfigured === true)
          .catch(() => false);
        void voiceReady.then(setVoiceConfigured);
        await ensureSession(restoredName);
        const available = await listRooms();
        const url = new URL(window.location.href);
        const invite = url.searchParams.get("invite");
        let selected: OrbitRoom;
        let liveRooms = available;
        if (invite) {
          const invited = await acceptInvite(invite);
          liveRooms = available.some((r) => r.id === invited.id) ? available : [...available, invited];
          selected = invited;
        } else if (available.length) {
          const requested = url.searchParams.get("room");
          selected = available.find((r) => r.id === requested) || available[0];
        } else {
          selected = EMPTY_ROOM;
        }
        setRooms(liveRooms);
        setActiveRoom(selected);
        setMessages([]);
        setPreview(false);
      } catch (error) { useLocalRooms(); notify(`${errorText(error)} You can still use local rooms.`, "error"); }
      finally { setReady(true); setInitializing(false); }
    };
    void init();
  }, [notify]);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem("orbit.profile", JSON.stringify({ name: displayName, input: inputDeviceId, output: outputDeviceId })); } catch { /* storage may be unavailable */ }
  }, [ready, displayName, inputDeviceId, outputDeviceId]);

  useEffect(() => {
    if (!ready) return;
    const generation = ++roomLoadGeneration.current;
    if (preview) {
      setMessages(activeRoom.id ? storedMessages(readStorage<unknown>(`orbit.messages.${activeRoom.id}`, [])) : []);
      return;
    }
    setMessages([]);
    if (!activeRoom.id) return;
    let cancelled = false;
    let stop = () => {};
    void (async () => {
      try {
        await joinRoom(activeRoom);
        if (cancelled) return;
        const refreshHistory = () => {
          void loadMessages(activeRoom.id).then((history) => {
            if (!cancelled && roomLoadGeneration.current === generation) setMessages((current) => [...new Map([...history, ...current].map((m) => [m.id, m])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
          }).catch((error: unknown) => { if (!cancelled) notify(errorText(error), "error"); });
        };
        stop = subscribeMessages(activeRoom.id, (message) => {
          if (!cancelled) setMessages((current) => current.some((m) => m.id === message.id) ? current : [...current, message]);
        }, refreshHistory);
        refreshHistory();
      } catch (error) { if (!cancelled) notify(errorText(error), "error"); }
    })();
    return () => { cancelled = true; stop(); };
  }, [activeRoom.id, preview, ready, notify]); // room metadata changes do not reload the conversation

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length, chatOpen]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 4500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (!connected) { setElapsed(0); return; } const timer = setInterval(() => setElapsed((value) => value + 1), 1000); return () => clearInterval(timer); }, [connected]);
  useEffect(() => { if (voice.error) notify(voice.error, "error"); }, [voice.error, notify]);
  useEffect(() => {
    if (!emojiOpen) return;
    const outside = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest(".more-wrap")) setEmojiOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setEmojiOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [emojiOpen]);
  useEffect(() => {
    if (!activeRoom.id) { setInviteUrl(""); return; }
    const url = new URL(window.location.href);
    url.search = "";
    if (activeRoom.isPrivate && activeRoom.inviteCode) url.searchParams.set("invite", activeRoom.inviteCode);
    else url.searchParams.set("room", activeRoom.id);
    setInviteUrl(url.toString());
  }, [activeRoom]);

  const runVoice = useCallback(async (action: () => Promise<void>) => { try { await action(); } catch (error) { notify(errorText(error), "error"); } }, [notify]);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setDialog("search"); return; }
      if (target.closest("input,textarea,select,[contenteditable=true]") || dialog || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.toLowerCase() === "m" && connected) { event.preventDefault(); void runVoice(voice.toggleMicrophone); }
      if (event.key.toLowerCase() === "d" && connected) { event.preventDefault(); voice.toggleDeafen(); }
      if (event.key.toLowerCase() === "c") { event.preventDefault(); setChatOpen((open) => !open); }
      if (event.shiftKey && event.key.toLowerCase() === "s" && connected) { event.preventDefault(); void runVoice(voice.toggleScreenShare); }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [connected, dialog, runVoice, voice.toggleMicrophone, voice.toggleDeafen, voice.toggleScreenShare]);

  useEffect(() => {
    if (!preview) return;
    const sync = (event: StorageEvent) => {
      if (event.key === `orbit.messages.${activeRoom.id}` && event.newValue) {
        try {
          const incoming = storedMessages(JSON.parse(event.newValue));
          setMessages((current) => [...new Map([...storedMessages(current), ...incoming].map((m) => [m.id, m])).values()].sort((a,b) => a.createdAt.localeCompare(b.createdAt)));
        } catch { /* ignore malformed storage */ }
      }
      if (event.key === "orbit.rooms" && event.newValue) {
        try {
          const incoming = storedRooms(JSON.parse(event.newValue));
          setRooms(incoming);
          setActiveRoom((current) => current.id ? current : incoming[0] || EMPTY_ROOM);
        } catch { /* ignore malformed storage */ }
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [preview, activeRoom.id]);

  async function selectRoom(room: OrbitRoom) {
    if (room.id === activeRoom.id) return;
    const generation = ++selectionGeneration.current;
    if (connected || connecting) await voice.disconnect();
    if (generation !== selectionGeneration.current) return;
    activeRoomIdRef.current = room.id;
    setActiveRoom(room);
    setDraft("");
    setScreenFocus(false);
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("room", room.id);
    window.history.replaceState({}, "", url);
  }

  async function handleCreate(input: { name: string; description: string; category: OrbitRoom["category"]; isPrivate: boolean }) {
    if (!ready) throw new Error("Wait for your meetings to finish loading.");
    let room: OrbitRoom;
    if (preview) {
      room = { id: `preview-${crypto.randomUUID()}`, name: input.name.trim(), description: input.description.trim(), category: input.category, isPrivate: input.isPrivate, inviteCode: input.isPrivate ? crypto.randomUUID() : undefined };
      const custom = [...new Map([...storedRooms(readStorage<unknown>("orbit.rooms", [])), ...rooms, room].map((r) => [r.id, r])).values()];
      localStorage.setItem("orbit.rooms", JSON.stringify(custom));
    } else { await ensureSession(displayName); room = await createRoom(input); }
    setRooms((current) => [...current, room]);
    await selectRoom(room);
    notify(`“${room.name}” is ready. Make yourself at home.`);
  }

  async function handleSend(event?: FormEvent) {
    event?.preventDefault();
    const body = draft.trim();
    if (!ready || !body || sending || !activeRoom.id) return;
    const destination = activeRoom.id;
    const sentDraft = draft;
    setSending(true);
    try {
      let message: ChatMessage;
      if (preview) {
        message = { id: crypto.randomUUID(), roomId: destination, userId: "local-user", author: displayName, body, createdAt: new Date().toISOString() };
      } else { await ensureSession(displayName); message = await sendMessage(destination, body, displayName); }
      if (preview) {
        const stored = storedMessages(readStorage<unknown>(`orbit.messages.${destination}`, []));
        const current = destination === activeRoomIdRef.current ? messagesRef.current : [];
        const updated = [...new Map([...stored, ...current, message].map((m) => [m.id, m])).values()].sort((a,b) => a.createdAt.localeCompare(b.createdAt));
        localStorage.setItem(`orbit.messages.${destination}`, JSON.stringify(updated));
        if (destination === activeRoomIdRef.current) setMessages(updated);
      } else if (destination === activeRoomIdRef.current) {
        setMessages((current) => current.some((m) => m.id === message.id) ? current : [...current, message]);
      }
      if (destination === activeRoomIdRef.current) setDraft((current) => current === sentDraft ? "" : current);
    } catch (error) { notify(errorText(error), "error"); }
    finally { setSending(false); textarea.current?.focus(); }
  }

  function toggleSaved(message: ChatMessage) {
    const exists = saved.some((m) => m.id === message.id);
    const next = exists ? saved.filter((m) => m.id !== message.id) : [...saved, message];
    setSaved(next);
    try { localStorage.setItem("orbit.saved", JSON.stringify(next)); } catch { /* session still works */ }
    notify(exists ? "Message removed from saved." : "A good thought, saved for later.");
  }

  async function handleJoin(options: { microphoneEnabled: boolean; deviceId?: string; displayName?: string }) {
    if (!voiceAvailable) throw new Error("Voice calls are not available yet. You can still use room chat and invitations.");
    if (!activeRoom.id) { setDialog("create"); return; }
    const generation = selectionGeneration.current;
    const name = options.displayName || displayName;
    if (!preview) { await ensureSession(name); await joinRoom(activeRoom); }
    if (generation !== selectionGeneration.current) return;
    await voice.connect({ ...options, deviceId: options.deviceId || inputDeviceId });
    if (generation !== selectionGeneration.current) return;
    if (options.deviceId) setInputDeviceId(options.deviceId);
    if (outputDeviceId !== "default") await runVoice(() => voice.setOutputDevice(outputDeviceId));
    notify(preview ? "You’re in the local preview. Your mic stays on this device." : "You’re in. Let the conversation flow.");
  }

  const filteredRooms = rooms.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(search.toLowerCase()));
  const filteredMessages = messages.filter((m) => search.trim() && `${m.author} ${m.body}`.toLowerCase().includes(search.toLowerCase()));
  const elapsedLabel = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const local = voice.participants.find((p) => p.isLocal);
  const remote = voice.participants.filter((p) => !p.isLocal);
  const openJoin = () => { if (ready) { if (!activeRoom.id) setDialog("create"); else if (voiceAvailable) setDialog("prejoin"); } };

  return <Tooltip.Provider><div className={cn("meet-app", chatOpen && "has-chat")}>
    <a className="skip-link" href="#meeting-stage">Skip to meeting</a>
    <header className="meet-header">
      <div className="meet-brand"><Orbit size={26} strokeWidth={1.8} /><span>orbit</span><span className="brand-divider" /><button className="meeting-switcher" onClick={() => setDialog("explore")}>{ready ? activeRoom.name : "Loading meetings…"}<ChevronDown size={14} /></button></div>
      <div className="meet-header-actions"><span className="preview-pill"><i />{!ready ? "Connecting" : preview ? "Local" : "Live"}</span><Tip label="Preferences"><button className="icon-button" aria-label="Open preferences" onClick={() => setDialog("settings")}><Settings2 size={19} /></button></Tip><button className="header-avatar" aria-label="Your profile" onClick={() => setDialog("settings")}><Avatar name={displayName} /></button></div>
    </header>
    <main className="meet-main" id="meeting-stage">
      <section className={cn("meeting-canvas", compact && "is-compact", voice.screenTracks.length > 0 && "has-screen")}>
        {voice.screenTracks.length > 0 && <div className={cn("screen-stage", screenFocus && "is-focused")}><div className="screen-header"><span><Monitor size={15} /><strong>{voice.screenTracks[0].isLocal ? "You’re presenting" : voice.screenTracks[0].name + " is presenting"}</strong>{preview && <span className="screen-local">Local preview</span>}</span><button className="icon-button" aria-label={screenFocus ? "Exit focused view" : "Focus shared screen"} onClick={() => setScreenFocus((value) => !value)}><Maximize2 size={17} /></button></div><SharedScreen track={voice.screenTracks[0].track} local={voice.screenTracks[0].isLocal} className="shared-screen-video" /></div>}
        {!activeRoom.id && <div className="dialog-empty-art" role="status"><Orbit size={36} /><h1>{ready ? "No meetings yet" : "Loading your meetings…"}</h1><p>{ready ? "Create a meeting, or open an invitation to join one." : "Your rooms and messages will appear here."}</p>{ready && <button className="join-button" style={{ margin: "20px auto 0" }} onClick={() => setDialog("create")}><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Plus size={17} />Create a meeting</span></button>}</div>}
        {activeRoom.id && !(screenFocus && voice.screenTracks.length) && <div className={cn("meeting-grid", remote.length === 0 && "single-participant", remote.length === 1 && "two-participants")}>
          {remote.map((person) => <article key={person.id} className={cn("meeting-tile", person.isSpeaking && "is-speaking")}><span className="tile-mic" aria-label={person.isMuted ? "Microphone off" : "Microphone on"}>{person.isMuted ? <MicOff size={16} /> : person.isSpeaking ? <Wave active /> : <Mic size={16} />}</span><span className="initial-avatar">{person.name.slice(0,2).toUpperCase()}</span><div className="tile-footer"><strong>{person.name}</strong></div></article>)}
          <article className={cn("meeting-tile", "your-tile", local?.isSpeaking && "is-speaking", !connected && "not-joined")}><span className="tile-mic" aria-label={voice.microphoneEnabled ? "Your microphone is on" : "Your microphone is off"}>{voice.microphoneEnabled ? <Mic size={16} /> : <MicOff size={16} />}</span><Avatar name={displayName} className="meeting-avatar" /><div className="tile-footer"><strong>{displayName}<span className="you-tag">(You)</span></strong><span>{connected ? preview ? "On this device" : "" : "Not joined"}</span></div></article>
        </div>}
        {ready && preview && <div className="preview-caption">Local rooms · Your microphone and screen stay on this device.</div>}
        {activeRoom.id && !preview && !voiceConfigured && <div className="preview-caption">Room chat is live · Voice calls are not available yet.</div>}
      </section>
      {chatOpen && <aside className="chat-panel" aria-label="Meeting chat"><header className="chat-header"><strong>Room messages</strong><button className="icon-button" aria-label="Close chat" onClick={() => setChatOpen(false)}><X size={20} /></button></header><div className="chat-notice">{!activeRoom.id ? "Choose or create a meeting to send messages." : preview ? "Local messages are saved in this browser only." : "Messages are visible to members of this meeting."}</div><div className="messages-scroll" role="log" aria-label="Messages" aria-live="polite">
        {messages.map((message) => { const isSaved = saved.some((m) => m.id === message.id); return <article className="chat-message" key={message.id}><div className="message-meta"><strong>{message.author}</strong><ChatTime date={message.createdAt} /><button className={cn("save-message", isSaved && "is-saved")} aria-label={isSaved ? "Unsave message" : "Save message"} onClick={() => toggleSaved(message)}><Bookmark size={13} fill={isSaved ? "currentColor" : "none"} /></button></div><p dir="auto">{message.body}</p></article>; })}
        {!messages.length && <div className="chat-empty"><MessageCircle size={24} /><p>{activeRoom.id ? "No messages yet. Say hello." : "No meeting selected."}</p></div>}<div ref={chatEnd} /></div>
        <form className="chat-composer-wrap" onSubmit={(event) => void handleSend(event)}><div className="chat-composer"><textarea ref={textarea} value={draft} dir="auto" onChange={(event) => setDraft(event.target.value)} placeholder="Send a message" maxLength={2000} aria-label="Message" rows={1} disabled={!ready || !activeRoom.id} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void handleSend(); } }} /><button className="send-button" type="submit" disabled={!ready || !activeRoom.id || !draft.trim() || sending} aria-label="Send message">{sending ? <LoaderCircle size={18} className="spin" /> : <Send size={18} />}</button></div><span className="composer-hint">{draft.length > 1800 ? draft.length + "/2000 characters" : "Enter to send · Shift + Enter for a new line"}</span></form>
      </aside>}
    </main>
    <footer className="meeting-footer">
      <div className="meeting-details"><span className="meeting-time">{connected ? elapsedLabel : "Orbit"}</span><span className="details-divider" /><button disabled={!activeRoom.id} onClick={() => setDialog("invite")}>{activeRoom.name}</button>{connected && <span className="connected-dot" />}</div>
      <div className="meeting-controls">
        <Tip label={!activeRoom.id ? "Choose a meeting first" : !voiceAvailable ? "Voice calls are not available yet" : connected ? voice.microphoneEnabled ? "Turn off microphone · M" : "Turn on microphone · M" : "Microphone settings"}><button className={cn("media-button", connected && !voice.microphoneEnabled && "is-off")} disabled={!ready || !activeRoom.id || !voiceAvailable} aria-label={connected ? voice.microphoneEnabled ? "Mute microphone" : "Unmute microphone" : "Microphone settings"} onClick={() => connected ? void runVoice(voice.toggleMicrophone) : setDialog("settings")}>{voice.microphoneEnabled || !connected ? <Mic size={21} /> : <MicOff size={21} />}</button></Tip>
        <Tip label={voice.deafened ? "Turn on sound · D" : "Turn off sound · D"}><button className={cn("media-button", voice.deafened && "is-off")} disabled={!connected} aria-label={voice.deafened ? "Undeafen" : "Deafen"} onClick={voice.toggleDeafen}>{voice.deafened ? <HeadphoneOff size={21} /> : <Headphones size={21} />}</button></Tip>
        <Tip label={connected ? voice.screenSharing ? "Stop presenting · Shift S" : "Present your screen · Shift S" : "Join to present your screen"}><button className={cn("media-button", voice.screenSharing && "is-active")} disabled={!connected} aria-label={voice.screenSharing ? "Stop screen sharing" : "Share your screen"} onClick={() => void runVoice(voice.toggleScreenShare)}><MonitorUp size={21} /></button></Tip>
        <div className="more-wrap"><Tip label="More options"><button className="media-button more-button" aria-label="More options" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((value) => !value)}><MoreHorizontal size={22} /></button></Tip>{emojiOpen && <div className="meeting-menu"><button onClick={() => { setEmojiOpen(false); setCompact((value) => !value); }}><LayoutGrid size={16} />{compact ? "Comfortable layout" : "Compact layout"}</button><button onClick={() => { setEmojiOpen(false); setDialog("settings"); }}><Settings2 size={16} />Audio & profile</button><button onClick={() => { setEmojiOpen(false); setDialog("saved"); }}><Bookmark size={16} />Saved messages{saved.length > 0 && <span>{saved.length}</span>}</button><button onClick={() => { setEmojiOpen(false); setDialog("create"); }}><Plus size={16} />New meeting</button><button onClick={() => { setEmojiOpen(false); setDialog("search"); }}><Search size={16} />Search meetings</button><button onClick={() => { setEmojiOpen(false); setDialog("help"); }}><CircleHelp size={16} />Keyboard shortcuts</button></div>}</div>
        {connected ? <Tip label="Leave meeting"><button className="end-call-button" aria-label="Leave voice" onClick={() => void voice.disconnect()}><PhoneOff size={23} /></button></Tip> : <button className="join-button" disabled={!ready || connecting || initializing || Boolean(activeRoom.id) && !voiceAvailable} onClick={openJoin}>{connecting ? <LoaderCircle size={17} className="spin" /> : <span>{!activeRoom.id ? "Create meeting" : voiceAvailable ? "Join now" : "Voice unavailable"}</span>}</button>}
      </div>
      <div className="meeting-utilities"><Tip label="Invite people"><button className="utility-button" disabled={!activeRoom.id} aria-label="Invite friends" onClick={() => setDialog("invite")}><Link2 size={21} /></button></Tip><Tip label="Participants"><button className="utility-button participants-button" disabled={!activeRoom.id} aria-label="View participants" onClick={() => setDialog("people")}><Users size={21} /><span>{voice.participants.length}</span></button></Tip><Tip label={chatOpen ? "Close chat · C" : "Chat with everyone · C"}><button className={cn("utility-button", chatOpen && "is-active")} aria-label={chatOpen ? "Hide chat" : "Show chat"} onClick={() => setChatOpen((value) => !value)}><MessageCircle size={21} />{!chatOpen && messages.length > 0 && <i />}</button></Tip></div>
    </footer>
    <CreateRoomDialog open={dialog === "create"} onOpenChange={(open) => !open && setDialog(null)} onCreate={handleCreate} />
    <InviteDialog open={dialog === "invite" && Boolean(activeRoom.id)} onOpenChange={(open) => !open && setDialog(null)} inviteUrl={inviteUrl} roomName={activeRoom.name} preview={preview} />
    <SettingsDialog open={dialog === "settings"} onOpenChange={(open) => !open && setDialog(null)} displayName={displayName} onDisplayNameChange={setDisplayName} inputDeviceId={inputDeviceId} onInputDeviceChange={(id) => { setInputDeviceId(id); if (connected) void runVoice(() => voice.setInputDevice(id)); }} outputDeviceId={outputDeviceId} onOutputDeviceChange={(id) => { setOutputDeviceId(id); if (connected) void runVoice(() => voice.setOutputDevice(id)); }} />
    <PrejoinDialog open={dialog === "prejoin"} onOpenChange={(open) => !open && setDialog(null)} roomName={activeRoom.name} displayName={displayName} onDisplayNameChange={setDisplayName} onJoin={handleJoin} preview={preview} />
    <HelpDialog open={dialog === "help"} onOpenChange={(open) => !open && setDialog(null)} />
    <Dialog open={dialog === "people"} onOpenChange={(open) => !open && setDialog(null)} title="Participants" description={voice.participants.length + " connected to voice"}><div className="people-list">{voice.participants.map((person) => <div key={person.id}><Avatar name={person.name} /><strong>{person.name}{person.isLocal && " (You)"}</strong>{person.isMuted ? <MicOff size={16} /> : <Mic size={16} />}</div>)}{!voice.participants.length && <p className="empty-dialog">No one is connected to voice.</p>}</div></Dialog>
    <Dialog open={dialog === "search"} onOpenChange={(open) => !open && setDialog(null)} title="Search" description="Find a meeting or a message."><div className="global-search"><Search size={19} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search meetings and messages" aria-label="Search rooms and messages" /></div><div className="search-results"><span className="results-label">MEETINGS</span>{filteredRooms.map((room) => <button key={room.id} className="search-result" onClick={() => { void selectRoom(room); setDialog(null); }}><Volume2 size={18} /><div><strong>{room.name}</strong><span>{room.description}</span></div><ArrowUpRight size={15} /></button>)}{filteredMessages.length > 0 && <span className="results-label">MESSAGES</span>}{filteredMessages.map((message) => <button key={message.id} className="search-result" onClick={() => { setChatOpen(true); setDialog(null); notify(message.author + ": " + message.body); }}><MessageCircle size={17} /><div><strong>{message.author}</strong><span>{message.body}</span></div></button>)}{!filteredRooms.length && !filteredMessages.length && <p className="empty-dialog">No results. Try another word.</p>}</div></Dialog>
    <Dialog open={dialog === "saved"} onOpenChange={(open) => !open && setDialog(null)} title="Saved messages" description="Messages you’ve kept for later."><div className="saved-messages">{saved.length ? saved.map((message) => <article key={message.id}><Bookmark size={17} /><div><strong>{message.author}</strong><p dir="auto">{message.body}</p><ChatTime date={message.createdAt} /></div><button className="icon-button" aria-label="Remove saved message" onClick={() => toggleSaved(message)}><X size={15} /></button></article>) : <div className="dialog-empty-art"><Bookmark size={25} /><p>Save a message from the chat to find it here.</p></div>}</div></Dialog>
    <Dialog open={dialog === "explore"} onOpenChange={(open) => !open && setDialog(null)} title="Your meetings" description="Choose a space or start a new one."><div className="explore-rooms">{rooms.map((room) => <button key={room.id} onClick={() => { void selectRoom(room); setDialog(null); }}><span className="explore-room-icon">{room.isPrivate ? <LockKeyhole size={21} /> : <Volume2 size={21} />}</span><div><strong>{room.name}</strong><p>{room.description}</p></div>{activeRoom.id === room.id ? <Check size={18} /> : <ArrowUpRight size={18} />}</button>)}<button className="explore-create" onClick={() => setDialog("create")}><Plus size={20} /><strong>New meeting</strong></button></div></Dialog>
    {toast && <div className={cn("toast", toast.type === "error" && "toast-error")} role={toast.type === "error" ? "alert" : "status"}>{toast.type === "error" ? <CircleHelp size={17} /> : <Check size={17} />}<span>{toast.text}</span><button aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={14} /></button></div>}
  </div></Tooltip.Provider>;
}
