import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SHORTCUTS, comboFromEvent, formatCombo, readSettings } from "../src/lib/settings";
import { livekitHttpUrl, moderationRequestSchema } from "../src/lib/validation";

const key = (code: string, key: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  ({ code, key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test("shortcut combos use the physical key, so other keyboard layouts still match", () => {
  assert.equal(comboFromEvent(key("KeyM", "م")), "m");
  assert.equal(comboFromEvent(key("KeyS", "S", { shiftKey: true })), "shift+s");
  assert.equal(comboFromEvent(key("KeyD", "d", { ctrlKey: true, shiftKey: true })), "ctrl+shift+d");
  assert.equal(comboFromEvent(key("ShiftLeft", "Shift", { shiftKey: true })), null);
  assert.deepEqual(formatCombo("ctrl+shift+s"), ["Ctrl", "Shift", "S"]);
});

test("settings from older versions and bad values fall back to safe defaults", () => {
  const legacy = readSettings({ input: "mic-1", noiseCancellation: false, shortcuts: { mic: "ctrl+m", chat: 42, hand: "has space" } });
  assert.equal(legacy.inputDeviceId, "mic-1");
  assert.equal(legacy.noise, "off");
  assert.equal(legacy.shortcuts.mic, "ctrl+m");
  assert.equal(legacy.shortcuts.chat, DEFAULT_SHORTCUTS.chat);
  assert.equal(legacy.shortcuts.hand, DEFAULT_SHORTCUTS.hand);
  assert.equal(readSettings({ noise: "max", videoQuality: "4k" }).videoQuality, "720");
});

test("moderation requests only accept known actions on a real user id", () => {
  const roomId = "6f1c1f3e-2c1a-4f6e-9a7b-1c2d3e4f5a6b";
  assert.equal(moderationRequestSchema.safeParse({ roomId, identity: roomId, action: "mute" }).success, true);
  assert.equal(moderationRequestSchema.safeParse({ roomId, identity: roomId, action: "ban" }).success, false);
  assert.equal(moderationRequestSchema.safeParse({ roomId, identity: "not-a-user", action: "remove" }).success, false);
  assert.equal(livekitHttpUrl("wss://demo.livekit.cloud"), "https://demo.livekit.cloud");
});

test("desktop global shortcuts convert to Tauri's format and need a real modifier", async () => {
  const { comboToAccelerator, formatAccelerator, hasModifier } = await import("../src/lib/desktop");
  assert.equal(comboToAccelerator("ctrl+shift+m"), "Control+Shift+KeyM");
  assert.equal(comboToAccelerator("alt+space"), "Alt+Space");
  assert.equal(comboToAccelerator("ctrl+alt+5"), "Control+Alt+Digit5");
  assert.equal(comboToAccelerator("meta+f9"), "Super+F9");
  assert.deepEqual(formatAccelerator("Control+Shift+KeyM"), ["Ctrl", "Shift", "M"]);
  assert.equal(hasModifier("ctrl+m"), true);
  assert.equal(hasModifier("shift+m"), false);
  assert.equal(hasModifier("m"), false);
});
