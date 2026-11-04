// Run against the full local Next.js app: node scripts/test-livekit.mjs
// ORBIT_BASE_URL defaults to http://127.0.0.1:3100. No microphone is used.
// Prints/persists only fixed checks and disposable cleanup identifiers.
// Root/admin must remove the exact reported Supabase room/user after the run.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import { RoomServiceClient, TokenVerifier } from "livekit-server-sdk";
import {
  ClientInfo, ClientInfo_SDK, ConnectionSettings, JoinRequest,
  SignalResponse, TrackSource, WrappedJoinRequest, WrappedJoinRequest_Compression,
} from "@livekit/protocol";

const runId = randomUUID();
const report = {
  status: "running",
  scope: "Authenticated LiveKit signaling only; no WebRTC, microphone, audio, or screen media is captured or transmitted.",
  startedAt: new Date().toISOString(),
  checks: [],
  cleanup: {
    runId,
    userMetadataMarker: "orbit_livekit_smoke_run",
    roomDescription: `orbit-livekit-smoke:${runId}`,
    userIds: [],
    roomIds: [],
    livekitRoomDeleted: null,
    sessionsRevoked: null,
    supabaseAdminCleanupRequired: false,
  },
};
let step = "configuration";
let guest;
let service;
let socket;
let roomId;
let livekitRoomMayExist = false;

async function saveReport() {
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/livekit-smoke-result.json", `${JSON.stringify(report, null, 2)}\n`);
}

async function check(name, action) {
  step = name;
  await action();
  report.checks.push({ name, passed: true });
  await saveReport();
}

function successful(result) {
  if (result.error) throw new Error("Supabase operation failed");
  return result.data;
}

async function localRequest(baseUrl, token, id) {
  return fetch(new URL("/api/livekit", baseUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ roomId: id }),
    signal: AbortSignal.timeout(15000),
  });
}

function joinSignaling(serverUrl, token, userId) {
  // Matches the installed livekit-client 2.23.0 SignalClient /rtc/v1 protocol.
  // The join request contains no publisher offer or add-track requests.
  const request = new JoinRequest({
    clientInfo: new ClientInfo({ sdk: ClientInfo_SDK.JS, version: "2.23.0", protocol: 17, clientProtocol: 2 }),
    connectionSettings: new ConnectionSettings({ autoSubscribe: false, adaptiveStream: false }),
  });
  const wrapped = new WrappedJoinRequest({
    compression: WrappedJoinRequest_Compression.NONE,
    joinRequest: request.toBinary(),
  });
  const socketUrl = new URL(serverUrl);
  assert.ok(["wss:", "ws:"].includes(socketUrl.protocol));
  socketUrl.pathname = `${socketUrl.pathname.replace(/\/$/, "")}/rtc/v1`;
  socketUrl.search = "";
  socketUrl.searchParams.set("access_token", token);
  // Keep padding, matching the installed SDK's URL-safe base64 encoding.
  socketUrl.searchParams.set("join_request", Buffer.from(wrapped.toBinary()).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"));

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Signaling join timed out")), 20000);
    const fail = () => { clearTimeout(timer); reject(new Error("Signaling connection failed")); };
    socket = new WebSocket(socketUrl);
    socket.binaryType = "arraybuffer";
    socket.addEventListener("error", fail);
    socket.addEventListener("close", fail, { once: true });
    socket.addEventListener("message", (event) => {
      try {
        const response = typeof event.data === "string"
          ? SignalResponse.fromJson(JSON.parse(event.data), { ignoreUnknownFields: true })
          : SignalResponse.fromBinary(new Uint8Array(event.data));
        if (response.message.case !== "join") return;
        const joined = response.message.value;
        assert.equal(joined.room?.name, roomId);
        assert.equal(joined.participant?.identity, userId);
        assert.equal(joined.participant?.tracks.length, 0);
        assert.equal(joined.participant?.permission?.canPublish, true);
        assert.equal(joined.participant?.permission?.canSubscribe, true);
        assert.deepEqual([...joined.participant.permission.canPublishSources].sort(), [
          TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO,
        ].sort());
        clearTimeout(timer);
        resolve();
      } catch {
        fail();
      }
    });
  });
}

try {
  try { loadEnvFile(".env.local"); } catch (error) {
    if (error.code !== "ENOENT") throw new Error("Environment could not be loaded");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const livekitUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  assert.ok(url && key && livekitUrl && apiKey && apiSecret);
  assert.ok(key.startsWith("sb_publishable_"));
  assert.equal(typeof WebSocket, "function");
  const baseUrl = new URL(process.env.ORBIT_BASE_URL || "http://127.0.0.1:3100");
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(baseUrl.hostname));
  assert.ok(["http:", "https:"].includes(baseUrl.protocol));
  assert.ok(!baseUrl.username && !baseUrl.password);
  const serviceUrl = new URL(livekitUrl);
  assert.ok(["wss:", "ws:"].includes(serviceUrl.protocol));
  assert.ok(!serviceUrl.username && !serviceUrl.password && !serviceUrl.search && !serviceUrl.hash);
  serviceUrl.protocol = serviceUrl.protocol === "wss:" ? "https:" : "http:";
  service = new RoomServiceClient(serviceUrl.origin, apiKey, apiSecret, { requestTimeout: 15000 });
  guest = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  await check("local_services_ready", async () => {
    const response = await fetch(new URL("/api/livekit", baseUrl), { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { livekitConfigured: true, supabaseConfigured: true });
  });
  await check("livekit_server_credentials_valid", async () => {
    assert.deepEqual(await service.listRooms([`orbit-unused-smoke-${runId}`]), []);
  });
  await check("unauthenticated_token_request_denied", async () => {
    const response = await localRequest(baseUrl, null, randomUUID());
    assert.equal(response.status, 401);
    assert.equal((await response.json()).token, undefined);
  });

  let user;
  let session;
  await check("supabase_guest_authenticated", async () => {
    ({ user, session } = successful(await guest.auth.signInAnonymously({
      options: { data: { display_name: "Orbit LiveKit smoke", orbit_livekit_smoke_run: runId } },
    })));
    if (user?.id) {
      report.cleanup.userIds.push(user.id);
      report.cleanup.supabaseAdminCleanupRequired = true;
    }
    assert.ok(user?.is_anonymous && session?.access_token);
  });
  await check("private_room_created_with_owner_membership", async () => {
    const rows = successful(await guest.rpc("create_room", {
      p_name: `LiveKit smoke ${runId.slice(0, 8)}`,
      p_description: report.cleanup.roomDescription,
      p_category: "voice", p_is_private: true,
    }));
    const room = Array.isArray(rows) ? rows[0] : rows;
    if (room?.id) report.cleanup.roomIds.push(room.id);
    assert.ok(room?.id);
    roomId = room.id;
    assert.equal(room.owner_id, user.id);
    assert.equal(room.is_public, false);
    const memberships = successful(await guest.from("room_members").select("user_id,role").eq("room_id", roomId));
    assert.deepEqual(memberships, [{ user_id: user.id, role: "owner" }]);
  });
  await check("nonmember_room_token_request_denied", async () => {
    const response = await localRequest(baseUrl, session.access_token, randomUUID());
    assert.equal(response.status, 403);
    assert.equal((await response.json()).token, undefined);
  });

  let credentials;
  await check("member_receives_app_room_token", async () => {
    const response = await localRequest(baseUrl, session.access_token, roomId);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    credentials = await response.json();
    assert.ok(credentials.token);
    assert.equal(credentials.serverUrl, livekitUrl);
  });
  await check("signed_token_has_only_room_scoped_media_grants", async () => {
    const claims = await new TokenVerifier(apiKey, apiSecret).verify(credentials.token);
    assert.equal(claims.sub, user.id);
    assert.equal(claims.video.room, roomId);
    assert.equal(claims.video.roomJoin, true);
    assert.equal(claims.video.canSubscribe, true);
    assert.equal(claims.video.canPublish, true);
    assert.equal(claims.video.canPublishData, true);
    for (const grant of ["roomAdmin", "roomCreate", "roomList", "roomRecord", "ingressAdmin", "destinationRoom"]) {
      assert.equal(claims.video[grant], undefined);
    }
    assert.deepEqual(claims.video.canPublishSources, ["microphone", "screen_share", "screen_share_audio"]);
    assert.ok(claims.exp > claims.nbf && claims.exp - claims.nbf <= 600);
  });
  await check("disposable_livekit_room_does_not_preexist", async () => {
    assert.deepEqual(await service.listRooms([roomId]), []);
  });
  await check("app_token_joins_livekit_signaling_without_tracks", async () => {
    livekitRoomMayExist = true;
    await joinSignaling(credentials.serverUrl, credentials.token, user.id);
  });
  await check("livekit_server_sees_only_test_identity_without_tracks", async () => {
    const participants = await service.listParticipants(roomId);
    assert.equal(participants.length, 1);
    assert.equal(participants[0].identity, user.id);
    assert.equal(participants[0].tracks.length, 0);
  });
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.failure = { step, type: error instanceof assert.AssertionError ? "assertion" : "operation" };
  process.exitCode = 1;
} finally {
  if (socket) {
    try { socket.close(1000, "Smoke test complete"); } catch { /* Cleanup below also removes the room. */ }
  }
  if (service && roomId && livekitRoomMayExist) {
    try {
      const rooms = await service.listRooms([roomId]);
      if (rooms.length) await service.deleteRoom(roomId);
      assert.deepEqual(await service.listRooms([roomId]), []);
      report.cleanup.livekitRoomDeleted = true;
    } catch {
      report.cleanup.livekitRoomDeleted = false;
      report.status = "failed";
      process.exitCode = 1;
    }
  }
  if (guest) {
    try {
      const { error } = await guest.auth.signOut({ scope: "global" });
      await guest.removeAllChannels();
      guest.realtime.disconnect();
      report.cleanup.sessionsRevoked = !error;
    } catch {
      report.cleanup.sessionsRevoked = false;
    }
    if (!report.cleanup.sessionsRevoked) {
      report.status = "failed";
      process.exitCode = 1;
    }
  }
  report.finishedAt = new Date().toISOString();
  await saveReport();
  console.log(JSON.stringify(report, null, 2));
}
