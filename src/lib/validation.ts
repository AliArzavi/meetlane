import { z } from "zod";

export const roomIdSchema = z.uuid("Choose a valid room.");

export type MeetingReference = { kind: "invite" | "room" | "code"; value: string };

export function readMeetingLink(params: URLSearchParams): MeetingReference | null {
  if (params.has("invite")) return { kind: "invite", value: params.get("invite") ?? "" };
  if (params.has("room")) return { kind: "room", value: params.get("room") ?? "" };
  return null;
}

export function parseMeetingReference(input: string): MeetingReference | null {
  const value = input.trim();
  if (roomIdSchema.safeParse(value).success) return { kind: "code", value: value.toLowerCase() };
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return readMeetingLink(url.searchParams);
  } catch { /* The value is neither a code nor a complete URL. */ }
  return null;
}

export const tokenRequestSchema = z.object({ roomId: roomIdSchema }).strict();

export const createRoomSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(40),
  description: z.string().trim().max(160).default(""),
  category: z.enum(["voice", "focus", "hangout"]),
  isPrivate: z.boolean(),
}).strict();

export const messageSchema = z.string().trim().min(1).max(2000, "Messages can be up to 2,000 characters.");
export const displayNameSchema = z.string().trim().min(1).max(32, "Names can be up to 32 characters.");

/** Reject ambiguous or oversized authorization values before any upstream call. */
export function readBearerToken(authorization: string | null): string | null {
  if (!authorization || authorization.length > 8192) return null;
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization);
  return match?.[1] ?? null;
}

export function tokenAvailability(env: Record<string, string | undefined>) {
  return {
    livekitConfigured: Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET),
    supabaseConfigured: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  };
}

/** Host actions on someone in the call. The identity is a Supabase user id. */
export const moderationRequestSchema = z.object({
  roomId: roomIdSchema,
  identity: z.uuid(),
  action: z.enum(["mute", "remove"]),
}).strict();

/** LiveKit's server API speaks HTTPS on the same host as the WebSocket URL. */
export function livekitHttpUrl(url: string): string {
  return url.replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://");
}
