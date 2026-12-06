//! Meetlane as a native app for Windows, macOS, Linux and Android.
//!
//! The window shows the Meetlane web app (so every Vercel deploy updates the apps
//! too) and Rust adds what a browser can't. On computers: a tray icon, system-wide
//! mute and push-to-talk, system notifications, `meetlane://` links and start at
//! login. On every platform: microphone and camera without permission pop-ups, but
//! only for the Meetlane site, and a loading/offline screen.

mod commands;
#[cfg_attr(mobile, allow(dead_code))]
mod deep_link;
mod settings;
#[cfg(desktop)]
mod shortcuts;
#[cfg(desktop)]
mod tray;

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{
    webview::{NewWindowResponse, PermissionKind, PermissionResponse},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;
use url::Url;

/// The Meetlane site the app opens. Override with `--url=` or ORBIT_MEET_URL for local testing.
pub const DEFAULT_URL: &str = "https://voice-chat-khaki.vercel.app";
pub const MAIN_WINDOW: &str = "main";
/// The small loading window shown while Meetlane starts (like Discord's).
#[cfg(desktop)]
const SPLASH_WINDOW: &str = "splash";
/// The splash stays at least this long, so it never just flickers.
#[cfg(desktop)]
const SPLASH_MIN: std::time::Duration = std::time::Duration::from_millis(1600);
/// If the site hasn't loaded by then (offline), show the main window anyway: it explains.
#[cfg(desktop)]
const SPLASH_MAX: std::time::Duration = std::time::Duration::from_secs(10);
#[cfg(desktop)]
const MINIMIZED_ARG: &str = "--minimized";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallState {
    pub in_call: bool,
    pub muted: bool,
    pub meeting: Option<String>,
    pub participants: u32,
}

pub struct AppState {
    pub base_url: Url,
    pub call: Mutex<CallState>,
    pub settings: Mutex<settings::DesktopSettings>,
    /// Window size and position saved while the mini window is on.
    pub mini: Mutex<Option<(PhysicalSize<u32>, PhysicalPosition<i32>)>>,
    pub tray_hint_shown: Mutex<bool>,
    /// When the splash opened; taken once the main window is revealed.
    pub splash_since: Mutex<Option<std::time::Instant>>,
}

/// Where the tray icon lives, in the words people use on each system.
#[cfg(desktop)]
pub fn tray_place() -> &'static str {
    if cfg!(target_os = "macos") {
        "in the menu bar"
    } else if cfg!(windows) {
        "in the tray next to the clock"
    } else {
        "in the system tray"
    }
}

/// "Start with Windows" / "Open at login", matching the system's own wording.
#[cfg(desktop)]
pub fn autostart_label() -> &'static str {
    if cfg!(windows) {
        "Start with Windows"
    } else {
        "Open at login"
    }
}

fn base_url(args: &[String]) -> Url {
    args.iter()
        .find_map(|arg| arg.strip_prefix("--url=").map(str::to_owned))
        .or_else(|| std::env::var("ORBIT_MEET_URL").ok())
        .and_then(|value| Url::parse(&value).ok())
        .filter(|url| matches!(url.scheme(), "https" | "http") && url.host().is_some())
        .unwrap_or_else(|| Url::parse(DEFAULT_URL).expect("default URL is valid"))
}

pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    #[cfg(mobile)]
    let _ = app;
}

/// Meetlane pages stay in the window; every other link opens in the default browser.
fn keep_in_app(base: &Url, url: &Url) -> bool {
    let local = matches!(url.scheme(), "tauri" | "about" | "data") || url.host_str() == Some("tauri.localhost");
    local || url.origin() == base.origin()
}

/// Microphone, camera, screen and notifications are allowed without a prompt, but only
/// for the Meetlane site itself. Anything else keeps the system's normal behaviour.
fn permission_for(base: &Url, page: Option<&Url>, kind: &PermissionKind) -> PermissionResponse {
    let media = matches!(
        kind,
        PermissionKind::Microphone | PermissionKind::Camera | PermissionKind::DisplayCapture | PermissionKind::Notifications
    );
    if !media {
        return PermissionResponse::Default;
    }
    match page {
        Some(page) if page.origin() == base.origin() => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

fn open_externally<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn create_main_window<R: Runtime>(app: &AppHandle<R>, start: &Url, visible: bool) -> tauri::Result<()> {
    let base = app.state::<AppState>().base_url.clone();
    let navigation_app = app.clone();
    let navigation_base = base.clone();
    let permission_base = base.clone();
    let popup_app = app.clone();
    // The local start page shows a loading/offline screen, then opens this address.
    let target = serde_json::to_string(start.as_str()).unwrap_or_else(|_| "\"\"".into());

    let builder = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()));
    #[cfg(desktop)]
    let builder = {
        let reveal_base = base.clone();
        builder
            .title("Meetlane")
            .inner_size(1280.0, 800.0)
            .min_inner_size(420.0, 320.0)
            .center()
            .visible(false)
            // Show the main window once Meetlane itself has loaded (the splash covers the wait).
            .on_page_load(move |window, payload| {
                if payload.event() == tauri::webview::PageLoadEvent::Finished && payload.url().origin() == reveal_base.origin() {
                    reveal_main(window.app_handle());
                }
            })
    };
    // Our own title bar (drawn by the page) instead of the system one.
    #[cfg(any(windows, target_os = "linux"))]
    let builder = builder.decorations(false).shadow(true);
    // macOS keeps its traffic lights, over the page, without a title.
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);

    let window = builder
        .initialization_script(format!("window.__ORBIT_MEET_TARGET__ = {target};"))
        .on_navigation(move |url| {
            let allowed = keep_in_app(&navigation_base, url);
            if !allowed {
                open_externally(&navigation_app, url);
            }
            allowed
        })
        .on_new_window(move |url, _features| {
            // target="_blank" links (e.g. links in chat) open in the browser.
            open_externally(&popup_app, &url);
            NewWindowResponse::Deny
        })
        .on_permission_request(move |webview, kind| permission_for(&permission_base, webview.url().ok().as_ref(), &kind))
        .build()?;

    // Linux: WebKitGTK ships with WebRTC and camera/microphone access turned off.
    #[cfg(target_os = "linux")]
    let _ = window.with_webview(|webview| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = WebViewExt::settings(&webview.inner()) {
            settings.set_enable_media_stream(true);
            settings.set_enable_webrtc(true);
            settings.set_media_playback_requires_user_gesture(false);
        }
    });

    // The splash shows while Meetlane loads; without it, show the window straight away.
    #[cfg(desktop)]
    if visible && !open_splash(app) {
        let _ = window.show();
        let _ = window.set_focus();
    }
    #[cfg(mobile)]
    let _ = (window, visible);
    Ok(())
}

/// Opens the small loading window. Returns false if it couldn't be created.
#[cfg(desktop)]
fn open_splash<R: Runtime>(app: &AppHandle<R>) -> bool {
    let built = WebviewWindowBuilder::new(app, SPLASH_WINDOW, WebviewUrl::App("splash.html".into()))
        .title("Meetlane")
        .inner_size(320.0, 380.0)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .shadow(true)
        // Same navy as the page, so nothing flashes before it paints.
        .background_color(tauri::window::Color(11, 16, 40, 255))
        .center()
        .focused(true)
        .build();
    if built.is_err() {
        return false;
    }
    if let Ok(mut since) = app.state::<AppState>().splash_since.lock() {
        *since = Some(std::time::Instant::now());
    }
    // Safety net: never keep the splash forever.
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SPLASH_MAX);
        reveal_main(&handle);
    });
    true
}

/// Swaps the splash for the main window (once, and not before SPLASH_MIN).
#[cfg(desktop)]
fn reveal_main<R: Runtime>(app: &AppHandle<R>) {
    let Some(since) = app.state::<AppState>().splash_since.lock().ok().and_then(|mut since| since.take()) else { return };
    let wait = SPLASH_MIN.saturating_sub(since.elapsed());
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        let main_thread = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            show_main_window(&main_thread);
            if let Some(splash) = main_thread.get_webview_window(SPLASH_WINDOW) {
                let _ = splash.close();
            }
        });
    });
}

#[cfg(desktop)]
fn hide_to_tray<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_notification::NotificationExt;
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
    }
    let state = app.state::<AppState>();
    let first_time = state.tray_hint_shown.lock().map(|mut shown| !std::mem::replace(&mut *shown, true)).unwrap_or(false);
    if first_time {
        let _ = app
            .notification()
            .builder()
            .title("Meetlane is still running")
            .body(format!("It’s {}. Right-click the icon to quit.", tray_place()))
            .show();
    }
}

/// Plugins that only exist on computers: one instance, links, global shortcuts,
/// start at login and remembered window size.
#[cfg(desktop)]
fn desktop_plugins<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    use tauri_plugin_window_state::StateFlags;
    builder
        // Must be first: a second launch (or a clicked meetlane:// link) focuses this one.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show_main_window(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![MINIMIZED_ARG])))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Not visibility (start-up decides) and not decorations (the window draws its own title bar).
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE - StateFlags::DECORATIONS)
                // The splash always opens small and centered.
                .with_denylist(&[SPLASH_WINDOW])
                .build(),
        )
}

/// Desktop start-up: shortcuts, `meetlane://` links, the tray. Returns the first address to open.
#[cfg(desktop)]
fn setup_desktop(handle: &AppHandle, saved: &settings::DesktopSettings) -> Url {
    use tauri_plugin_deep_link::DeepLinkExt;
    let state = handle.state::<AppState>();

    // A taken shortcut never stops the app from starting.
    if let Err(error) = shortcuts::apply(handle, saved) {
        eprintln!("Meetlane: shortcut not registered: {error}");
    }

    // orbitmeet:// links. Installed builds register the scheme; dev builds do it here.
    #[cfg(any(windows, target_os = "linux"))]
    if cfg!(debug_assertions) {
        let _ = handle.deep_link().register_all();
    }
    let link_app = handle.clone();
    handle.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            deep_link::open(&link_app, url.as_str());
        }
    });

    // Launched from a link: open that meeting straight away.
    handle
        .deep_link()
        .get_current()
        .ok()
        .flatten()
        .and_then(|urls| urls.iter().find_map(|url| deep_link::meeting_url(&state.base_url, url.as_str())))
        .unwrap_or_else(|| state.base_url.clone())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let state = AppState {
        base_url: base_url(&args),
        call: Mutex::new(CallState::default()),
        settings: Mutex::new(settings::DesktopSettings::default()),
        mini: Mutex::new(None),
        tray_hint_shown: Mutex::new(false),
        splash_since: Mutex::new(None),
    };

    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = desktop_plugins(builder);

    builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::update_call_state,
            commands::notify,
            commands::set_mini_mode,
            commands::get_desktop_settings,
            commands::set_desktop_settings,
            commands::app_info,
            commands::focus_window,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let saved = settings::load(&handle);

            #[cfg(desktop)]
            let start = setup_desktop(&handle, &saved);
            #[cfg(mobile)]
            let start = handle.state::<AppState>().base_url.clone();

            *handle.state::<AppState>().settings.lock().expect("settings lock") = saved;

            #[cfg(desktop)]
            let visible = !args.iter().any(|arg| arg == MINIMIZED_ARG);
            #[cfg(mobile)]
            let visible = true;
            create_main_window(&handle, &start, visible)?;

            #[cfg(desktop)]
            tray::create(&handle)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if window.label() == MAIN_WINDOW {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    let app = window.app_handle();
                    let keep_running = app.state::<AppState>().settings.lock().map(|settings| settings.close_to_tray).unwrap_or(true);
                    if keep_running {
                        api.prevent_close();
                        hide_to_tray(app);
                    }
                }
            }
            #[cfg(mobile)]
            let _ = (window, event);
        })
        .build(tauri::generate_context!())
        .expect("error while starting Meetlane")
        .run(|app, event| {
            // macOS: clicking the Dock icon brings back a window that was closed to the menu bar.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                show_main_window(app);
            }
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_orbit_meet_pages_stay_in_the_app() {
        let base = Url::parse(DEFAULT_URL).unwrap();
        assert!(keep_in_app(&base, &Url::parse("https://voice-chat-khaki.vercel.app/?room=x").unwrap()));
        assert!(keep_in_app(&base, &Url::parse("http://tauri.localhost/index.html").unwrap()));
        assert!(!keep_in_app(&base, &Url::parse("https://example.com/deck").unwrap()));
        assert!(!keep_in_app(&base, &Url::parse("https://voice-chat-khaki.vercel.app.evil.com/").unwrap()));
    }

    #[test]
    fn base_url_accepts_only_web_addresses() {
        assert_eq!(base_url(&["app".into(), "--url=http://localhost:3000".into()]).as_str(), "http://localhost:3000/");
        assert_eq!(base_url(&["app".into(), "--url=file:///c:/x".into()]).as_str(), "https://voice-chat-khaki.vercel.app/");
    }

    #[test]
    fn media_is_allowed_only_for_orbit_meet() {
        let base = Url::parse(DEFAULT_URL).unwrap();
        let ours = Url::parse("https://voice-chat-khaki.vercel.app/?room=x").unwrap();
        let other = Url::parse("https://example.com/").unwrap();
        let allowed = |page: Option<&Url>, kind| matches!(permission_for(&base, page, &kind), PermissionResponse::Allow);
        assert!(allowed(Some(&ours), PermissionKind::Microphone));
        assert!(allowed(Some(&ours), PermissionKind::Camera));
        assert!(allowed(Some(&ours), PermissionKind::DisplayCapture));
        assert!(!allowed(Some(&other), PermissionKind::Microphone));
        assert!(!allowed(None, PermissionKind::Camera));
        assert!(!allowed(Some(&ours), PermissionKind::Geolocation));
    }
}
