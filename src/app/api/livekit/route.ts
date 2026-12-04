import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { readBearerToken, tokenAvailability, tokenRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export function GET() {
  return NextResponse.json(tokenAvailability(process.env), { headers: noStore });
}

export async function POST(request: Request) {
  const bearer = readBearerToken(request.headers.get("authorization"));
  if (!bearer) return NextResponse.json({ error: "Sign in before joining a voice room." }, { status: 401, headers: noStore });
  const body = tokenRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Choose a valid room." }, { status: 400, headers: noStore });

  const availability = tokenAvailability(process.env);
  if (!availability.livekitConfigured || !availability.supabaseConfigured) {
    return NextResponse.json({ error: "Live voice is not configured yet. Explore the preview while the room is being set up." }, { status: 503, headers: noStore });
  }

  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer);
    if (authError || !user) return NextResponse.json({ error: "Your session has expired. Join the room again." }, { status: 401, headers: noStore });

    const { data: membership, error: membershipError } = await supabase.from("room_members").select("room_id").eq("room_id", body.data.roomId).eq("user_id", user.id).maybeSingle();
    if (membershipError || !membership) return NextResponse.json({ error: "You do not have access to this room." }, { status: 403, headers: noStore });

    // Rooms that require approval: only the host and people the host admitted in the last 12 hours get a token.
    const { data: room, error: roomError } = await supabase.from("rooms").select("owner_id,require_approval").eq("id", body.data.roomId).maybeSingle();
    if (!roomError && room?.require_approval && room.owner_id !== user.id) {
      const { data: request } = await supabase.from("join_requests").select("status,updated_at").eq("room_id", body.data.roomId).eq("user_id", user.id).maybeSingle();
      const admitted = request?.status === "approved" && Date.now() - new Date(request.updated_at).getTime() < 12 * 60 * 60 * 1000;
      if (!admitted) return NextResponse.json({ error: "The host hasn’t let you in yet. Ask to join and wait to be admitted." }, { status: 403, headers: noStore });
    }

    const token = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, {
      identity: user.id,
      name: String(user.user_metadata.display_name || "Guest").slice(0, 32),
      ttl: "10m",
    });
    token.addGrant({
      room: body.data.roomId, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: true, canUpdateOwnMetadata: true,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
    });
    return NextResponse.json({ token: await token.toJwt(), serverUrl: process.env.LIVEKIT_URL }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Voice is temporarily unavailable. Please try again." }, { status: 503, headers: noStore });
  }
}
