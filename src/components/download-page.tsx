"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import {
  AppWindow, ArrowRight, Bell, Check, ChevronDown, Download, ExternalLink, Globe, Hand, Keyboard, Laptop, Link2, Mic, MicOff,
  Monitor, MonitorUp, PhoneOff, PictureInPicture2, RefreshCw, Share, ShieldCheck, Smartphone, Sparkles, SquarePlus, TabletSmartphone,
  Terminal, Video,
} from "lucide-react";
import { ASSETS, RELEASES_URL, detectPlatform, formatSize, type AssetName, type LatestRelease, type PlatformId } from "@/lib/releases";
import { cn } from "@/lib/utils";
import { Avatar, OrbitLogo } from "./meeting-ui";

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
    id: "windows", name: "Windows", icon: Monitor, requirement: "Windows 10 or 11 · 64-bit",
    files: [
      { asset: ASSETS.windowsSetup, label: "Download for Windows", note: "Installer · no admin needed" },
      { asset: ASSETS.windowsMsi, label: "MSI package", note: "For IT deployment" },
    ],
    steps: ["Open the downloaded installer.", <>If Windows SmartScreen appears, choose <b>More info</b> → <b>Run anyway</b>.</>, "Orbit Meet opens by itself when it’s done."],
  },
  {
    id: "mac", name: "macOS", icon: Laptop, requirement: "macOS 11 or later · Apple silicon & Intel",
    files: [{ asset: ASSETS.macDmg, label: "Download for Mac", note: "Universal app" }],
    steps: ["Open the .dmg and drag Orbit Meet to Applications.", <>The first time, right-click the app and choose <b>Open</b> (or <b>System Settings → Privacy &amp; Security → Open Anyway</b>).</>, "Allow the microphone when macOS asks."],
  },
  {
    id: "linux", name: "Linux", icon: Terminal, requirement: "Ubuntu, Debian, Fedora & more · x86-64",
    files: [
      { asset: ASSETS.linuxAppImage, label: "Download AppImage", note: "Runs on most distributions" },
      { asset: ASSETS.linuxDeb, label: ".deb package", note: "Ubuntu, Debian, Mint" },
      { asset: ASSETS.linuxRpm, label: ".rpm package", note: "Fedora, openSUSE" },
    ],
    steps: [<>AppImage: make it executable (<code>chmod +x</code>) and open it.</>, <>.deb / .rpm: open it with your software center, or <code>sudo apt install ./OrbitMeet-Linux-amd64.deb</code>.</>],
  },
  {
    id: "android", name: "Android", icon: Smartphone, requirement: "Android 8 or later",
    files: [{ asset: ASSETS.androidApk, label: "Download for Android", note: "APK · direct download" }],
    steps: ["Open the downloaded APK.", <>If Android asks, allow your browser to <b>install unknown apps</b>.</>, "Tap Install, then Open."],
  },
  {
    id: "ios", name: "iPhone & iPad", icon: TabletSmartphone, requirement: "iOS 16.4 or later · Safari",
    files: [],
    steps: [<>Open <b>this page in Safari</b>.</>, <>Tap <b>Share</b> <Share size={14} className="dl-inline-icon" /> at the bottom of the screen.</>, <>Choose <b>Add to Home Screen</b> <SquarePlus size={14} className="dl-inline-icon" />, then <b>Add</b>.</>],
  },
  {
    id: "web", name: "Web", icon: Globe, requirement: "Chrome, Edge, Safari or Firefox",
    files: [],
    steps: ["Nothing to install: open Orbit Meet and start a meeting.", "In Chrome or Edge you can also install it as an app from the address bar."],
  },
];

const FEATURES = [
  { icon: Keyboard, title: "Mute from anywhere", text: "Ctrl+Shift+M mutes you even when another app is in front.", tone: "blue" },
  { icon: Mic, title: "Push to talk", text: "Hold a key to speak, let go to mute. Pick any shortcut you like.", tone: "green" },
  { icon: AppWindow, title: "Lives in your tray", text: "Close the window and keep talking. Mute or leave from the tray icon.", tone: "yellow" },
  { icon: PictureInPicture2, title: "Mini window", text: "A small always-on-top call window while you work in other apps.", tone: "red" },
  { icon: Bell, title: "Smart notifications", text: "Know when someone joins, knocks, raises a hand or sends a message.", tone: "blue" },
  { icon: Link2, title: "Opens meeting links", text: "Invite links open straight in the app, ready to join.", tone: "green" },
] as const;

const FAQ = [
  { q: "Is it free?", a: "Yes. Orbit Meet and all of its apps are free to use." },
  { q: "Why does my computer warn me when I install it?", a: "The apps aren’t signed with a paid code-signing certificate yet, so Windows and macOS show a one-time warning. The steps on each download card get you past it." },
  { q: "Do I have to update the app?", a: "The meeting interface updates by itself every time Orbit Meet improves. You only download a new version for bigger changes to the app itself." },
  { q: "Is there an App Store version for iPhone?", a: "Not yet. Adding Orbit Meet to your Home Screen from Safari gives you a full-screen app with its own icon, voice and video." },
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
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/* ───────────── Hero art: a call window on a laptop and a phone ───────────── */

const CALL = [
  { name: "Sara Kim", talking: true },
  { name: "Leo Grant", muted: true },
  { name: "Mina Rahimi" },
  { name: "Tom Ade", hand: true },
];

function DeviceArt() {
  return <div className="dl-art" aria-hidden="true">
    <div className="dl-art-glow" />
    <div className="dl-window">
      <div className="dl-window-bar"><i /><i /><i /><span>Orbit Meet — Weekly sync</span></div>
      <div className="dl-call">
        {CALL.map((person, index) => <div key={person.name} className={cn("dl-tile", person.talking && "is-talking")} style={{ "--i": index } as CSSProperties}>
          <Avatar name={person.name} size={46} />
          <span className="dl-tile-name">{person.muted && <MicOff size={11} />}{person.name}</span>
          {person.hand && <span className="dl-tile-hand"><Hand size={12} /></span>}
          {person.talking && <span className="dl-tile-wave"><i /><i /><i /></span>}
        </div>)}
      </div>
      <div className="dl-controls"><span><Mic size={13} /></span><span><Video size={13} /></span><span><MonitorUp size={13} /></span><span><Hand size={13} /></span><span className="is-red"><PhoneOff size={13} /></span></div>
    </div>
    <div className="dl-phone">
      <div className="dl-phone-notch" />
      <div className="dl-phone-screen">
        <div className="dl-phone-speaker"><Avatar name="Sara Kim" size={58} /><span className="dl-phone-ring" /></div>
        <strong>Sara Kim</strong>
        <small>Speaking…</small>
        <div className="dl-phone-mini">{CALL.slice(1).map((person) => <Avatar key={person.name} name={person.name} size={26} />)}</div>
        <div className="dl-phone-controls"><span><Mic size={12} /></span><span><Video size={12} /></span><span className="is-red"><PhoneOff size={12} /></span></div>
      </div>
    </div>
    <div className="dl-chip dl-chip-1"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>M</kbd><span>Muted</span></div>
    <div className="dl-chip dl-chip-2"><Bell size={14} /><span><b>Leo</b> wants to join</span></div>
  </div>;
}

/* ───────────── Download cards ───────────── */

function FileButton({ file, release, primary }: { file: FileLink; release: LatestRelease | null; primary: boolean }) {
  const asset = release?.assets[file.asset];
  if (!asset) return <span className={cn("dl-file", primary && "is-primary", "is-soon")}>
    <span className="dl-file-copy"><strong>{file.label}</strong><small>Coming soon</small></span>
  </span>;
  return <a className={cn("dl-file", primary && "is-primary")} href={asset.url} download>
    <Download size={18} />
    <span className="dl-file-copy"><strong>{file.label}</strong><small>{file.note}{asset.size ? ` · ${formatSize(asset.size)}` : ""}</small></span>
  </a>;
}

function PlatformCard({ platform, release, current, install }: { platform: Platform; release: LatestRelease | null; current: boolean; install: ReturnType<typeof useInstallPrompt> }) {
  const [open, setOpen] = useState(false);
  const Icon = platform.icon;
  return <article id={`get-${platform.id}`} className={cn("dl-card", current && "is-current")}>
    {current && <span className="dl-card-badge"><Sparkles size={12} />Your device</span>}
    <div className="dl-card-head">
      <span className={cn("dl-card-icon", `tone-${platform.id}`)}><Icon size={24} /></span>
      <div><h3>{platform.name}</h3><p>{platform.requirement}</p></div>
    </div>
    <div className="dl-card-files">
      {platform.files.map((file, index) => <FileButton key={file.asset} file={file} release={release} primary={index === 0} />)}
      {platform.id === "android" && install.canInstall && <button className="dl-file" onClick={() => void install.install()}><SquarePlus size={18} /><span className="dl-file-copy"><strong>Install from Chrome</strong><small>No download needed</small></span></button>}
      {platform.id === "ios" && <span className="dl-file is-primary is-static"><SquarePlus size={18} /><span className="dl-file-copy"><strong>Add to Home Screen</strong><small>Free · from Safari</small></span></span>}
      {platform.id === "web" && <Link className="dl-file is-primary" href="/"><ArrowRight size={18} /><span className="dl-file-copy"><strong>Open Orbit Meet</strong><small>Works right in your browser</small></span></Link>}
      {platform.id === "web" && install.canInstall && <button className="dl-file" onClick={() => void install.install()}><Download size={18} /><span className="dl-file-copy"><strong>Install web app</strong><small>Its own window and icon</small></span></button>}
    </div>
    <button className="dl-card-toggle" aria-expanded={open || platform.id === "ios"} onClick={() => setOpen((value) => !value)} hidden={platform.id === "ios"}>
      How to install<ChevronDown size={16} />
    </button>
    <ol className={cn("dl-steps", (open || platform.id === "ios") && "is-open")}>
      {platform.steps.map((step, index) => <li key={index}><span>{index + 1}</span><p>{step}</p></li>)}
    </ol>
  </article>;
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
  if (primaryFile && primaryAsset) {
    cta = <a className="pill-button primary large dl-cta" href={primaryAsset.url} download><Download size={20} />{primaryFile.label}</a>;
  } else if (detected === "ios") {
    cta = <a className="pill-button primary large dl-cta" href="#get-ios"><SquarePlus size={20} />Add to your Home Screen</a>;
  } else if (install.canInstall) {
    cta = <button className="pill-button primary large dl-cta" onClick={() => void install.install()}><Download size={20} />Install Orbit Meet</button>;
  } else {
    cta = <Link className="pill-button primary large dl-cta" href="/"><ArrowRight size={20} />Open Orbit Meet</Link>;
  }

  const meta = primaryAsset && release
    ? `Version ${release.version}${primaryAsset.size ? ` · ${formatSize(primaryAsset.size)}` : ""}${release.publishedAt ? ` · ${releaseDate(release.publishedAt)}` : ""}`
    : current && current.files.length && !release ? `The ${current.name} app is coming soon — use Orbit Meet in your browser meanwhile.` : "";

  return <div className="dl-page">
    <header className="dl-header">
      <Link href="/" className="brand-link" aria-label="Orbit Meet home"><OrbitLogo /><span>Orbit <b>Meet</b></span></Link>
      <nav>
        <a href="#features">Features</a>
        <a href="#all">All downloads</a>
        <Link className="pill-button outline" href="/">Open in browser</Link>
      </nav>
    </header>

    <main>
      <section className="dl-hero">
        <div className="dl-hero-copy">
          <span className="home-eyebrow"><Sparkles size={15} />Apps for every device</span>
          <h1>Orbit Meet, <span className="gradient-text">wherever you meet</span>.</h1>
          <p className="dl-lead">Crystal-clear voice, video and screen sharing — now as an app for your computer and your phone, with system-wide mute, a tray icon and notifications.</p>
          <div className="dl-cta-row">
            {cta}
            <a className="pill-button text" href="#all">Other platforms<ChevronDown size={18} /></a>
          </div>
          {meta && <p className="dl-meta">{meta}</p>}
          {install.installed && <p className="dl-meta dl-installed"><Check size={16} />Orbit Meet is installed on this device.</p>}
          <ul className="dl-platform-row" aria-label="Available for">
            {PLATFORMS.map((platform) => { const Icon = platform.icon; return <li key={platform.id}><a href={`#get-${platform.id}`}><Icon size={16} />{platform.name}</a></li>; })}
          </ul>
        </div>
        <DeviceArt />
      </section>

      <section className="dl-features" id="features" aria-labelledby="features-title">
        <div className="dl-section-head">
          <h2 id="features-title">More than a browser tab</h2>
          <p>The app does the things a website can’t, so meetings fit around your work instead of the other way round.</p>
        </div>
        <ul className="dl-feature-grid">
          {FEATURES.map((feature, index) => { const Icon = feature.icon; return <li key={feature.title} className={`tone-${feature.tone}`} style={{ "--i": index } as CSSProperties}>
            <span className="dl-feature-icon"><Icon size={22} /></span>
            <h3>{feature.title}</h3>
            <p>{feature.text}</p>
          </li>; })}
        </ul>
        <div className="dl-trust">
          <span><ShieldCheck size={18} />Microphone and camera only for Orbit Meet</span>
          <span><RefreshCw size={18} />Always up to date</span>
          <span><Globe size={18} />Same account and meetings everywhere</span>
        </div>
      </section>

      <section className="dl-all" id="all" aria-labelledby="all-title">
        <div className="dl-section-head">
          <h2 id="all-title">All downloads</h2>
          <p>{release ? <>Version {release.version}{release.publishedAt ? ` · released ${releaseDate(release.publishedAt)}` : ""} · <a href={release.pageUrl} target="_blank" rel="noreferrer">Release notes<ExternalLink size={13} /></a></> : "Desktop and Android apps are on their way. Orbit Meet already works in every modern browser, and installs on iPhone from Safari."}</p>
        </div>
        <div className="dl-cards">
          {ordered.map((platform) => <PlatformCard key={platform.id} platform={platform} release={release} current={platform.id === detected} install={install} />)}
        </div>
      </section>

      <section className="dl-faq" aria-labelledby="faq-title">
        <h2 id="faq-title">Questions</h2>
        {FAQ.map((item) => <details key={item.q}><summary>{item.q}<ChevronDown size={18} /></summary><p>{item.a}</p></details>)}
      </section>
    </main>

    <footer className="dl-footer">
      <span><OrbitLogo size={22} />Orbit Meet</span>
      <span>{release ? <a href={RELEASES_URL} target="_blank" rel="noreferrer">All releases</a> : null}<Link href="/">Start a meeting</Link></span>
    </footer>
  </div>;
}
