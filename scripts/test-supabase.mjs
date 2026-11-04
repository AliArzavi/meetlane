// Live integration test. Creates disposable guests/rooms and prints only
// non-secret cleanup identifiers. Run: node scripts/test-supabase.mjs
// Sessions are revoked automatically. Remove only the reported test room/user
// IDs afterward with an administrative connection; no admin key is used here.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";

try { loadEnvFile(".env.local"); } catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const runId = randomUUID();
const marker = `orbit-smoke:${runId}`;
const report = {
  status: "running",
  startedAt: new Date().toISOString(),
  checks: [],
  realtime: { waitForPostgres: true, events: [] },
  cleanup: { runId, userIds: [], roomIds: [] },
};
const clients = [];
let step = "configuration";
let channel;
let realtimeClient;
let lastErrorCode;

function client(url, key) {
  const value = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  clients.push(value);
  return value;
}

function checked(name) {
  report.checks.push({ name, passed: true });
}

async function saveReport() {
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/supabase-smoke-result.json", `${JSON.stringify(report, null, 2)}\n`);
}

function success(result) {
  if (result.error) {
    lastErrorCode = result.error.code;
    throw new Error("Supabase operation failed");
  }
  return result.data;
}

function denied(result) {
  lastErrorCode = result.error?.code;
  assert.equal(result.error?.code, "42501", "Expected a permission/RLS denial");
  lastErrorCode = undefined;
}

async function check(name, action) {
  step = name;
  lastErrorCode = undefined;
  await action();
  checked(name);
  // Preserve non-secret cleanup identifiers if the test is interrupted later.
  await saveReport();
}

function waitFor(promise, milliseconds, label) {
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error(label)), milliseconds);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timeout));
}

function safeRealtimeText(value) {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  let text = String(value);
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (key) text = text.split(key).join("[REDACTED]");
  return text
    .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+\b/g, "[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+){1,2}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .slice(0, 500);
}

function recordRealtime(event, fields) {
  if (report.realtime.events.length >= 20) return;
  report.realtime.events.push({
    event,
    ...Object.fromEntries(Object.entries(fields).flatMap(([name, value]) => {
      const text = safeRealtimeText(value);
      return text === undefined ? [] : [[name, text]];
    })),
  });
}

try {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.ok(url && key, "Supabase environment is missing");
  assert.ok(key.startsWith("sb_publishable_"), "Use a publishable client key");
  const noSession = client(url, key);
  const guestA = client(url, key);
  const guestB = client(url, key);

  for (const table of ["rooms", "room_members", "messages"]) {
    await check(`no_session_${table}_denied`, async () => {
      denied(await noSession.from(table).select("*").limit(1));
    });
  }
  await check("no_session_room_creation_denied", async () => {
    denied(await noSession.rpc("create_room", {
      p_name: "Denied smoke room", p_description: marker, p_category: "voice", p_is_private: true,
    }));
  });
  await check("no_session_invitation_denied", async () => {
    denied(await noSession.rpc("accept_room_invite", { p_code: randomUUID() }));
  });

  let userA;
  let userB;
  for (const [label, guest] of [["a", guestA], ["b", guestB]]) {
    await check(`guest_${label}_anonymous_authentication`, async () => {
      const { user, session } = success(await guest.auth.signInAnonymously({
        options: { data: { display_name: `Orbit smoke ${label.toUpperCase()}`, orbit_smoke_run: runId } },
      }));
      if (user?.id) report.cleanup.userIds.push(user.id);
      assert.ok(session?.access_token && user?.is_anonymous);
      assert.equal(user.aud, "authenticated");
      if (label === "a") userA = user; else userB = user;
    });
  }
  assert.notEqual(userA.id, userB.id);

  let publicRoom;
  let privateRoom;
  for (const isPrivate of [false, true]) {
    await check(`${isPrivate ? "private" : "public"}_room_creation`, async () => {
      const rows = success(await guestA.rpc("create_room", {
        p_name: `Orbit smoke ${isPrivate ? "private" : "public"} ${runId.slice(0, 8)}`,
        p_description: marker, p_category: "voice", p_is_private: isPrivate,
      }));
      const room = Array.isArray(rows) ? rows[0] : rows;
      assert.ok(room?.id);
      report.cleanup.roomIds.push(room.id);
      assert.equal(room.owner_id, userA.id);
      assert.equal(room.is_public, !isPrivate);
      if (isPrivate) privateRoom = room; else publicRoom = room;
      const membership = success(await guestA.from("room_members")
        .select("user_id,role").eq("room_id", room.id));
      assert.deepEqual(membership, [{ user_id: userA.id, role: "owner" }]);
    });
  }

  await check("authenticated_direct_room_insert_denied", async () => {
    denied(await guestB.from("rooms").insert({ name: "Denied direct room", description: marker, owner_id: userB.id }));
  });
  await check("public_listing_hides_private_rooms", async () => {
    const rows = success(await guestB.from("rooms").select("id").in("id", [publicRoom.id, privateRoom.id]));
    assert.deepEqual(rows, [{ id: publicRoom.id }]);
  });
  await check("public_owner_role_forgery_denied", async () => {
    denied(await guestB.from("room_members").insert({ room_id: publicRoom.id, user_id: userB.id, role: "owner" }));
  });
  await check("membership_user_forgery_denied", async () => {
    denied(await guestB.from("room_members").insert({ room_id: publicRoom.id, user_id: randomUUID(), role: "member" }));
  });
  await check("private_room_uuid_alone_denied", async () => {
    denied(await guestB.from("room_members").insert({ room_id: privateRoom.id, user_id: userB.id, role: "member" }));
  });
  await check("public_message_without_membership_denied", async () => {
    denied(await guestB.from("messages").insert({ room_id: publicRoom.id, user_id: userB.id, author: "Smoke B", body: marker }));
  });
  await check("public_room_join", async () => {
    success(await guestB.from("room_members").insert({ room_id: publicRoom.id, user_id: userB.id, role: "member" }));
    const own = success(await guestB.from("room_members").select("role").eq("room_id", publicRoom.id).eq("user_id", userB.id));
    assert.deepEqual(own, [{ role: "member" }]);
  });
  await check("message_user_forgery_denied", async () => {
    denied(await guestB.from("messages").insert({ room_id: publicRoom.id, user_id: userA.id, author: "Smoke forged", body: marker }));
  });

  let resolveEvent;
  const event = new Promise((resolve) => { resolveEvent = resolve; });
  let resolveSubscribed;
  let rejectSubscribed;
  const subscribed = new Promise((resolve, reject) => { resolveSubscribed = resolve; rejectSubscribed = reject; });
  // Attach a rejection handler immediately; subscription failures are awaited below.
  subscribed.catch(() => {});
  await check("realtime_subscription", async () => {
    const session = success(await guestB.auth.getSession()).session;
    await guestB.realtime.setAuth(session.access_token);
    realtimeClient = guestB;
    channel = guestB.channel(`orbit-smoke:${runId}`, {
      // SUBSCRIBED must mean Postgres is streaming before the first test insert.
      config: { postgres_changes_options: { wait: true, timeout: 15000 } },
    }).on("system", {}, (payload) => {
      recordRealtime("system", { extension: payload.extension, status: payload.status, message: payload.message });
    }).on("postgres_changes", {
      event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${publicRoom.id}`,
    }, (payload) => {
      if (payload.new.body === `${marker}:public`) resolveEvent(payload.new);
    }).subscribe((status, error) => {
      const cause = error?.cause && typeof error.cause === "object" ? error.cause : {};
      recordRealtime("subscription", {
        status, message: error?.message, code: cause.code, reason: cause.reason,
      });
      if (status === "SUBSCRIBED") resolveSubscribed();
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        rejectSubscribed(new Error("Realtime subscription failed"));
      }
    });
    await waitFor(subscribed, 20000, "Realtime subscription timed out");
  });
  let publicMessage;
  await check("public_message_send", async () => {
    publicMessage = success(await guestA.from("messages").insert({
      room_id: publicRoom.id, user_id: userA.id, author: "Smoke A", body: `${marker}:public`,
    }).select("id,room_id,user_id,body").single());
  });
  await check("realtime_message_received", async () => {
    const received = await waitFor(event, 20000, "Realtime message timed out");
    assert.equal(received.id, publicMessage.id);
    assert.equal(received.user_id, userA.id);
  });
  await check("public_message_history", async () => {
    const rows = success(await guestB.from("messages").select("id,body").eq("room_id", publicRoom.id));
    assert.deepEqual(rows, [{ id: publicMessage.id, body: `${marker}:public` }]);
  });

  let privateMessage;
  await check("private_message_send", async () => {
    privateMessage = success(await guestA.from("messages").insert({
      room_id: privateRoom.id, user_id: userA.id, author: "Smoke A", body: `${marker}:private`,
    }).select("id").single());
  });
  await check("outsider_private_history_hidden", async () => {
    assert.deepEqual(success(await guestB.from("messages").select("id").eq("room_id", privateRoom.id)), []);
  });
  await check("outsider_private_message_denied", async () => {
    denied(await guestB.from("messages").insert({ room_id: privateRoom.id, user_id: userB.id, author: "Smoke B", body: marker }));
  });
  await check("invalid_invitation_rejected", async () => {
    const result = await guestB.rpc("accept_room_invite", { p_code: randomUUID() });
    lastErrorCode = result.error?.code;
    assert.equal(result.error?.code, "P0001");
    lastErrorCode = undefined;
  });
  await check("private_invitation_acceptance", async () => {
    const rows = success(await guestB.rpc("accept_room_invite", { p_code: privateRoom.invite_code }));
    assert.equal(rows[0]?.id, privateRoom.id);
    assert.deepEqual(success(await guestB.from("messages").select("id").eq("room_id", privateRoom.id)), [{ id: privateMessage.id }]);
  });
  await check("private_member_message_send", async () => {
    success(await guestB.from("messages").insert({ room_id: privateRoom.id, user_id: userB.id, author: "Smoke B", body: `${marker}:reply` }));
    const rows = success(await guestA.from("messages").select("user_id").eq("room_id", privateRoom.id).eq("user_id", userB.id));
    assert.deepEqual(rows, [{ user_id: userB.id }]);
  });
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.failure = {
    step,
    type: error instanceof assert.AssertionError ? "assertion" : "operation",
    ...(typeof lastErrorCode === "string" && /^[A-Za-z0-9_]{1,50}$/.test(lastErrorCode) ? { code: lastErrorCode } : {}),
  };
  process.exitCode = 1;
} finally {
  if (channel && realtimeClient) await realtimeClient.removeChannel(channel).catch(() => {});
  const signouts = await Promise.allSettled(clients.map(async (value) => {
    const { error } = await value.auth.signOut({ scope: "global" });
    await value.removeAllChannels();
    value.realtime.disconnect();
    return !error;
  }));
  report.sessionsRevoked = signouts.every((result) => result.status === "fulfilled" && result.value);
  if (!report.sessionsRevoked) {
    report.status = "failed";
    process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  await saveReport();
  console.log(JSON.stringify(report, null, 2));
}
