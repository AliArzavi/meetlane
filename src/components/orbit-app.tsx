"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight, Bookmark, Check, ChevronDown, CircleHelp, Download, LoaderCircle, LockKeyhole, MessageSquareText, Plus, Search, Settings2, Sparkles, TriangleAlert, Volume2, X,
} from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import {
  acceptInvite, createRoom, ensureSession, getLivekitToken, isBackendConfigured,
  joinRoom, listRooms, loadMessages, moderateParticipant, requestToJoin, respondToJoin, sendMessage, setRoomApproval,
  subscribeJoinRequests, subscribeMessages, waitForAdmission,
  type ChatMessage, type JoinRequest, type OrbitRoom,
} from "@/lib/backend";
import { useVoiceRoom, type VoiceParticipant } from "@/hooks/use-voice-room";
import { parseMeetingReference, readMeetingLink, roomIdSchema, type MeetingReference } from "@/lib/validation";
import { playUiSound, setUiSoundsEnabled } from "@/lib/sounds";
import { DESKTOP_EVENTS, desktop, isDesktopApp, isNativeApp } from "@/lib/desktop";
import { LeftMeeting, MeetingLobby, MeetingPrejoin } from "./meeting-entry";
import { ChatPanelBody } from "./chat-panel";
import { AdmitCard, CallStage, ControlBar, InfoPanel, MeetingReadyCard, PeoplePanel, SidePanel, type CallPanel, type HostTools } from "./meeting-call";
import { Avatar, BrandLogo, Tip, clockLabel } from "./meeting-ui";
import { CreateRoomDialog, HelpDialog, InviteDialog, PresentDialog, SettingsDialog, type SettingsTab } from "./orbit-dialogs";
import { DEFAULT_SETTINGS, SHORTCUT_ACTIONS, comboFromEvent, formatCombo, readSettings, type MeetingSettings, type ShortcutAction } from "@/lib/settings";
import { Dialog } from "./ui/dialog";

type Toast = { id: number; text: string; type: "success" | "error" | "info" };
type StoredProfile = Record<string, unknown> & { name?: unknown };

const EMPTY_ROOM: OrbitRoom = { id: "", name: "Your meetings", description: "Create a meeting to start a conversation.", category: "voice", isPrivate: false };
const LEGACY_DEMO_ROOM_IDS = new Set(["preview-lounge", "preview-studio", "preview-focus", "preview-afterhours"]);
const PANEL_TITLES: Record<CallPanel, string> = { chat: "In-call messages", people: "People", info: "Meeting details" };

function storedRooms(value: unknown): OrbitRoom[] {
  return Array.isArray(value) ? value.filter((room): room is OrbitRoom => room && typeof room.id === "string" && !LEGACY_DEMO_ROOM_IDS.has(room.id) && !room.id.startsWith("sample-")) : [];
}
function storedMessages(value: unknown): ChatMessage[] {
  // Remove only generated sample identities; keep messages written by people,
  // including messages they saved from an old local starter room.
  return Array.isArray(value) ? value.filter((message): message is ChatMessage => message && typeof message.id === "string" && !message.id.startsWith("sample-") && typeof message.userId === "string" && !message.userId.startsWith("sample-") && typeof message.body === "string" && typeof message.createdAt === "string") : [];
}
function readStorage<T,>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function errorText(error: unknown) { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }
async function checkVoiceAvailability() {
  try {
    const response = await fetch("/api/livekit", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return response.ok && (await response.json()).livekitConfigured === true;
  } catch { return false; }
}
function mergeMessages(...lists: ChatMessage[][]) {
  return [...new Map(lists.flat().map((message) => [message.id, message])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function resolveMeeting(reference: MeetingReference, rooms: OrbitRoom[], preview: boolean): Promise<OrbitRoom> {
  const value = reference.value.toLowerCase();
  const room = reference.kind === "invite" ? undefined : rooms.find((item) => item.id === value);
  if (room) return room;
  if (reference.kind !== "room" && roomIdSchema.safeParse(value).success) {
    if (!preview) return acceptInvite(value);
    const invited = rooms.find((item) => item.inviteCode === value);
    if (invited) return invited;
  }
  throw new Error(preview ? "This meeting isn’t available in this browser’s local preview." : "This meeting is unavailable. Check the link or ask the host for an invitation.");
}

function ChatTime({ date }: { date: string }) {
  return <time dateTime={date}>{new Date(date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>;
}

export function OrbitApp() {
  const [preview, setPreview] = useState(true);
  const [voiceConfigured, setVoiceConfigured] = useState(false);
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("local-user");
  const [rooms, setRooms] = useState<OrbitRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<OrbitRoom>(EMPTY_ROOM);
  const [displayName, setDisplayName] = useState("Guest");
  const [settings, setSettings] = useState<MeetingSettings>(DEFAULT_SETTINGS);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("audio");
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [trayOpen, setTrayOpen] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [desktopApp, setDesktopApp] = useState(false);
  const [showGetApp, setShowGetApp] = useState(false);
  const [miniWindow, setMiniWindow] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [panel, setPanel] = useState<CallPanel | null>(null);
  const [dialog, setDialog] = useState<"create" | "invite" | "settings" | "help" | "search" | "saved" | "explore" | "present" | null>(null);
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState<ChatMessage[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [readyCardClosed, setReadyCardClosed] = useState(false);
  const [chatSeenAt, setChatSeenAt] = useState("");
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [startupError, setStartupError] = useState("");
  const [incomingLinkError, setIncomingLinkError] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  const roomLoadGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const leavingRef = useRef(false);
  const activeRoomIdRef = useRef(activeRoom.id);
  activeRoomIdRef.current = activeRoom.id;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const notify = useCallback((text: string, type: Toast["type"] = "success") => setToast({ id: Date.now() + Math.random(), text, type }), []);
  const tokenProvider = useCallback(() => getLivekitToken(activeRoom.id), [activeRoom.id]);
  const voice = useVoiceRoom({ preview, roomId: activeRoom.id, displayName, settings, getToken: tokenProvider });
  const connected = voice.connectionState === "connected" || voice.connectionState === "reconnecting";
  const voiceAvailable = preview || voiceConfigured;
  const isHost = !preview && Boolean(activeRoom.ownerId) && activeRoom.ownerId === userId;

  useEffect(() => {
    const profile = readStorage<StoredProfile | null>("orbit.profile", {}) || {};
    const name = typeof profile.name === "string" ? profile.name.trim() : "";
    const restoredName = name && name !== "Alex Morgan" ? name : "Guest";
    setDisplayName(restoredName);
    setSettings(readSettings(profile));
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
    setStartupError("");
    setIncomingLinkError("");
    let cancelled = false;
    const init = async () => {
      const local = !isBackendConfigured;
      let available = custom;
      try {
        if (!local) {
          void checkVoiceAvailability().then((configured) => { if (!cancelled) setVoiceConfigured(configured); });
          const session = await ensureSession(restoredName);
          if (!cancelled) setUserId(session.user.id);
          available = await listRooms();
        }
        if (cancelled) return;
        let selected = EMPTY_ROOM;
        const reference = readMeetingLink(new URLSearchParams(window.location.search));
        if (reference) {
          try { selected = await resolveMeeting(reference, available, local); }
          catch (error) { if (!cancelled) setIncomingLinkError(errorText(error)); }
        }
        if (cancelled) return;
        setRooms(available.some((room) => room.id === selected.id) || !selected.id ? available : [...available, selected]);
        setActiveRoom(selected);
        setPreview(local);
        setReady(true);
      } catch (error) { if (!cancelled) setStartupError(errorText(error)); }
    };
    void Promise.resolve().then(() => { if (!cancelled) return init(); });
    return () => { cancelled = true; };
  }, [startupAttempt]);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem("orbit.profile", JSON.stringify({ name: displayName, ...settings })); } catch { /* storage may be unavailable */ }
  }, [ready, displayName, settings]);
  useEffect(() => { setUiSoundsEnabled(settings.sounds); }, [settings.sounds]);
  // Tell open tabs when a newer version has been deployed.
  useEffect(() => {
    const build = process.env.NEXT_PUBLIC_BUILD_ID;
    if (!build || build === "dev") return;
    const check = async () => {
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        const { version } = await response.json() as { version?: string };
        if (version && version !== "dev" && version !== build) setUpdateAvailable(true);
      } catch { /* offline or static preview */ }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const timer = setInterval(() => void check(), 120_000);
    document.addEventListener("visibilitychange", onVisible);
    void check();
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  useEffect(() => { setNow(new Date()); const timer = setInterval(() => setNow(new Date()), 10_000); return () => clearInterval(timer); }, []);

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
            if (!cancelled && roomLoadGeneration.current === generation) setMessages((current) => mergeMessages(history, current));
          }).catch((error: unknown) => { if (!cancelled) notify(errorText(error), "error"); });
        };
        stop = subscribeMessages(activeRoom.id, (message) => {
          if (!cancelled) setMessages((current) => current.some((m) => m.id === message.id) ? current : mergeMessages(current, [message]));
        }, refreshHistory);
        refreshHistory();
      } catch (error) { if (!cancelled) notify(errorText(error), "error"); }
    })();
    return () => { cancelled = true; stop(); };
  }, [activeRoom.id, preview, ready, notify]); // room metadata changes do not reload the conversation

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 5000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (voice.error) notify(voice.error, "error"); }, [voice.error, notify]);
  useEffect(() => { if (panel === "chat") setChatSeenAt(new Date().toISOString()); }, [panel, messages.length]);
  useEffect(() => {
    if (!activeRoom.id) { setInviteUrl(""); return; }
    const url = new URL(window.location.href);
    url.search = "";
    if (activeRoom.isPrivate && activeRoom.inviteCode) url.searchParams.set("invite", activeRoom.inviteCode);
    else url.searchParams.set("room", activeRoom.id);
    setInviteUrl(url.toString());
  }, [activeRoom]);

  // A pinned person who leaves is unpinned.
  useEffect(() => { if (pinnedId && !voice.participants.some((person) => person.id === pinnedId)) setPinnedId(null); }, [pinnedId, voice.participants]);

  // The call ended without pressing Leave (network loss, removed from the room).
  const wasConnected = useRef(false);
  useEffect(() => {
    if (connected) { wasConnected.current = true; return; }
    if (!wasConnected.current) return;
    wasConnected.current = false;
    if (leavingRef.current) { leavingRef.current = false; return; }
    playUiSound("leave");
    setLeft(true);
    setPanel(null);
    notify(voice.removedByHost ? "The host removed you from the call." : "You were disconnected from the call.", "error");
    void desktop.notify("Meetlane", voice.removedByHost ? "The host removed you from the call." : "You were disconnected from the call.");
  }, [connected, notify, voice.removedByHost]);

  // Join / leave / hand-raise notices with sounds, like a real meeting room.
  const previousPeople = useRef<Map<string, VoiceParticipant> | null>(null);
  useEffect(() => {
    if (!connected) { previousPeople.current = null; return; }
    const current = new Map(voice.participants.map((person) => [person.id, person]));
    const previous = previousPeople.current;
    previousPeople.current = current;
    if (!previous || previous.size === 0) return;
    const joined = [...current.values()].filter((person) => !person.isLocal && !previous.has(person.id));
    const leftPeople = [...previous.values()].filter((person) => !person.isLocal && !current.has(person.id));
    const hands = [...current.values()].filter((person) => !person.isLocal && person.handRaised && !previous.get(person.id)?.handRaised);
    const renamed = [...current.values()].filter((person) => !person.isLocal && previous.has(person.id) && previous.get(person.id)!.name !== person.name);
    if (renamed.length) notify(`${previous.get(renamed[0].id)!.name} is now ${renamed[0].name}`, "info");
    if (hands.length) { playUiSound("hand"); notify(`${hands.map((person) => person.name).join(", ")} raised a hand`, "info"); void desktop.notify(`✋ ${hands.map((person) => person.name).join(", ")} raised a hand`, activeRoom.name); }
    else if (joined.length) { playUiSound("personJoined"); notify(joined.length === 1 ? `${joined[0].name} joined` : `${joined.length} people joined`, "info"); void desktop.notify(joined.length === 1 ? `${joined[0].name} joined` : `${joined.length} people joined`, activeRoom.name); }
    else if (leftPeople.length) { playUiSound("personLeft"); notify(leftPeople.length === 1 ? `${leftPeople[0].name} left the meeting` : `${leftPeople.length} people left`, "info"); }
  }, [connected, voice.participants, notify, activeRoom.name]);

  // Sounds for remote reactions and someone else starting to present.
  const lastReaction = useRef<string | null>(null);
  useEffect(() => {
    const latest = voice.reactions.at(-1);
    if (!latest || latest.id === lastReaction.current) return;
    lastReaction.current = latest.id;
    if (!latest.isLocal) playUiSound("reaction");
  }, [voice.reactions]);
  const lastPresenter = useRef<string | null>(null);
  useEffect(() => {
    const remote = voice.screenTracks.find((screen) => !screen.isLocal);
    const id = remote?.id ?? null;
    if (id && id !== lastPresenter.current && remote) { playUiSound("presentStart"); notify(`${remote.name} is presenting`, "info"); }
    lastPresenter.current = id;
  }, [voice.screenTracks, notify]);

  // New messages from others: sound and a preview when chat is closed.
  const sentIds = useRef(new Set<string>());
  const lastMessage = useRef<string | null | undefined>(undefined);
  useEffect(() => { lastMessage.current = undefined; }, [activeRoom.id]);
  useEffect(() => {
    const latest = messages.at(-1);
    if (lastMessage.current === undefined) { lastMessage.current = latest?.id ?? null; return; }
    if (!latest || latest.id === lastMessage.current) return;
    lastMessage.current = latest.id;
    const mine = sentIds.current.has(latest.id) || latest.userId === userId;
    const recent = Date.now() - new Date(latest.createdAt).getTime() < 60_000;
    if (mine || !recent || !connected) return;
    playUiSound("message");
    if (panel !== "chat") notify(`${latest.author}: ${latest.body.slice(0, 120)}`, "info");
    void desktop.notify(latest.author, latest.body);
  }, [messages, connected, panel, userId, notify]);

  const runVoice = useCallback(async (action: () => Promise<void>) => { try { await action(); } catch (error) { notify(errorText(error), "error"); } }, [notify]);

  const toggleMic = useCallback(() => {
    const turningOn = !voice.microphoneEnabled;
    void runVoice(async () => { await voice.toggleMicrophone(); playUiSound(turningOn ? "unmute" : "mute"); });
  }, [runVoice, voice]);
  const toggleCamera = useCallback(() => {
    const turningOn = !voice.cameraEnabled;
    void runVoice(async () => { await voice.toggleCamera(); playUiSound(turningOn ? "unmute" : "mute"); });
  }, [runVoice, voice]);
  const openSettings = useCallback((tab: SettingsTab = "audio") => { setSettingsTab(tab); setDialog("settings"); }, []);
  /** Saves a settings change and applies it to the live call right away where it can be. */
  const updateSettings = useCallback((patch: Partial<MeetingSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
    if (patch.sounds !== undefined) { setUiSoundsEnabled(patch.sounds); if (patch.sounds) playUiSound("unmute"); }
    if (!connected) return;
    if (patch.inputDeviceId !== undefined) void runVoice(() => voice.setInputDevice(patch.inputDeviceId!));
    if (patch.outputDeviceId !== undefined) void runVoice(() => voice.setOutputDevice(patch.outputDeviceId!));
    if (patch.cameraDeviceId !== undefined) void runVoice(() => voice.setCameraDevice(patch.cameraDeviceId!));
    if (patch.noise !== undefined) void runVoice(() => voice.setNoiseMode(patch.noise!));
    if (patch.videoQuality !== undefined) void runVoice(() => voice.setVideoQuality(patch.videoQuality!));
  }, [connected, runVoice, voice]);
  const toggleSound = useCallback(() => { playUiSound(voice.deafened || voice.audioBlocked ? "unmute" : "mute"); voice.toggleDeafen(); }, [voice]);
  /** Stops presenting right away; starting opens the Present dialog first. */
  const togglePresent = useCallback(() => {
    if (voice.screenSharing) { void runVoice(async () => { await voice.toggleScreenShare(); playUiSound("presentStop"); }); return; }
    setDialog("present");
  }, [runVoice, voice]);
  const toggleHand = useCallback(() => { if (!voice.handRaised) playUiSound("hand"); voice.toggleHand(); }, [voice]);
  const togglePanel = useCallback((next: CallPanel) => setPanel((current) => current === next ? null : next), []);

  // Play a confirmation when your own screen share starts (the browser picker resolves later).
  const wasSharing = useRef(false);
  useEffect(() => { if (voice.screenSharing && !wasSharing.current) playUiSound("presentStart"); wasSharing.current = voice.screenSharing; }, [voice.screenSharing]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setDialog("search"); return; }
      if (!settings.shortcutsEnabled || dialog || event.repeat) return;
      const combo = comboFromEvent(event);
      const action = combo && SHORTCUT_ACTIONS.find(({ action: name }) => settings.shortcuts[name] === combo)?.action;
      if (!action) return;
      // Plain keys never fire while typing; combinations with Ctrl/Alt/⌘ still do.
      if (target.closest("input,textarea,select,[contenteditable=true]") && !(event.ctrlKey || event.metaKey || event.altKey)) return;
      const inMeeting = Boolean(activeRoom.id) && !left;
      const run: Record<ShortcutAction, (() => void) | false> = {
        mic: connected && toggleMic,
        camera: connected && toggleCamera,
        sound: connected && toggleSound,
        hand: connected && toggleHand,
        present: connected && togglePresent,
        reactions: connected && (() => setTrayOpen((open) => !open)),
        chat: inMeeting && (() => togglePanel("chat")),
        people: connected && (() => togglePanel("people")),
      };
      const handler = run[action];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeRoom.id, connected, dialog, left, settings.shortcuts, settings.shortcutsEnabled, toggleMic, toggleCamera, toggleSound, toggleHand, togglePanel, togglePresent]);

  // Hosts: watch who is asking to join, with a knock when someone new arrives.
  const knownRequests = useRef(new Set<string>());
  useEffect(() => {
    if (!connected || !isHost) { setJoinRequests([]); knownRequests.current.clear(); return; }
    return subscribeJoinRequests(activeRoom.id, (requests) => {
      const fresh = requests.filter((request) => !knownRequests.current.has(request.userId));
      knownRequests.current = new Set(requests.map((request) => request.userId));
      if (fresh.length) {
        playUiSound("knock");
        void desktop.notify("Someone wants to join", `${fresh.map((request) => request.name).join(", ")} is asking to join ${activeRoom.name}`, true);
      }
      setJoinRequests(requests);
    });
  }, [activeRoom.id, activeRoom.name, connected, isHost]);

  const admit = useCallback((userIds: string[], approve: boolean) => {
    setJoinRequests((current) => current.filter((request) => !userIds.includes(request.userId)));
    void Promise.all(userIds.map((id) => respondToJoin(activeRoom.id, id, approve))).catch((error: unknown) => notify(errorText(error), "error"));
  }, [activeRoom.id, notify]);

  const hostTools: HostTools = {
    isHost,
    hostId: activeRoom.ownerId,
    waiting: joinRequests,
    onAdmit: (id) => admit([id], true),
    onDeny: (id) => admit([id], false),
    onAdmitAll: () => admit(joinRequests.map((request) => request.userId), true),
    onMute: (person) => void moderateParticipant(activeRoom.id, person.id, "mute").then(() => notify(`${person.name} was muted.`)).catch((error: unknown) => notify(errorText(error), "error")),
    onRemove: (person) => { if (window.confirm(`Remove ${person.name} from the call? They’ll have to ask again to come back.`)) void moderateParticipant(activeRoom.id, person.id, "remove").then(() => notify(`${person.name} was removed from the call.`)).catch((error: unknown) => notify(errorText(error), "error")); },
  };

  async function toggleApproval(value: boolean) {
    try {
      await setRoomApproval(activeRoom.id, value);
      const updated = { ...activeRoom, requireApproval: value };
      setActiveRoom(updated);
      setRooms((current) => current.map((room) => room.id === updated.id ? updated : room));
      notify(value ? "People now have to ask to join." : "Anyone in this meeting can now join directly.");
    } catch (error) { notify(errorText(error), "error"); }
  }

  useEffect(() => {
    if (!preview) return;
    const sync = (event: StorageEvent) => {
      if (event.key === `orbit.messages.${activeRoom.id}` && event.newValue) {
        try {
          const incoming = storedMessages(JSON.parse(event.newValue));
          setMessages((current) => mergeMessages(storedMessages(current), incoming));
        } catch { /* ignore malformed storage */ }
      }
      if (event.key === "orbit.rooms" && event.newValue) {
        try { setRooms(storedRooms(JSON.parse(event.newValue))); } catch { /* ignore malformed storage */ }
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [preview, activeRoom.id]);

  async function selectRoom(room: OrbitRoom) {
    if (room.id === activeRoomIdRef.current) { setLeft(false); return; }
    const generation = ++selectionGeneration.current;
    if (connected) leavingRef.current = true;
    await voice.disconnect();
    if (generation !== selectionGeneration.current) return;
    activeRoomIdRef.current = room.id;
    setActiveRoom(room);
    setDraft("");
    setPanel(null);
    setPinnedId(null);
    setLeft(false);
    setIncomingLinkError("");
    const url = new URL(window.location.href);
    url.searchParams.delete("invite");
    url.searchParams.delete("room");
    if (room.id) url.searchParams.set("room", room.id);
    window.history.replaceState({}, "", url);
  }

  const selectRoomRef = useRef(selectRoom);
  selectRoomRef.current = selectRoom;
  const goHome = useCallback(() => { void selectRoomRef.current(EMPTY_ROOM); }, []);

  async function handleOpenLink(input: string) {
    const reference = parseMeetingReference(input);
    if (!reference) throw new Error("Paste a meeting link or enter a valid meeting code.");
    const available = preview ? rooms : await listRooms();
    const room = await resolveMeeting(reference, available, preview);
    setRooms((current) => [...new Map([...current, ...available, room].map((item) => [item.id, item])).values()]);
    await selectRoom(room);
  }

  async function handleCreate(input: { name: string; description: string; category: OrbitRoom["category"]; isPrivate: boolean }) {
    if (!ready) throw new Error("Wait for your meetings to finish loading.");
    let room: OrbitRoom;
    if (preview) {
      room = { id: `preview-${crypto.randomUUID()}`, name: input.name.trim(), description: input.description.trim(), category: input.category, isPrivate: input.isPrivate, inviteCode: input.isPrivate ? crypto.randomUUID() : undefined };
      const custom = [...new Map([...storedRooms(readStorage<unknown>("orbit.rooms", [])), ...rooms, room].map((r) => [r.id, r])).values()];
      try { localStorage.setItem("orbit.rooms", JSON.stringify(custom)); } catch { /* the meeting still works for this visit */ }
    } else { await ensureSession(displayName); room = await createRoom(input); }
    setRooms((current) => [...current.filter((item) => item.id !== room.id), room]);
    await selectRoom(room);
  }

  async function handleInstant() {
    const time = new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    await handleCreate({ name: `Instant meeting · ${time}`, description: "", category: "voice", isPrivate: true });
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
      sentIds.current.add(message.id);
      if (preview) {
        const stored = storedMessages(readStorage<unknown>(`orbit.messages.${destination}`, []));
        const current = destination === activeRoomIdRef.current ? messagesRef.current : [];
        const updated = mergeMessages(stored, current, [message]);
        try { localStorage.setItem(`orbit.messages.${destination}`, JSON.stringify(updated)); } catch { /* shown for this visit */ }
        if (destination === activeRoomIdRef.current) setMessages(updated);
      } else if (destination === activeRoomIdRef.current) {
        setMessages((current) => current.some((m) => m.id === message.id) ? current : mergeMessages(current, [message]));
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
    notify(exists ? "Message removed from saved." : "Message saved.");
  }

  async function handleJoin({ signal, onWaiting, ...options }: { microphoneEnabled: boolean; cameraEnabled: boolean; displayName: string; signal: AbortSignal; onWaiting: () => void }) {
    const generation = selectionGeneration.current;
    if (!preview) {
      if (!voiceConfigured) {
        const configured = await checkVoiceAvailability();
        setVoiceConfigured(configured);
        if (!configured) throw new Error("Voice is currently unavailable. Try again or open meeting chat.");
      }
      await ensureSession(options.displayName);
      await joinRoom(activeRoom);
      if (generation !== selectionGeneration.current) return;
      // Ask the host first when this meeting needs approval.
      if (await requestToJoin(activeRoom.id, options.displayName) === "pending") {
        onWaiting();
        if (await waitForAdmission(activeRoom.id, signal) === "denied") throw new Error("The host didn’t let you in. You can ask again.");
      }
    }
    if (generation !== selectionGeneration.current) return;
    setDisplayName(options.displayName);
    await voice.connect(options);
    if (generation !== selectionGeneration.current) return;
    playUiSound("join");
    setLeft(false);
    setReadyCardClosed(false);
    setChatSeenAt(new Date().toISOString());
    if (settings.outputDeviceId !== "default") await runVoice(() => voice.setOutputDevice(settings.outputDeviceId));
  }

  async function leave() {
    leavingRef.current = true;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    await voice.disconnect();
    playUiSound("leave");
    setTrayOpen(false);
    setPanel(null);
    setPinnedId(null);
    setLeft(true);
  }

  // ── Desktop app (Tauri). Everything below is a no-op in a normal browser. ──
  useEffect(() => {
    setDesktopApp(isDesktopApp());
    // "Get the app" is pointless inside an app or an installed web app.
    setShowGetApp(!isNativeApp() && !window.matchMedia("(display-mode: standalone)").matches);
  }, []);
  // The tray shows the call status; global shortcuts only act during a call.
  useEffect(() => {
    if (!desktopApp) return;
    void desktop.updateCallState({ inCall: connected, muted: !voice.microphoneEnabled, meeting: connected ? activeRoom.name : null, participants: voice.participants.length });
  }, [desktopApp, connected, voice.microphoneEnabled, activeRoom.name, voice.participants.length]);
  useEffect(() => { if (!connected && miniWindow) { setMiniWindow(false); void desktop.setMiniMode(false).catch(() => {}); } }, [connected, miniWindow]);
  const latest = useRef({ toggleMic, leave, microphoneEnabled: voice.microphoneEnabled, setMicrophone: voice.toggleMicrophone });
  latest.current = { toggleMic, leave, microphoneEnabled: voice.microphoneEnabled, setMicrophone: voice.toggleMicrophone };
  const pushToTalkRef = useRef(false);
  useEffect(() => {
    if (!desktopApp) return;
    const stops = [
      desktop.listen(DESKTOP_EVENTS.toggleMute, () => latest.current.toggleMic()),
      desktop.listen(DESKTOP_EVENTS.leave, () => { void latest.current.leave(); }),
      // Hold to talk: unmute while the keys are down, mute again when released.
      desktop.listen<boolean>(DESKTOP_EVENTS.pushToTalk, (pressed) => {
        if (pressed && !latest.current.microphoneEnabled && !pushToTalkRef.current) {
          pushToTalkRef.current = true;
          void latest.current.setMicrophone().then(() => playUiSound("unmute")).catch(() => { pushToTalkRef.current = false; });
        } else if (!pressed && pushToTalkRef.current) {
          pushToTalkRef.current = false;
          void latest.current.setMicrophone().then(() => playUiSound("mute")).catch(() => {});
        }
      }),
      // An orbitmeet:// link arrived during a call.
      desktop.listen<{ url: string }>(DESKTOP_EVENTS.openMeeting, ({ url }) => {
        if (window.confirm("Leave this call and open the other meeting?")) window.location.href = url;
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [desktopApp]);
  const toggleMiniWindow = useCallback(() => {
    const next = !miniWindow;
    void desktop.setMiniMode(next).then(() => setMiniWindow(next)).catch((error: unknown) => notify(errorText(error), "error"));
  }, [miniWindow, notify]);

  const filteredRooms = rooms.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(search.toLowerCase()));
  const filteredMessages = messages.filter((m) => search.trim() && `${m.author} ${m.body}`.toLowerCase().includes(search.toLowerCase()));
  const unread = useMemo(() => panel === "chat" || !chatSeenAt ? 0 : messages.filter((m) => m.createdAt > chatSeenAt && !sentIds.current.has(m.id) && m.userId !== userId).length, [messages, chatSeenAt, panel, userId]);
  const alone = connected && voice.participants.filter((person) => !person.isLocal).length === 0;
  const meetingClock = clockLabel(now);
  const view = left && !connected && activeRoom.id ? "left" : !activeRoom.id ? "home" : connected ? "call" : "prejoin";

  const isMine = useCallback((message: ChatMessage) => message.userId === userId || sentIds.current.has(message.id), [userId]);
  const isSaved = useCallback((message: ChatMessage) => saved.some((item) => item.id === message.id), [saved]);
  const chatPanel = <SidePanel title={PANEL_TITLES.chat} onClose={() => setPanel(null)}>
    <ChatPanelBody messages={messages} isMine={isMine} isSaved={isSaved} onToggleSaved={toggleSaved} draft={draft} onDraftChange={setDraft} onSend={() => void handleSend()} sending={sending} disabled={!ready || !activeRoom.id} preview={preview} textareaRef={textarea} />
  </SidePanel>;

  return <Tooltip.Provider><div className={cn("meet-app", `view-${view}`, connected && "in-call", panel && "has-panel")}>
    <a className="skip-link" href="#meeting-stage">Skip to meeting</a>
    {!connected && <header className="meet-header">
      <div className="meet-brand">
        {activeRoom.id ? <button className="brand-link" aria-label="Meetlane home" onClick={goHome}><BrandLogo /></button> : <span className="brand-link"><BrandLogo /></span>}
        {activeRoom.id && view === "prejoin" && <button className="meeting-switcher" onClick={() => setDialog("explore")}><span>{activeRoom.name}</span><ChevronDown size={15} /></button>}
      </div>
      <div className="meet-header-actions">
        {now && <span className="header-clock" suppressHydrationWarning>{clockLabel(now, true)}</span>}
        {showGetApp && view === "home" && <a className="get-app-link" href="/download"><Download size={17} /><span>Get the app</span></a>}
        <Tip label="Keyboard shortcuts" side="bottom"><button className="icon-button" aria-label="Keyboard shortcuts" onClick={() => setDialog("help")}><CircleHelp size={21} /></button></Tip>
        {view === "prejoin" && <Tip label="Meeting chat" side="bottom"><button className={cn("icon-button", panel === "chat" && "is-active")} aria-label={panel === "chat" ? "Hide chat" : "Show chat"} onClick={() => togglePanel("chat")}><MessageSquareText size={21} /></button></Tip>}
        <Tip label="Settings" side="bottom"><button className="icon-button" aria-label="Open settings" onClick={() => openSettings()}><Settings2 size={21} /></button></Tip>
        <Tip label={displayName} side="bottom"><button className="header-avatar" aria-label="Your profile" onClick={() => openSettings("general")}><Avatar name={displayName} size={34} /></button></Tip>
      </div>
    </header>}
    <main className="meet-main" id="meeting-stage">
      <div className="view-frame" key={view}>
        {view === "home" && <MeetingLobby rooms={rooms} preview={preview} ready={ready} startupError={startupError} incomingLinkError={incomingLinkError} onCreate={() => setDialog("create")} onInstant={handleInstant} onRetry={() => setStartupAttempt((count) => count + 1)} onSelect={(room) => void selectRoom(room)} onOpenLink={handleOpenLink} />}
        {view === "prejoin" && <MeetingPrejoin key={activeRoom.id} room={activeRoom} displayName={displayName} preview={preview} voiceAvailable={voiceAvailable} settings={settings} onSettingsChange={updateSettings} askToJoin={!preview && Boolean(activeRoom.requireApproval) && !isHost} onJoin={handleJoin} onInvite={() => setDialog("invite")} onOpenSettings={() => openSettings()} />}
        {view === "left" && <LeftMeeting onRejoin={() => setLeft(false)} onHome={goHome} />}
        {view === "call" && <CallStage participants={voice.participants} levels={voice.levels} screenTracks={voice.screenTracks} preview={preview} pinnedId={pinnedId} mirrorSelf={settings.mirrorVideo} reactions={voice.reactions} reconnecting={voice.connectionState === "reconnecting"} audioBlocked={voice.audioBlocked} onPin={setPinnedId} onStopPresenting={togglePresent} onEnableAudio={voice.toggleDeafen}
          overlay={<>
            {alone && !readyCardClosed && !panel && inviteUrl && !joinRequests.length ? <MeetingReadyCard inviteUrl={inviteUrl} onInvite={() => setDialog("invite")} onClose={() => setReadyCardClosed(true)} /> : null}
            {isHost && panel !== "people" && <AdmitCard requests={joinRequests} onAdmit={hostTools.onAdmit} onDeny={hostTools.onDeny} onViewAll={() => setPanel("people")} />}
          </>} />}
      </div>
      {panel && activeRoom.id && (view === "call" || view === "prejoin") && (panel === "chat" ? chatPanel
        : panel === "people" ? <SidePanel title={PANEL_TITLES.people} onClose={() => setPanel(null)}><PeoplePanel participants={voice.participants} levels={voice.levels} onInvite={() => setDialog("invite")} host={hostTools} /></SidePanel>
        : <SidePanel title={PANEL_TITLES.info} onClose={() => setPanel(null)}><InfoPanel room={activeRoom} inviteUrl={inviteUrl} preview={preview} isHost={isHost} onToggleApproval={(value) => void toggleApproval(value)} /></SidePanel>)}
    </main>
    {connected && <ControlBar clock={meetingClock} meetingName={activeRoom.name} microphoneEnabled={voice.microphoneEnabled} cameraEnabled={voice.cameraEnabled} deafened={voice.deafened} audioBlocked={voice.audioBlocked} screenSharing={voice.screenSharing} handRaised={voice.handRaised} panel={panel} unread={unread} participantCount={voice.participants.length} savedCount={saved.length} waitingCount={isHost ? joinRequests.length : 0}
      trayOpen={trayOpen} onTray={() => setTrayOpen((open) => !open)} hints={settings.shortcutsEnabled ? Object.fromEntries(SHORTCUT_ACTIONS.map(({ action }) => [action, formatCombo(settings.shortcuts[action]).join("+")])) : {}}
      onMic={toggleMic} onCamera={toggleCamera} onVideoSettings={() => openSettings("video")} onAudioSettings={() => openSettings("audio")} onSound={toggleSound} onPresent={togglePresent} onHand={toggleHand} onReaction={voice.sendReaction} onLeave={() => void leave()} onPanel={togglePanel} onSettings={() => openSettings()} onHelp={() => setDialog("help")} onSaved={() => setDialog("saved")}
      miniWindow={desktopApp ? miniWindow : undefined} onMiniWindow={toggleMiniWindow}
      devices={{ inputDeviceId: settings.inputDeviceId, outputDeviceId: settings.outputDeviceId, cameraDeviceId: settings.cameraDeviceId }} onDeviceChange={updateSettings} />}
    <CreateRoomDialog open={dialog === "create"} onOpenChange={(open) => !open && setDialog(null)} onCreate={handleCreate} />
    <InviteDialog open={dialog === "invite" && Boolean(activeRoom.id)} onOpenChange={(open) => !open && setDialog(null)} inviteUrl={inviteUrl} roomName={activeRoom.name} preview={preview} />
    <SettingsDialog open={dialog === "settings"} onOpenChange={(open) => !open && setDialog(null)} initialTab={settingsTab} inCall={connected} displayName={displayName} onDisplayNameChange={(name) => {
        setDisplayName(name);
        if (connected) void voice.setDisplayName(name);
        if (!preview) void ensureSession(name).catch(() => {});
      }}
      settings={settings} onSettingsChange={updateSettings} noiseStatus={voice.noiseStatus} desktopApp={desktopApp} />
    <PresentDialog open={dialog === "present" && connected} onOpenChange={(open) => !open && setDialog(null)} settings={settings} onPresent={(choice) => {
      setDialog(null);
      setSettings((current) => ({ ...current, screenSurface: choice.surface, screenQuality: choice.quality, screenAudio: choice.audio }));
      void runVoice(() => voice.toggleScreenShare(choice));
    }} />
    <HelpDialog open={dialog === "help"} onOpenChange={(open) => !open && setDialog(null)} shortcuts={settings.shortcuts} enabled={settings.shortcutsEnabled} onCustomize={() => openSettings("shortcuts")} />
    <Dialog open={dialog === "search"} onOpenChange={(open) => !open && setDialog(null)} title="Search" description="Find a meeting or a message." size="md" variant="palette">
      <div className="md-search"><Search size={19} /><input data-autofocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search meetings and messages" aria-label="Search meetings and messages" /><kbd>Esc</kbd></div>
      <div className="md-results">
        {filteredRooms.length > 0 && <p className="md-results-label">Meetings</p>}
        {filteredRooms.map((room) => <button key={room.id} className="md-result" onClick={() => { void selectRoom(room); setDialog(null); }}><span className="md-result-icon">{room.isPrivate ? <LockKeyhole size={16} /> : <Volume2 size={16} />}</span><span className="md-result-copy"><strong>{room.name}</strong>{room.description ? <small>{room.description}</small> : null}</span><ArrowUpRight size={15} /></button>)}
        {filteredMessages.length > 0 && <p className="md-results-label">Messages</p>}
        {filteredMessages.map((message) => <button key={message.id} className="md-result" onClick={() => { setPanel("chat"); setDialog(null); }}><span className="md-result-icon"><MessageSquareText size={16} /></span><span className="md-result-copy"><strong>{message.author}</strong><small>{message.body}</small></span></button>)}
        {!filteredRooms.length && !filteredMessages.length && <p className="md-empty">{search.trim() ? `Nothing matches “${search.trim()}”.` : "Type to search your meetings and messages."}</p>}
      </div>
    </Dialog>
    <Dialog open={dialog === "saved"} onOpenChange={(open) => !open && setDialog(null)} title="Saved messages" description="Messages you’ve kept for later." size="md">
      {saved.length ? <div className="md-rows md-list">{saved.map((message) => <article className="md-row md-saved" key={message.id}><span className="md-row-copy"><strong>{message.author}<ChatTime date={message.createdAt} /></strong><small dir="auto">{message.body}</small></span><button className="md-icon-btn" aria-label="Remove saved message" onClick={() => toggleSaved(message)}><X size={15} /></button></article>)}</div>
        : <div className="md-empty-state"><span><Bookmark size={20} /></span><strong>No saved messages yet</strong><p>Hover a chat message and choose Save to keep it here.</p></div>}
    </Dialog>
    <Dialog open={dialog === "explore"} onOpenChange={(open) => !open && setDialog(null)} title="Your meetings" description="Switch to another meeting or create a new one." size="md"
      footer={<button className="md-btn md-btn-primary" onClick={() => setDialog("create")}><Plus size={16} />Create a meeting</button>}>
      <div className="md-rows md-list">{rooms.map((room) => <button key={room.id} className="md-row md-pick" aria-current={activeRoom.id === room.id || undefined} onClick={() => { void selectRoom(room); setDialog(null); }}><span className="md-result-icon">{room.isPrivate ? <LockKeyhole size={16} /> : <Volume2 size={16} />}</span><span className="md-row-copy"><strong>{room.name}</strong><small>{room.description || (room.isPrivate ? "Invite only" : "Anyone with the link")}</small></span>{activeRoom.id === room.id ? <span className="md-tag">Current</span> : <ArrowUpRight size={16} />}</button>)}</div>
    </Dialog>
    {updateAvailable && <div className="update-banner" role="status"><Sparkles size={16} /><span>A new version of Meetlane is ready.</span><button onClick={() => window.location.reload()}>{connected ? "Reload (leaves the call)" : "Reload"}</button><button className="update-dismiss" aria-label="Later" onClick={() => setUpdateAvailable(false)}><X size={15} /></button></div>}
    {toast && <div key={toast.id} className={cn("toast", toast.type === "error" && "toast-error")} role={toast.type === "error" ? "alert" : "status"}>{toast.type === "error" ? <TriangleAlert size={18} /> : toast.type === "info" ? <MessageSquareText size={18} /> : <Check size={18} />}<span>{toast.text}</span><button aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={15} /></button></div>}
  </div></Tooltip.Provider>;
}
