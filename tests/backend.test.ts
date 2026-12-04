import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../src/app/api/livekit/route";
import { createRoomSchema, messageSchema, parseMeetingReference, readBearerToken, readMeetingLink, tokenAvailability, tokenRequestSchema } from "../src/lib/validation";

const roomId = "9e01ad62-713b-46c0-a216-0a437af39cb1";

test("meeting entry accepts existing invite links, public links and pasted codes", () => {
  assert.deepEqual(parseMeetingReference(` https://orbit.example/?invite=${roomId} `), { kind: "invite", value: roomId });
  assert.deepEqual(parseMeetingReference(`https://orbit.example/?room=${roomId}`), { kind: "room", value: roomId });
  assert.deepEqual(parseMeetingReference(roomId.toUpperCase()), { kind: "code", value: roomId });
  assert.deepEqual(readMeetingLink(new URLSearchParams("invite=")), { kind: "invite", value: "" });
  assert.equal(parseMeetingReference("https://orbit.example/"), null);
  assert.equal(parseMeetingReference("javascript:example?invite=123"), null);
});

test("voice endpoint refuses unauthenticated calls before reading upstream configuration", async () => {
  const response = await POST(new Request("http://localhost/api/livekit", { method: "POST", body: JSON.stringify({ roomId }) }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Sign in before joining a voice room." });
});

test("voice endpoint rejects arbitrary grants and room names before any token can be minted", async () => {
  for (const body of [{ roomId: "private-room" }, { roomId, roomAdmin: true }, { roomId, identity: "someone-else" }]) {
    const response = await POST(new Request("http://localhost/api/livekit", {
      method: "POST", headers: { authorization: "Bearer sample.token.value", "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).token, undefined);
  }
});

test("malformed JSON receives a clean validation error", async () => {
  const response = await POST(new Request("http://localhost/api/livekit", {
    method: "POST", headers: { authorization: "Bearer sample.token.value" }, body: "{",
  }));
  assert.equal(response.status, 400);
});

test("public configuration exposes only readiness booleans", async () => {
  const readiness = tokenAvailability({
    LIVEKIT_URL: "wss://example.invalid", LIVEKIT_API_KEY: "private-api-key", LIVEKIT_API_SECRET: "server-secret",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
  });
  assert.deepEqual(readiness, { livekitConfigured: true, supabaseConfigured: true });
  assert.equal(JSON.stringify(readiness).includes("server-secret"), false);
  const response = GET();
  const publicData = await response.json();
  assert.deepEqual(Object.keys(publicData).sort(), ["livekitConfigured", "supabaseConfigured"]);
  assert.equal(typeof publicData.livekitConfigured, "boolean");
  assert.equal(typeof publicData.supabaseConfigured, "boolean");
});

test("untrusted text is bounded and cannot override room ownership", () => {
  assert.equal(messageSchema.safeParse("   ").success, false);
  assert.equal(messageSchema.safeParse("x".repeat(2001)).success, false);
  assert.equal(messageSchema.parse("  سلام، hello 👋  "), "سلام، hello 👋");
  assert.equal(createRoomSchema.safeParse({ name: "Hello", description: "", category: "voice", isPrivate: true, owner_id: "other-user" }).success, false);
  assert.equal(tokenRequestSchema.safeParse({ roomId }).success, true);
});

test("Supabase rooms remain ready without LiveKit while voice requests are unavailable", async () => {
  const keys = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;
  const originals = keys.map((key) => process.env[key]);
  delete process.env.LIVEKIT_URL;
  delete process.env.LIVEKIT_API_KEY;
  delete process.env.LIVEKIT_API_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  try {
    assert.deepEqual(await GET().json(), { livekitConfigured: false, supabaseConfigured: true });
    const response = await POST(new Request("http://localhost/api/livekit", {
      method: "POST", headers: { authorization: "Bearer sample.token.value", "content-type": "application/json" }, body: JSON.stringify({ roomId }),
    }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).token, undefined);
  } finally {
    keys.forEach((key, i) => { if (originals[i] === undefined) delete process.env[key]; else process.env[key] = originals[i]; });
  }
});

test("ambiguous authorization headers cannot be forwarded upstream", () => {
  assert.equal(readBearerToken("Bearer one, Bearer two"), null);
  assert.equal(readBearerToken("Basic example"), null);
  assert.equal(readBearerToken(`Bearer ${"a".repeat(8200)}`), null);
  assert.equal(readBearerToken("Bearer one.two.three"), "one.two.three");
});

test("a verified user still needs membership and receives only room-scoped media grants", async () => {
  const originalFetch = globalThis.fetch;
  const keys = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;
  const originals = keys.map((key) => process.env[key]);
  process.env.LIVEKIT_URL = "wss://livekit.example.invalid";
  process.env.LIVEKIT_API_KEY = "test-api-key";
  process.env.LIVEKIT_API_SECRET = "test-secret-for-token-generation-only";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";

  const userId = "77fbc874-36ca-414a-bca4-c3873dca18ec";
  let allowMembership = false;
  let validSession = true;
  let membershipLookups = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.hostname, "supabase.example.invalid");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer sample.token.value");
    if (url.pathname === "/auth/v1/user") {
      if (!validSession) return Response.json({ message: "expired private upstream detail" }, { status: 401 });
      return Response.json({
        id: userId, aud: "authenticated", app_metadata: {}, user_metadata: { display_name: "Orbit guest" }, created_at: new Date().toISOString(),
      });
    }
    assert.equal(url.pathname, "/rest/v1/room_members");
    assert.equal(url.searchParams.get("room_id"), `eq.${roomId}`);
    assert.equal(url.searchParams.get("user_id"), `eq.${userId}`);
    membershipLookups++;
    return Response.json(allowMembership ? [{ room_id: roomId }] : []);
  };

  const request = () => new Request("http://localhost/api/livekit", {
    method: "POST", headers: { authorization: "Bearer sample.token.value", "content-type": "application/json" }, body: JSON.stringify({ roomId }),
  });

  try {
    const denied = await POST(request());
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).token, undefined);

    validSession = false;
    const expired = await POST(request());
    assert.equal(expired.status, 401);
    assert.equal(membershipLookups, 1, "An invalid session must not reach the membership query");
    assert.equal(JSON.stringify(await expired.json()).includes("private upstream detail"), false);

    validSession = true;
    allowMembership = true;
    const granted = await POST(request());
    assert.equal(granted.status, 200);
    const data = await granted.json();
    assert.equal(data.serverUrl, "wss://livekit.example.invalid");
    const claims = JSON.parse(Buffer.from(data.token.split(".")[1], "base64url").toString("utf8"));
    assert.equal(claims.sub, userId);
    assert.equal(claims.video.room, roomId);
    assert.equal(claims.video.roomJoin, true);
    assert.equal(claims.video.roomAdmin, undefined);
    assert.equal(claims.video.roomCreate, undefined);
    assert.deepEqual(claims.video.canPublishSources, ["microphone", "camera", "screen_share", "screen_share_audio"]);
    assert.ok(claims.exp - claims.nbf <= 600, "Join tokens must expire within ten minutes");
    assert.equal(JSON.stringify(data).includes("test-secret-for-token-generation-only"), false);
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, i) => { if (originals[i] === undefined) delete process.env[key]; else process.env[key] = originals[i]; });
  }
});
