/**
 * Orbit Meet app downloads, published by .github/workflows/release.yml to GitHub Releases.
 *
 * The workflow gives every file a fixed name (no version in it), so
 * `releases/latest/download/<name>` always points at the newest build.
 */

export const RELEASE_REPO = "AliArzavi/voice-chat";
export const RELEASES_URL = `https://github.com/${RELEASE_REPO}/releases`;

export type PlatformId = "windows" | "mac" | "linux" | "android" | "ios" | "web";

export const ASSETS = {
  windowsSetup: "OrbitMeet-Windows-x64-Setup.exe",
  windowsMsi: "OrbitMeet-Windows-x64.msi",
  macDmg: "OrbitMeet-macOS-Universal.dmg",
  linuxAppImage: "OrbitMeet-Linux-x86_64.AppImage",
  linuxDeb: "OrbitMeet-Linux-amd64.deb",
  linuxRpm: "OrbitMeet-Linux-x86_64.rpm",
  androidApk: "OrbitMeet-Android.apk",
} as const;

export type AssetName = (typeof ASSETS)[keyof typeof ASSETS];

export interface ReleaseAsset {
  name: string;
  size: number;
  url: string;
}

export interface LatestRelease {
  version: string;
  publishedAt: string;
  pageUrl: string;
  assets: Partial<Record<AssetName, ReleaseAsset>>;
}

interface GitHubRelease {
  tag_name?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  draft?: unknown;
  assets?: { name?: unknown; size?: unknown; browser_download_url?: unknown }[];
}

const KNOWN = new Set<string>(Object.values(ASSETS));

/** Turns GitHub's release JSON into what the download page needs, or null if it isn't usable. */
export function parseRelease(data: GitHubRelease | null | undefined): LatestRelease | null {
  if (!data || data.draft === true || typeof data.tag_name !== "string") return null;
  const assets: LatestRelease["assets"] = {};
  for (const asset of data.assets ?? []) {
    if (typeof asset.name !== "string" || !KNOWN.has(asset.name)) continue;
    if (typeof asset.browser_download_url !== "string" || !asset.browser_download_url.startsWith("https://github.com/")) continue;
    assets[asset.name as AssetName] = { name: asset.name, size: typeof asset.size === "number" ? asset.size : 0, url: asset.browser_download_url };
  }
  if (!Object.keys(assets).length) return null;
  return {
    version: data.tag_name.replace(/^v/, ""),
    publishedAt: typeof data.published_at === "string" ? data.published_at : "",
    pageUrl: typeof data.html_url === "string" ? data.html_url : RELEASES_URL,
    assets,
  };
}

/**
 * The newest public release, refreshed every 15 minutes. Returns null while there is
 * none (or the repository is private), and the page then shows "coming soon".
 */
export async function getLatestRelease(): Promise<LatestRelease | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "orbit-meet-site" },
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    return parseRelease((await response.json()) as GitHubRelease);
  } catch {
    return null;
  }
}

/** Best guess at the visitor's device, from the browser's user agent. */
export function detectPlatform(userAgent: string, platform = "", maxTouchPoints = 0): PlatformId {
  const ua = userAgent.toLowerCase();
  const plat = platform.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (plat.includes("mac") && maxTouchPoints > 1)) return "ios";
  if (ua.includes("android")) return "android";
  if (plat.includes("win") || ua.includes("windows")) return "windows";
  if (plat.includes("mac") || ua.includes("mac os")) return "mac";
  if (plat.includes("linux") || ua.includes("linux") || ua.includes("x11")) return "linux";
  return "web";
}

export function formatSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
