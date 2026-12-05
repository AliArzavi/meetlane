# Orbit Meet for Windows

A small native app (Tauri 2 + Rust) around the Orbit Meet web app.

The window shows the live site (`https://voice-chat-khaki.vercel.app`), so every
Vercel deploy updates the desktop app's interface too. Rust adds what a browser can't:

| Feature | How it works |
|---|---|
| **Tray icon** | Next to the clock: call status, mute/unmute, leave, “Start with Windows”, “Keep running when closed”, quit. Left click opens the window. |
| **Global mute** | `Ctrl+Shift+M` mutes/unmutes from any app (changeable in **Settings → Desktop app**). |
| **Push to talk** | Optional: hold a shortcut to speak, release to mute again. |
| **Windows notifications** | Someone joins, knocks to get in, raises a hand or messages while the app is in the background. |
| **Mini window** | **More options (⋮) → Mini window**: a small always-on-top call window. |
| **`orbitmeet://` links** | `orbitmeet://join/<room-id>` and `orbitmeet://invite/<code>` open the meeting in the app. |
| **No permission pop-ups** | Mic, camera and notifications are allowed automatically, **only** for the Orbit Meet site. |
| **Links open in your browser** | Anything that isn’t Orbit Meet (e.g. links in chat) opens in the default browser. |
| **Offline screen** | If there’s no internet it shows a clean “You’re offline” screen and reconnects by itself. |
| **One instance** | Opening it again brings back the existing window. |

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

- `nsis/Orbit Meet_<version>_x64-setup.exe` — recommended; installs for the current user, no admin needed
- `msi/Orbit Meet_<version>_x64_en-US.msi` — for IT deployment

Rust tests:

```powershell
cd src-tauri; cargo test
```

## How it fits together

```
desktop/
├── dist/index.html            Start page: loading + offline screen, then opens the site
└── src-tauri/
    ├── tauri.conf.json        App name, installer, orbitmeet:// scheme
    ├── capabilities/remote.json   What the site may call (nothing else is exposed)
    └── src/
        ├── lib.rs             Window, plugins, close-to-tray, navigation rules
        ├── commands.rs        Commands the site calls (call state, notify, mini window, settings)
        ├── tray.rs            Tray icon and menu
        ├── shortcuts.rs       Global mute and push-to-talk
        ├── deep_link.rs       orbitmeet:// links
        ├── media_permissions.rs   WebView2: auto-allow mic/camera for Orbit Meet only
        └── settings.rs        Desktop settings (saved in %APPDATA%\app.orbitmeet.desktop)
```

The web app talks to Rust through [`src/lib/desktop.ts`](../src/lib/desktop.ts). In a normal
browser every call there does nothing, so the web version is unchanged.

**Security:** the Orbit Meet site gets only the seven commands in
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
- **macOS / Linux.** The code is cross-platform, but screen sharing inside the macOS and
  Linux system webviews is limited, so they need testing before release.
