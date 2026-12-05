//! Orbit Meet for desktop.
//!
//! The window shows the Orbit Meet web app (so every Vercel deploy updates the desktop
//! app too) and Rust adds what a browser can't: a tray icon, system-wide mute and
//! push-to-talk, Windows notifications, `orbitmeet://` links and start with Windows.

mod commands;
mod deep_link;
#[cfg(windows)]
mod media_permissions;
mod settings;
mod shortcuts;
mod tray;

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{
    webview::NewWindowResponse, AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;
use url::Url;

/// The Orbit Meet site the app opens. Override with `--url=` or ORBIT_MEET_URL for local testing.
pub const DEFAULT_URL: &str = "https://voice-chat-khaki.vercel.app";
pub const MAIN_WINDOW: &str = "main";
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
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Orbit Meet pages stay in the window; every other link opens in the default browser.
fn keep_in_app(base: &Url, url: &Url) -> bool {
    let local = matches!(url.scheme(), "tauri" | "about" | "data") || url.host_str() == Some("tauri.localhost");
    local || url.origin() == base.origin()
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
    let popup_app = app.clone();
    // The local start page shows a loading/offline screen, then opens this address.
    let target = serde_json::to_string(start.as_str()).unwrap_or_else(|_| "\"\"".into());

    let window = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        .title("Orbit Meet")
        .inner_size(1280.0, 800.0)
        .min_inner_size(420.0, 320.0)
        .center()
        .visible(false)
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
        .build()?;

    #[cfg(windows)]
    media_permissions::install(&window, &base);

    if visible {
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(())
}

fn hide_to_tray<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
    }
    let state = app.state::<AppState>();
    let first_time = state.tray_hint_shown.lock().map(|mut shown| !std::mem::replace(&mut *shown, true)).unwrap_or(false);
    if first_time {
        let _ = app
            .notification()
            .builder()
            .title("Orbit Meet is still running")
            .body("It’s in the tray next to the clock. Right-click the icon to quit.")
            .show();
    }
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
    };

    tauri::Builder::default()
        // Must be first: a second launch (or a clicked orbitmeet:// link) focuses this one.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show_main_window(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![MINIMIZED_ARG])))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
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
            let state = handle.state::<AppState>();

            // Saved desktop settings and shortcuts. A taken shortcut never stops the app from starting.
            let saved = settings::load(&handle);
            if let Err(error) = shortcuts::apply(&handle, &saved) {
                eprintln!("Orbit Meet: shortcut not registered: {error}");
            }
            *state.settings.lock().expect("settings lock") = saved;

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
            let start = handle
                .deep_link()
                .get_current()
                .ok()
                .flatten()
                .and_then(|urls| urls.iter().find_map(|url| deep_link::meeting_url(&state.base_url, url.as_str())))
                .unwrap_or_else(|| state.base_url.clone());

            let start_hidden = args.iter().any(|arg| arg == MINIMIZED_ARG);
            create_main_window(&handle, &start, !start_hidden)?;
            tray::create(&handle)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != MAIN_WINDOW {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let keep_running = app.state::<AppState>().settings.lock().map(|settings| settings.close_to_tray).unwrap_or(true);
                if keep_running {
                    api.prevent_close();
                    hide_to_tray(app);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Orbit Meet");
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
}
