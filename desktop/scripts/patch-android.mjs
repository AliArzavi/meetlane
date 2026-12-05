// Adds what Orbit Meet needs to the generated Android project (src-tauri/gen/android):
// microphone and camera permissions for meetings. Run after `tauri android init`.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml");

const PERMISSIONS = [
  "android.permission.INTERNET",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.BLUETOOTH_CONNECT",
];
// Optional hardware: the app still installs on devices without a camera.
const FEATURES = ["android.hardware.camera", "android.hardware.microphone"];

let xml = await readFile(manifestPath, "utf8");
const lines = [];
for (const permission of PERMISSIONS) {
  if (!xml.includes(`"${permission}"`)) lines.push(`    <uses-permission android:name="${permission}" />`);
}
for (const feature of FEATURES) {
  if (!xml.includes(`"${feature}"`)) lines.push(`    <uses-feature android:name="${feature}" android:required="false" />`);
}
if (lines.length) {
  const open = xml.match(/<manifest\b[^>]*>/);
  if (!open) throw new Error("AndroidManifest.xml has no <manifest> element.");
  const at = open.index + open[0].length;
  xml = `${xml.slice(0, at)}\n${lines.join("\n")}${xml.slice(at)}`;
  await writeFile(manifestPath, xml);
}
console.log(`AndroidManifest.xml: added ${lines.length} entr${lines.length === 1 ? "y" : "ies"}.`);
