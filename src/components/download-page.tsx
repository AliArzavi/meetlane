"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AppWindow, Bell, Check, ChevronDown, Download, ExternalLink, Globe, Keyboard, Laptop, Link2, Mic, Monitor,
  PictureInPicture2, Share, Smartphone, SquarePlus, TabletSmartphone, Terminal,
} from "lucide-react";
import { ASSETS, RELEASES_URL, detectPlatform, formatSize, type AssetName, type LatestRelease, type PlatformId } from "@/lib/releases";
import { cn } from "@/lib/utils";
import { RoomPreview } from "./meeting-entry";
import { BrandLogo, BrandMark } from "./meeting-ui";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface FileLink { asset: AssetName; label: string; note: string }

interface Platform {
  id: PlatformId;
  name: string;
  icon: typeof Monitor;
  requirement: string;
  files: FileLink[];
  steps: ReactNode[];
}

const PLATFORMS: Platform[] = [
  {
    id: "windows", name: "Windows", icon: Monitor, requirement: "Windows 10 or 11, 64-bit",
    files: [
      { asset: ASSETS.windowsSetup, label: "Download for Windows", note: "Installer, no admin rights needed" },
      { asset: ASSETS.windowsMsi, label: "MSI package", note: "For IT teams" },
    ],
    steps: ["Open the installer you downloaded.", <>If Windows SmartScreen appears, choose <b>More info</b>, then <b>Run anyway</b>.</>, "Meetlane opens when the install finishes."],
  },
  {
    id: "mac", name: "macOS", icon: Laptop, requirement: "macOS 11 or later, Apple silicon and Intel",
    files: [{ asset: ASSETS.macDmg, label: "Download for Mac", note: "Universal app" }],
    steps: ["Open the .dmg and drag Meetlane to Applications.", <>The first time, right-click Meetlane and choose <b>Open</b>, or use <b>System Settings → Privacy &amp; Security → Open Anyway</b>.</>, "Allow the microphone when macOS asks."],
  },
  {
    id: "linux", name: "Linux", icon: Terminal, requirement: "Ubuntu, Debian, Fedora and more, x86-64",
    files: [
      { asset: ASSETS.linuxAppImage, label: "Download AppImage", note: "Runs on most distributions" },
      { asset: ASSETS.linuxDeb, label: ".deb", note: "Ubuntu, Debian, Mint" },
      { asset: ASSETS.linuxRpm, label: ".rpm", note: "Fedora, openSUSE" },
    ],
    steps: [<>AppImage: make it executable with <code>chmod +x</code>, then open it.</>, <>.deb or .rpm: open it in your software center, or run <code>sudo apt install ./Meetlane-Linux-amd64.deb</code>.</>],
  },
  {
    id: "android", name: "Android", icon: Smartphone, requirement: "Android 8 or later",
    files: [{ asset: ASSETS.androidApk, label: "Download for Android", note: "APK" }],
    steps: ["Open the APK you downloaded.", <>If Android asks, allow your browser to <b>install unknown apps</b>.</>, "Tap Install, then Open."],
  },
  {
    id: "ios", name: "iPhone and iPad", icon: TabletSmartphone, requirement: "iOS 16.4 or later, in Safari",
    files: [],
    steps: [<>Open this page in <b>Safari</b>.</>, <>Tap <b>Share</b> <Share size={14} className="dl-inline-icon" />.</>, <>Choose <b>Add to Home Screen</b> <SquarePlus size={14} className="dl-inline-icon" />, then <b>Add</b>.</>],
  },
  {
    id: "web", name: "Web browser", icon: Globe, requirement: "Chrome, Edge, Safari or Firefox",
    files: [],
    steps: ["Nothing to install: open Meetlane and start a meeting.", "In Chrome or Edge you can also install it from the address bar."],
  },
];

const FEATURES = [
  { icon: Keyboard, title: "Mute from any app", text: "Ctrl+Shift+M mutes you even when another window is in front." },
  { icon: Mic, title: "Push to talk", text: "Hold a shortcut to speak and let go to mute. You choose the keys." },
  { icon: AppWindow, title: "Stays in your tray", text: "Close the window and the call keeps going. Mute or leave from the tray." },
  { icon: PictureInPicture2, title: "Mini window", text: "A small call window that stays on top while you work." },
  { icon: Bell, title: "Notifications", text: "See when someone joins, asks to get in, raises a hand or messages." },
  { icon: Link2, title: "Opens meeting links", text: "Invite links open straight in the app, ready to join." },
];

const FAQ = [
  { q: "Is Meetlane free?", a: "Yes. Meetlane and all of its apps are free." },
  { q: "Why does my computer warn me during install?", a: "The apps aren’t signed with a paid code-signing certificate yet, so Windows and macOS show a one-time warning. The install steps for each platform show how to continue." },
  { q: "Do I need to update the app?", a: "The meeting screens update by themselves whenever Meetlane improves. You only download a new version for changes to the app itself." },
  { q: "Is there an App Store app for iPhone?", a: "Not yet. Adding Meetlane to your Home Screen from Safari gives you a full-screen app with its own icon, voice and video." },
];

function useDetectedPlatform() {
  const [platform, setPlatform] = useState<PlatformId | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    setPlatform(detectPlatform(nav.userAgent, nav.userAgentData?.platform || nav.platform || "", nav.maxTouchPoints || 0));
  }, []);
  return platform;
}

function useInstallPrompt() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") setInstalled(true);
    setPrompt(null);
  };
  return { canInstall: Boolean(prompt), installed, install };
}

function releaseDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

/* ───────────── One row per platform ───────────── */

function PlatformRow({ platform, release, current, install }: { platform: Platform; release: LatestRelease | null; current: boolean; install: ReturnType<typeof useInstallPrompt> }) {
  const Icon = platform.icon;
  const [main, ...more] = platform.files;
  const mainAsset = main ? release?.assets[main.asset] : undefined;

  let action: ReactNode = null;
  if (main && mainAsset) action = <a className="dl-get" href={mainAsset.url} download><Download size={17} />Download<span>{formatSize(mainAsset.size)}</span></a>;
  else if (main) action = <span className="dl-soon">Coming soon</span>;
  else if (platform.id === "web") action = <Link className="dl-get" href="/">Open Meetlane</Link>;

  return <li id={`get-${platform.id}`} className={cn("dl-row", current && "is-current")}>
    <span className="dl-row-icon"><Icon size={22} /></span>
    <div className="dl-row-copy">
      <h3>{platform.name}{current && <span className="dl-you">Your device</span>}</h3>
      <p>{platform.requirement}</p>
      {more.some((file) => release?.assets[file.asset]) && <p className="dl-more">Also: {more.map((file) => { const asset = release?.assets[file.asset]; return asset ? <a key={file.asset} href={asset.url} download>{file.label}</a> : null; })}</p>}
    </div>
    <div className="dl-row-action">
      {platform.id === "android" && install.canInstall && <button className="dl-get is-quiet" onClick={() => void install.install()}>Install from Chrome</button>}
      {platform.id === "web" && install.canInstall && <button className="dl-get is-quiet" onClick={() => void install.install()}>Install</button>}
      {action}
    </div>
    <details className="dl-steps" open={platform.id === "ios" || undefined}>
      <summary>How to install<ChevronDown size={16} /></summary>
      <ol>{platform.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    </details>
  </li>;
}

/* ───────────── Page ───────────── */

export function DownloadPage({ release }: { release: LatestRelease | null }) {
  const detected = useDetectedPlatform();
  const install = useInstallPrompt();
  const current = PLATFORMS.find((platform) => platform.id === detected) ?? null;
  const primaryFile = current?.files[0];
  const primaryAsset = primaryFile ? release?.assets[primaryFile.asset] : undefined;
  const ordered = current ? [current, ...PLATFORMS.filter((platform) => platform.id !== current.id)] : PLATFORMS;

  let cta: ReactNode;
  if (primaryFile && primaryAsset) cta = <a className="btn-new dl-cta" href={primaryAsset.url} download><Download size={20} />{primaryFile.label}</a>;
  else if (detected === "ios") cta = <a className="btn-new dl-cta" href="#get-ios"><SquarePlus size={20} />Add to Home Screen</a>;
  else if (install.canInstall) cta = <button className="btn-new dl-cta" onClick={() => void install.install()}><Download size={20} />Install Meetlane</button>;
  else cta = <Link className="btn-new dl-cta" href="/">Open Meetlane in your browser</Link>;

  const meta = primaryAsset && release
    ? `Version ${release.version}${primaryAsset.size ? `, ${formatSize(primaryAsset.size)}` : ""}${release.publishedAt ? `. Released ${releaseDate(release.publishedAt)}.` : ""}`
    : current?.files.length && !release ? `The ${current.name} app is on its way. Until then, Meetlane works fully in your browser.` : "";

  return <div className="dl-page">
    <header className="dl-header">
      <Link href="/" className="brand-link" aria-label="Meetlane home"><BrandLogo /></Link>
      <Link className="pill-button outline" href="/">Open Meetlane</Link>
    </header>

    <main>
      <section className="dl-hero" aria-labelledby="dl-title">
        <div className="dl-hero-copy">
          <h1 id="dl-title">Meetlane on every device.</h1>
          <p className="dl-lead">Get the app for your computer or phone. Mute from any app, keep calls running in your tray and see who’s asking to join.</p>
          <div className="dl-cta-row">
            {cta}
            <a className="dl-other" href="#all">All platforms<ChevronDown size={17} /></a>
          </div>
          {meta && <p className="dl-meta">{meta}</p>}
          {install.installed && <p className="dl-meta dl-installed"><Check size={16} />Meetlane is installed on this device.</p>}
        </div>
        <div className="dl-devices" aria-hidden="true">
          <div className="dl-laptop"><div className="dl-laptop-bar"><i /><i /><i /></div><RoomPreview /></div>
          <div className="dl-phone">
            <div className="dl-phone-screen">
              <span className="dl-phone-avatar">S</span>
              <strong>Sara Kim</strong>
              <small>Speaking</small>
              <div className="dl-phone-bar"><span /><span /><span className="is-leave" /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="dl-section" id="all" aria-labelledby="all-title">
        <div className="dl-section-head">
          <h2 id="all-title">Downloads</h2>
          {release ? <p>Version {release.version}{release.publishedAt ? `, released ${releaseDate(release.publishedAt)}` : ""}. <a href={release.pageUrl} target="_blank" rel="noreferrer">Release notes<ExternalLink size={13} /></a></p>
            : <p>The computer and Android apps are coming soon. Meetlane already works in every modern browser and installs on iPhone from Safari.</p>}
        </div>
        <ul className="dl-list">{ordered.map((platform) => <PlatformRow key={platform.id} platform={platform} release={release} current={platform.id === detected} install={install} />)}</ul>
      </section>

      <section className="dl-section" aria-labelledby="features-title">
        <div className="dl-section-head">
          <h2 id="features-title">What the app adds</h2>
          <p>Everything from the browser, plus the things a browser tab can’t do.</p>
        </div>
        <ul className="dl-features">{FEATURES.map((feature) => { const Icon = feature.icon; return <li key={feature.title}>
          <Icon size={20} />
          <h3>{feature.title}</h3>
          <p>{feature.text}</p>
        </li>; })}</ul>
      </section>

      <section className="dl-section dl-faq" aria-labelledby="faq-title">
        <div className="dl-section-head"><h2 id="faq-title">Questions</h2></div>
        {FAQ.map((item) => <details key={item.q}><summary>{item.q}<ChevronDown size={18} /></summary><p>{item.a}</p></details>)}
      </section>
    </main>

    <footer className="dl-footer">
      <span><BrandMark size={14} />Meetlane</span>
      <span>{release && <a href={RELEASES_URL} target="_blank" rel="noreferrer">All releases</a>}<Link href="/">Start a meeting</Link></span>
    </footer>
  </div>;
}
