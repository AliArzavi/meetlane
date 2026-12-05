import { test } from "node:test";
import assert from "node:assert/strict";
import { ASSETS, detectPlatform, formatSize, parseRelease } from "../src/lib/releases";

test("release data keeps only known Orbit Meet files from GitHub", () => {
  const release = parseRelease({
    tag_name: "v0.2.0",
    published_at: "2026-12-05T10:00:00Z",
    html_url: "https://github.com/AliArzavi/voice-chat/releases/tag/v0.2.0",
    assets: [
      { name: ASSETS.windowsSetup, size: 1_700_000, browser_download_url: `https://github.com/AliArzavi/voice-chat/releases/download/v0.2.0/${ASSETS.windowsSetup}` },
      { name: "something-else.zip", size: 1, browser_download_url: "https://github.com/x/y/z.zip" },
      { name: ASSETS.androidApk, size: 9, browser_download_url: "https://evil.example/app.apk" },
    ],
  });
  assert.equal(release?.version, "0.2.0");
  assert.deepEqual(Object.keys(release?.assets ?? {}), [ASSETS.windowsSetup]);
  assert.equal(parseRelease({ tag_name: "v1", draft: true, assets: [] }), null);
  assert.equal(parseRelease({ message: "Not Found" } as never), null);
});

test("the download page recognises the visitor's device", () => {
  assert.equal(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)", "MacIntel", 0), "mac");
  assert.equal(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), "ios");
  assert.equal(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "ios");
  assert.equal(detectPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9)"), "android");
  assert.equal(detectPlatform("Mozilla/5.0 (X11; Ubuntu; Linux x86_64)"), "linux");
  assert.equal(formatSize(1_717_986), "1.6 MB");
});
