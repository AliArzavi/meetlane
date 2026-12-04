import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { livekitHttpUrl, moderationRequestSchema, readBearerToken, tokenAvailability } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Host-only: mute someone's microphone or remove them from the call. */
export async function POST(request: Request) {
  const bearer = readBearerToken(request.headers.get("authorization"));
  if (!bearer) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: noStore });
  const body = moderationRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  const availability = tokenAvailability(process.env);
  if (!availability.livekitConfigured || !availability.supabaseConfigured) {
    return NextResponse.json({ error: "Live calls are not configured." }, { status: 503, headers: noStore });
  }

  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer);
    if (authError || !user) return NextResponse.json({ error: "Your session has expired." }, { status: 401, headers: noStore });

    const { data: room } = await supabase.from("rooms").select("owner_id").eq("id", body.data.roomId).maybeSingle();
    if (!room || room.owner_id !== user.id) return NextResponse.json({ error: "Only the host can do this." }, { status: 403, headers: noStore });
    if (body.data.identity === user.id) return NextResponse.json({ error: "Use your own controls for yourself." }, { status: 400, headers: noStore });

    const livekit = new RoomServiceClient(livekitHttpUrl(process.env.LIVEKIT_URL!), process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!);
    if (body.data.action === "remove") {
      // Removing also withdraws admission, so they must ask again to come back.
      await supabase.rpc("respond_to_join", { p_room_id: body.data.roomId, p_user_id: body.data.identity, p_approve: false });
      await livekit.removeParticipant(body.data.roomId, body.data.identity);
    } else {
      const participant = await livekit.getParticipant(body.data.roomId, body.data.identity);
      const microphones = participant.tracks.filter((track) => track.source === TrackSource.MICROPHONE && !track.muted);
      await Promise.all(microphones.map((track) => livekit.mutePublishedTrack(body.data.roomId, body.data.identity, track.sid, true)));
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "That person may have already left the call." }, { status: 502, headers: noStore });
  }
}
