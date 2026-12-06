# Meetlane apps (Windows, macOS, Linux, Android)

A small native app (Tauri 2 + Rust) around the Meetlane web app. iPhone and iPad use the
installable web app (Safari → Share → Add to Home Screen); see [/download](https://voice-chat-khaki.vercel.app/download).

The window shows the live site (`https://voice-chat-khaki.vercel.app`), so every
Vercel deploy updates the desktop app's interface too. Rust adds what a browser can't:

| Feature | How it works |
|---|---|
| **Tray icon** | Next to the clock: call status, mute/unmute, leave, “Start with Windows”, “Keep running when closed”, quit. Left click opens the window. |
| **Global mute** | `Ctrl+Shift+M` mutes/unmutes from any app (changeable in **Settings → Desktop app**). |
| **Push to talk** | Optional: hold a shortcut to speak, release to mute again. |
| **Windows notifications** | Someone joins, knocks to get in, raises a hand or messages while the app is in the background. |
| **Mini window** | **More options (⋮) → Mini window**: a small always-on-top call window. |
| **`meetlane://` links** | `meetlane://join/<room-id>` and `meetlane://invite/<code>` (old `orbitmeet://` links still work) open the meeting in the app. |
| **No permission pop-ups** | Mic, camera, screen and notifications are allowed automatically, **only** for the Meetlane site (all platforms). |
| **Links open in your browser** | Anything that isn’t Meetlane (e.g. links in chat) opens in the default browser. |
| **Offline screen** | If there’s no internet it shows a clean “You’re offline” screen and reconnects by itself. |
| **One instance** | Opening it again brings back the existing window. |

Tray, global shortcuts, mini window, start at login and `meetlane://` links are computer-only;
on Android the app is the meeting window plus the loading/offline screen and permission handling.

## Releases

`.github/workflows/release.yml` builds every platform on GitHub Actions and publishes a GitHub
Release with fixed file names, so `releases/latest/download/<file>` always works:

| File | Platform |
|---|---|
| `Meetlane-Windows-x64-Setup.exe`, `Meetlane-Windows-x64.msi` | Windows 10/11 |
| `Meetlane-macOS-Universal.dmg` | macOS 11+ (Apple silicon + Intel), ad-hoc signed |
| `Meetlane-Linux-x86_64.AppImage`, `Meetlane-Linux-amd64.deb`, `Meetlane-Linux-x86_64.rpm` | Linux x86-64 |
| `Meetlane-Android.apk` | Android 8+ (arm64 + armv7) |

Start a release from **Actions → Release apps → Run workflow** (version like `0.2.0`), or:

```powershell
git tag v0.2.0; git push origin v0.2.0
```

The website's `/download` page reads the latest release from the GitHub API. While the
repository is private, the page shows “coming soon” for the native apps.

**Android signing:** add the repository secrets `ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` so every release is signed with the same
key. Without them each APK gets a one-off key, and people must uninstall before updating.

## Requirements (Windows)

- [Rust](https://rustup.rs) (stable, MSVC toolchain)
- Visual Studio 2022 Build Tools with **Desktop development with C++**
- Node.js
- WebView2 runtime (built into Windows 10/11)

## Commands

Run these in this `desktop` folder:

```powershell
npm install
```

```powershell
npm run dev
```

`npm run dev` opens the app against the live site. To test against your local Next.js
dev server (`npm run dev` in the repo root, port 3000):

```powershell
npm run dev:local
```

Build the installers:

```powershell
npm run build
```

The installers are written to `src-tauri/target/release/bundle/`:

- `nsis/Meetlane_<version>_x64-setup.exe` — recommended; installs for the current user, no admin needed
- `msi/Meetlane_<version>_x64_en-US.msi` — for IT deployment

Rust tests:

```powershell
cd src-tauri; cargo test
```

## How it fits together

```
desktop/
├── dist/index.html            Start page: loading + offline screen, then opens the site
├── scripts/
│   ├── make-installer-art.py  Draws the Windows installer images
│   └── patch-android.mjs      Adds mic/camera permissions to the generated Android project
└── src-tauri/
    ├── tauri.conf.json        App name, installers for every platform, meetlane:// and orbitmeet:// schemes
    ├── tauri.android.conf.json    Android package name
    ├── Info.plist, Entitlements.plist   macOS microphone/camera access
    ├── installer/             Installer artwork
    ├── capabilities/remote.json   What the site may call (nothing else is exposed)
    └── src/
        ├── lib.rs             Window, plugins, permissions, close-to-tray, navigation rules
        ├── commands.rs        Commands the site calls (call state, notify, mini window, settings)
        ├── tray.rs            Tray icon and menu
        ├── shortcuts.rs       Global mute and push-to-talk
        ├── deep_link.rs       meetlane:// links
        └── settings.rs        Desktop settings (saved in %APPDATA%\app.orbitmeet.desktop)
```

The web app talks to Rust through [`src/lib/desktop.ts`](../src/lib/desktop.ts). In a normal
browser every call there does nothing, so the web version is unchanged.

**Security:** the Meetlane site gets only the seven commands in
`capabilities/remote.json` plus event listening — no file system, shell or other access.
Only `https://voice-chat-khaki.vercel.app` (and `http://localhost:3000` for development)
can use them. If you move the site to another domain, update `DEFAULT_URL` in `src/lib.rs`
and the URLs in `capabilities/remote.json`.

## Not included yet

- **Auto-update of the app itself.** The interface already updates with every Vercel deploy;
  only changes to the Rust side need a new installer. Tauri’s updater can be added later
  (it needs a signing key and a place to host releases, e.g. GitHub Releases).
- **Code signing.** Unsigned installers show a Windows SmartScreen warning
  (“More info → Run anyway”). A code-signing certificate removes it.
- **iOS app.** An App Store / TestFlight build needs an Apple Developer account. Until then,
  iPhone and iPad use the installable web app.
- **Tested so far:** Windows (built and run). macOS, Linux and Android are built by CI but
  haven’t been tried on real devices yet; screen sharing inside the macOS/Linux/Android
  system webviews is more limited than in Chrome.
