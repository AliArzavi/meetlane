//! Commands the Orbit Meet web page can call through `window.__TAURI__.core.invoke`.
//! Only the Orbit Meet site may call them (see capabilities/remote.json).

use serde::Serialize;
use tauri::{AppHandle, LogicalSize, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;

use crate::{settings::{self, DesktopSettings}, shortcuts, show_main_window, tray, AppState, CallState, MAIN_WINDOW};

fn clip(text: &str, max: usize) -> String {
    let text: String = text.chars().filter(|char| !char.is_control()).collect();
    if text.chars().count() <= max { text } else { format!("{}…", text.chars().take(max - 1).collect::<String>()) }
}

/// The web app reports the call state so the tray, shortcuts and close button can follow it.
#[tauri::command]
pub fn update_call_state(app: AppHandle, state: State<'_, AppState>, call: CallState) {
    let call = CallState { meeting: call.meeting.map(|name| clip(&name, 60)), ..call };
    if let Ok(mut current) = state.call.lock() {
        *current = call;
    }
    tray::refresh(&app);
}

/// Shows a Windows notification, but only while Orbit Meet is in the background
/// (or always when `always` is true, e.g. someone knocking).
#[tauri::command]
pub fn notify(app: AppHandle, state: State<'_, AppState>, title: String, body: String, always: Option<bool>) -> Result<(), String> {
    let enabled = state.settings.lock().map(|settings| settings.notifications).unwrap_or(true);
    if !enabled {
        return Ok(());
    }
    let window = app.get_webview_window(MAIN_WINDOW);
    let in_front = window.as_ref().map(|window| window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) && !window.is_minimized().unwrap_or(false)).unwrap_or(false);
    if in_front && !always.unwrap_or(false) {
        return Ok(());
    }
    app.notification()
        .builder()
        .title(clip(&title, 64))
        .body(clip(&body, 200))
        .show()
        .map_err(|error| error.to_string())
}

/// A small always-on-top window for keeping an eye on the call while you work.
#[tauri::command]
pub fn set_mini_mode(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or("The window isn’t open.")?;
    let mut saved = state.mini.lock().map_err(|_| "Busy, try again.")?;
    if enabled {
        if saved.is_none() {
            let size = window.inner_size().map_err(|error| error.to_string())?;
            let position = window.outer_position().map_err(|error| error.to_string())?;
            *saved = Some((size, position));
        }
        let _ = window.unmaximize();
        window.set_always_on_top(true).map_err(|error| error.to_string())?;
        window.set_size(LogicalSize::new(480.0, 340.0)).map_err(|error| error.to_string())?;
    } else {
        window.set_always_on_top(false).map_err(|error| error.to_string())?;
        if let Some((size, position)) = saved.take() {
            let _ = window.set_size(size);
            let _ = window.set_position(position);
        }
    }
    Ok(enabled)
}

#[tauri::command]
pub fn get_desktop_settings(app: AppHandle, state: State<'_, AppState>) -> DesktopSettings {
    let mut current = state.settings.lock().map(|settings| settings.clone()).unwrap_or_default();
    // The real autostart state wins: the person may have turned it off in Task Manager.
    if let Ok(enabled) = app.autolaunch().is_enabled() {
        current.start_with_system = enabled;
    }
    current
}

/// Saves desktop settings. Shortcuts are applied first; if one is invalid or taken,
/// nothing changes and the previous shortcuts are restored.
#[tauri::command]
pub fn set_desktop_settings(app: AppHandle, state: State<'_, AppState>, settings: DesktopSettings) -> Result<DesktopSettings, String> {
    let clean = |value: Option<String>| value.map(|text| text.trim().to_string()).filter(|text| !text.is_empty());
    let next = DesktopSettings { mute_shortcut: clean(settings.mute_shortcut), push_to_talk_shortcut: clean(settings.push_to_talk_shortcut), ..settings };
    let previous = state.settings.lock().map(|settings| settings.clone()).unwrap_or_default();

    if let Err(error) = shortcuts::apply(&app, &next) {
        let _ = shortcuts::apply(&app, &previous);
        return Err(error);
    }
    let autostart = if next.start_with_system { app.autolaunch().enable() } else { app.autolaunch().disable() };
    if let Err(error) = autostart {
        return Err(format!("Couldn’t change “Start with Windows” ({error})."));
    }
    settings::save(&app, &next)?;
    if let Ok(mut current) = state.settings.lock() {
        *current = next.clone();
    }
    tray::refresh(&app);
    Ok(next)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    platform: &'static str,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string(), platform: std::env::consts::OS }
}

#[tauri::command]
pub fn focus_window(app: AppHandle) {
    show_main_window(&app);
}
