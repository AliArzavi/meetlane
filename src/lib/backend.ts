import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { createRoomSchema, displayNameSchema, messageSchema, roomIdSchema } from "./validation";

export interface OrbitRoom {
  id: string;
  name: string;
  description: string;
  category: "voice" | "focus" | "hangout";
  isPrivate: boolean;
  inviteCode?: string;
  ownerId?: string | null;
  /** The host must admit people before they can enter the call. */
  requireApproval?: boolean;
}

export interface JoinRequest {
  userId: string;
  name: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  author: string;
  body: string;
  createdAt: string;
  userId: string;
}

interface RoomRow {
  id: string;
  name: string;
  description: string;
  category: OrbitRoom["category"];
  is_public: boolean;
  invite_code: string;
  owner_id?: string | null;
  require_approval?: boolean;
}

interface MessageRow {
  id: string;
  room_id: string;
  user_id: string;
  author: string;
  body: string;
  created_at: string;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isBackendConfigured = Boolean(supabaseUrl && supabaseKey);
let browserClient: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseKey) return null;
  browserClient ??= createClient(supabaseUrl, supabaseKey);
  return browserClient;
}

function requireClient(): SupabaseClient {
  const client = getSupabase();
  if (!client) throw new Error("Live rooms are not configured yet. You can still explore the preview.");
  return client;
}

function toRoom(row: RoomRow): OrbitRoom {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    isPrivate: !row.is_public,
    inviteCode: row.invite_code,
    ownerId: row.owner_id ?? null,
    requireApproval: row.require_approval === true,
  };
}

function toMessage(row: MessageRow): ChatMessage {
  return { id: row.id, roomId: row.room_id, userId: row.user_id, author: row.author, body: row.body, createdAt: row.created_at };
}

async function currentSession(): Promise<Session> {
  const { data, error } = await requireClient().auth.getSession();
  if (error || !data.session) throw new Error("Your session has expired. Join the room again.");
  return data.session;
}

/** The user the server has confirmed still exists during this page load. */
let verifiedUserId: string | null = null;

/** Auth errors that mean the saved session points at a user that no longer exists (deleted, or its session revoked). */
function isStaleSessionError(error: { status?: number; code?: string } | null) {
  if (!error) return false;
  return error.status === 401 || error.status === 403 || error.status === 404
    || ["user_not_found", "session_not_found", "bad_jwt", "refresh_token_not_found"].includes(error.code ?? "");
}

async function signInFresh(client: SupabaseClient, name: string): Promise<Session> {
  const { data, error } = await client.auth.signInAnonymously({ options: { data: { display_name: name } } });
  if (error || !data.session) throw new Error("Could not sign in. Check that anonymous sign-in is enabled in Supabase.");
  verifiedUserId = data.session.user.id;
  return data.session;
}

/** A write failed because the signed-in user is missing from auth.users: re-verify on the next ensureSession. */
function forgetVerifiedUser(error: { code?: string } | null) {
  if (error?.code === "23503") { verifiedUserId = null; return true; }
  return false;
}

export async function ensureSession(displayName: string): Promise<Session> {
  const name = displayNameSchema.parse(displayName);
  const client = requireClient();
  const { data: existing, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw new Error("Could not restore your session. Please try again.");
  if (!existing.session) return signInFresh(client, name);
  // getSession only reads the browser's copy. Ask the server once per page load
  // whether this user still exists; a deleted user makes every write fail.
  if (verifiedUserId !== existing.session.user.id) {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      if (!isStaleSessionError(userError)) throw new Error("Could not restore your session. Check your connection and try again.");
      await client.auth.signOut({ scope: "local" }).catch(() => {});
      return signInFresh(client, name);
    }
    verifiedUserId = userData.user.id;
  }
  if (existing.session.user.user_metadata.display_name !== name) {
    const { error } = await client.auth.updateUser({ data: { display_name: name } });
    if (error) throw new Error("Could not update your display name.");
  }
  return currentSession();
}

const ROOM_COLUMNS = "id,name,description,category,is_public,invite_code,owner_id";

export async function listRooms(): Promise<OrbitRoom[]> {
  const client = requireClient();
  let result: { data: unknown; error: { code?: string } | null } = await client.from("rooms").select(`${ROOM_COLUMNS},require_approval`).order("created_at");
  // Databases without the host-controls migration have no require_approval column yet.
  if (result.error?.code === "42703") result = await client.from("rooms").select(ROOM_COLUMNS).order("created_at");
  if (result.error) throw new Error("Could not load rooms. Check the Supabase schema and your connection.");
  return (result.data as RoomRow[]).map(toRoom);
}

/** True when the database has no host-controls functions yet (migration not applied). */
const missingFunction = (error: { code?: string } | null) => error?.code === "PGRST202" || error?.code === "42883";

/** Asks to enter the call. Returns "approved" straight away when no approval is needed. */
export async function requestToJoin(roomId: string, displayName: string): Promise<"approved" | "pending"> {
  roomIdSchema.parse(roomId);
  const name = displayNameSchema.parse(displayName);
  await currentSession();
  const { data, error } = await requireClient().rpc("request_to_join", { p_room_id: roomId, p_display_name: name });
  if (missingFunction(error)) return "approved";
  if (error) throw new Error("Could not ask to join this call. Please try again.");
  return data === "approved" ? "approved" : "pending";
}

/** Waits until the host admits or denies you. Listens live, and checks every few seconds as a fallback. */
export function waitForAdmission(roomId: string, signal: AbortSignal): Promise<"approved" | "denied"> {
  roomIdSchema.parse(roomId);
  const client = requireClient();
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const channel = client.channel(`admission:${roomId}:${crypto.randomUUID()}`).on("postgres_changes", {
      event: "*", schema: "public", table: "join_requests", filter: `room_id=eq.${roomId}`,
    }, () => { void check(); }).subscribe();
    const finish = (result: "approved" | "denied" | Error) => {
      if (settled) return;
      settled = true;
      window.clearInterval(timer);
      signal.removeEventListener("abort", abort);
      void client.removeChannel(channel).catch(() => {});
      if (result instanceof Error) reject(result); else resolve(result);
    };
    const check = async () => {
      const session = await currentSession().catch(() => null);
      if (!session || settled) return;
      const { data } = await client.from("join_requests").select("status").eq("room_id", roomId).eq("user_id", session.user.id).maybeSingle();
      if (data?.status === "approved") finish("approved");
      if (data?.status === "denied") finish("denied");
    };
    const abort = () => finish(new DOMException("Cancelled", "AbortError"));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort);
    timer = window.setInterval(() => { void check(); }, 4000);
    void check();
  });
}

export async function respondToJoin(roomId: string, userId: string, approve: boolean): Promise<void> {
  roomIdSchema.parse(roomId);
  const { error } = await requireClient().rpc("respond_to_join", { p_room_id: roomId, p_user_id: userId, p_approve: approve });
  if (error) throw new Error(approve ? "Could not admit this person. Please try again." : "Could not deny this request. Please try again.");
}

export async function setRoomApproval(roomId: string, requireApproval: boolean): Promise<void> {
  roomIdSchema.parse(roomId);
  const { error } = await requireClient().rpc("set_room_approval", { p_room_id: roomId, p_require: requireApproval });
  if (missingFunction(error)) throw new Error("Host controls need the latest database update (supabase/host-controls.sql).");
  if (error) throw new Error("Could not change who can join. Please try again.");
}

/** For hosts: the people currently waiting to be admitted, kept up to date live. */
export function subscribeJoinRequests(roomId: string, callback: (requests: JoinRequest[]) => void): () => void {
  roomIdSchema.parse(roomId);
  const client = requireClient();
  let stopped = false;
  const load = async () => {
    const { data, error } = await client.from("join_requests").select("user_id,display_name,created_at").eq("room_id", roomId).eq("status", "pending").order("created_at");
    if (!stopped && !error) callback((data as { user_id: string; display_name: string; created_at: string }[]).map((row) => ({ userId: row.user_id, name: row.display_name, createdAt: row.created_at })));
  };
  const channel = client.channel(`join-requests:${roomId}:${crypto.randomUUID()}`).on("postgres_changes", {
    event: "*", schema: "public", table: "join_requests", filter: `room_id=eq.${roomId}`,
  }, () => { void load(); }).subscribe((status) => { if (status === "SUBSCRIBED") void load(); });
  const timer = window.setInterval(() => { void load(); }, 8000);
  void load();
  return () => { stopped = true; window.clearInterval(timer); void client.removeChannel(channel).catch(() => {}); };
}

/** For hosts: mute someone's microphone or remove them from the call. */
export async function moderateParticipant(roomId: string, identity: string, action: "mute" | "remove"): Promise<void> {
  roomIdSchema.parse(roomId);
  const session = await currentSession();
  const response = await fetch("/api/livekit/moderate", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ roomId, identity, action }), cache: "no-store",
  });
  const data = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(data?.error ?? "That didn’t work. Please try again.");
}

export async function createRoom(input: { name: string; description: string; category: OrbitRoom["category"]; isPrivate: boolean }): Promise<OrbitRoom> {
  const room = createRoomSchema.parse(input);
  await currentSession();
  const { data, error } = await requireClient().rpc("create_room", {
    p_name: room.name, p_description: room.description, p_category: room.category, p_is_private: room.isPrivate,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (forgetVerifiedUser(error)) throw new Error("Your sign-in had expired and has been refreshed. Please try again.");
  if (error || !row) throw new Error("Could not create the room. Please try again.");
  return toRoom(row as RoomRow);
}

export async function acceptInvite(code: string): Promise<OrbitRoom> {
  const inviteCode = roomIdSchema.parse(code);
  await currentSession();
  const { data, error } = await requireClient().rpc("accept_room_invite", { p_code: inviteCode });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) throw new Error("This invite is invalid or the room is no longer available.");
  return toRoom(row as RoomRow);
}

export async function joinRoom(room: OrbitRoom, inviteCode?: string): Promise<void> {
  roomIdSchema.parse(room.id);
  const session = await currentSession();
  const client = requireClient();
  const { data: membership, error: membershipError } = await client.from("room_members").select("user_id").eq("room_id", room.id).eq("user_id", session.user.id).maybeSingle();
  if (membershipError) throw new Error("Could not verify room access.");
  if (membership) return;
  if (inviteCode) {
    const invitedRoom = await acceptInvite(inviteCode);
    if (invitedRoom.id !== room.id) throw new Error("This invite belongs to a different room.");
    return;
  }
  const { error } = await client.from("room_members").insert({ room_id: room.id, user_id: session.user.id, role: "member" });
  if (forgetVerifiedUser(error)) throw new Error("Your sign-in had expired and has been refreshed. Please try again.");
  if (error && error.code !== "23505") throw new Error(room.isPrivate ? "An invitation is required to join this room." : "Could not join this room. Please try again.");
}

export async function loadMessages(roomId: string): Promise<ChatMessage[]> {
  roomIdSchema.parse(roomId);
  const { data, error } = await requireClient().from("messages").select("id,room_id,user_id,author,body,created_at").eq("room_id", roomId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("Could not load chat history.");
  return (data as MessageRow[]).reverse().map(toMessage);
}

export async function sendMessage(roomId: string, body: string, author: string): Promise<ChatMessage> {
  roomIdSchema.parse(roomId);
  const text = messageSchema.parse(body);
  const name = displayNameSchema.parse(author);
  const session = await currentSession();
  const { data, error } = await requireClient().from("messages").insert({ room_id: roomId, user_id: session.user.id, author: name, body: text }).select("id,room_id,user_id,author,body,created_at").single();
  if (forgetVerifiedUser(error)) throw new Error("Your sign-in had expired and has been refreshed. Please try again.");
  if (error || !data) throw new Error("Your message could not be sent. Please try again.");
  return toMessage(data as MessageRow);
}

export function subscribeMessages(roomId: string, callback: (message: ChatMessage) => void, onSubscribed?: () => void): () => void {
  roomIdSchema.parse(roomId);
  const client = requireClient();
  let stopped = false;
  const channel = client.channel(`messages:${roomId}:${crypto.randomUUID()}`, {
    config: { postgres_changes_options: { wait: true, timeout: 15000 } },
  }).on("postgres_changes", {
    event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${roomId}`,
  }, (payload) => {
    if (!stopped) callback(toMessage(payload.new as MessageRow));
  }).subscribe((status) => {
    if (stopped) return;
    if (status === "SUBSCRIBED" && onSubscribed) {
      // Wait for the replication stream before refreshing history, closing the
      // gap between the history query and future events, including on reconnect.
      // Callers surface their own history-loading errors; never leak a rejected
      // async callback into the Realtime transport's event handler.
      void Promise.resolve().then(() => { if (!stopped) return onSubscribed(); }).catch(() => {});
    }
    // CHANNEL_ERROR and TIMED_OUT are retried by Supabase. Keep this listener
    // attached so a recovered SUBSCRIBED event also refreshes the conversation.
  });
  return () => { stopped = true; void client.removeChannel(channel).catch(() => {}); };
}

export async function getLivekitToken(roomId: string): Promise<{ token: string; serverUrl: string }> {
  roomIdSchema.parse(roomId);
  const session = await currentSession();
  const response = await fetch("/api/livekit", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ roomId }), cache: "no-store",
  });
  const data = await response.json().catch(() => null) as { error?: string; token?: string; serverUrl?: string } | null;
  if (!response.ok || !data?.token || !data.serverUrl) throw new Error(data?.error ?? "Could not connect to voice. Please try again.");
  return { token: data.token, serverUrl: data.serverUrl };
}
