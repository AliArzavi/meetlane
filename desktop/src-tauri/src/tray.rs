//! The icon next to the Windows clock: call status, quick mute, leave, and app options.

use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, Runtime,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{settings, show_main_window, shortcuts::TOGGLE_MUTE_EVENT, AppState};

pub const TRAY_ID: &str = "orbit-meet";
pub const LEAVE_EVENT: &str = "desktop://leave";

fn tooltip<R: Runtime>(app: &AppHandle<R>) -> String {
    let call = app.state::<AppState>().call.lock().map(|call| call.clone()).unwrap_or_default();
    if !call.in_call {
        return "Orbit Meet".into();
    }
    let meeting = call.meeting.unwrap_or_else(|| "a meeting".into());
    let mic = if call.muted { "Mic off" } else { "Mic on" };
    let people = match call.participants {
        0 | 1 => String::new(),
        count => format!(" · {count} people"),
    };
    // Windows limits tray tooltips to 127 characters.
    format!("Orbit Meet — {meeting} · {mic}{people}").chars().take(120).collect()
}

fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let state = app.state::<AppState>();
    let call = state.call.lock().map(|call| call.clone()).unwrap_or_default();
    let settings = state.settings.lock().map(|settings| settings.clone()).unwrap_or_default();

    let status = match (&call.in_call, &call.meeting) {
        (true, Some(name)) => format!("In call: {name}"),
        (true, None) => "In a call".into(),
        _ => "Not in a call".into(),
    };
    let status = MenuItem::with_id(app, "status", status, false, None::<&str>)?;
    let open = MenuItem::with_id(app, "show", "Open Orbit Meet", true, None::<&str>)?;
    let mute_label = if call.muted { "Unmute microphone" } else { "Mute microphone" };
    let mute = MenuItem::with_id(app, "toggle_mute", mute_label, call.in_call, None::<&str>)?;
    let leave = MenuItem::with_id(app, "leave", "Leave call", call.in_call, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, settings.start_with_system, None::<&str>)?;
    let keep = CheckMenuItem::with_id(app, "close_to_tray", "Keep running when closed", true, settings.close_to_tray, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Orbit Meet", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);

    Menu::with_items(app, &[&status, &open, &separator()?, &mute, &leave, &separator()?, &autostart, &keep, &separator()?, &quit])
}

fn update_setting<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut settings::DesktopSettings)) {
    let state = app.state::<AppState>();
    let updated = {
        let Ok(mut current) = state.settings.lock() else { return };
        change(&mut current);
        current.clone()
    };
    if updated.start_with_system {
        let _ = app.autolaunch().enable();
    } else {
        let _ = app.autolaunch().disable();
    }
    let _ = settings::save(app, &updated);
    refresh(app);
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        "show" => show_main_window(app),
        "toggle_mute" => { let _ = app.emit(TOGGLE_MUTE_EVENT, ()); }
        "leave" => { let _ = app.emit(LEAVE_EVENT, ()); }
        "autostart" => update_setting(app, |settings| settings.start_with_system = !settings.start_with_system),
        "close_to_tray" => update_setting(app, |settings| settings.close_to_tray = !settings.close_to_tray),
        "quit" => app.exit(0),
        _ => {}
    }
}

pub fn create<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(tooltip(app))
        .menu(&build_menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu)
        .on_tray_icon_event(|tray, event| {
            // A left click opens the window; the right click shows the menu.
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Rebuilds the menu and tooltip after the call or settings change.
pub fn refresh<R: Runtime>(app: &AppHandle<R>) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    if let Ok(menu) = build_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
    let _ = tray.set_tooltip(Some(tooltip(app)));
}
