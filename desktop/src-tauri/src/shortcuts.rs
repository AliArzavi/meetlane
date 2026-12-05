//! System-wide shortcuts: mute and push-to-talk work even while another app is focused.

use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::{settings::DesktopSettings, AppState};

pub const TOGGLE_MUTE_EVENT: &str = "desktop://toggle-mute";
pub const PUSH_TO_TALK_EVENT: &str = "desktop://push-to-talk";

/// Parses and checks a shortcut. Ctrl, Alt or Win is required so a global shortcut can
/// never swallow normal typing in other apps (Shift alone would block capital letters).
pub fn parse(text: &str) -> Result<Shortcut, String> {
    let shortcut: Shortcut = text
        .parse()
        .map_err(|error| format!("“{text}” isn’t a valid shortcut ({error})."))?;
    if !shortcut.mods.intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER) {
        return Err(format!("“{text}” needs Ctrl, Alt or Win so it doesn’t block typing in other apps."));
    }
    Ok(shortcut)
}

fn in_call<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<AppState>().call.lock().map(|call| call.in_call).unwrap_or(false)
}

/// Replaces all registered shortcuts with the ones in `settings`.
pub fn apply<R: Runtime>(app: &AppHandle<R>, settings: &DesktopSettings) -> Result<(), String> {
    let mute = settings.mute_shortcut.as_deref().map(parse).transpose()?;
    let talk = settings.push_to_talk_shortcut.as_deref().map(parse).transpose()?;
    if let (Some(mute), Some(talk)) = (&mute, &talk) {
        if mute == talk {
            return Err("Mute and push-to-talk can’t use the same shortcut.".into());
        }
    }

    let manager = app.global_shortcut();
    manager.unregister_all().map_err(|error| error.to_string())?;

    if let Some(shortcut) = mute {
        manager
            .on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed && in_call(app) {
                    let _ = app.emit(TOGGLE_MUTE_EVENT, ());
                }
            })
            .map_err(|error| format!("The mute shortcut is already used by another app ({error})."))?;
    }

    if let Some(shortcut) = talk {
        manager
            .on_shortcut(shortcut, |app, _shortcut, event| {
                if in_call(app) {
                    let _ = app.emit(PUSH_TO_TALK_EVENT, event.state() == ShortcutState::Pressed);
                }
            })
            .map_err(|error| format!("The push-to-talk shortcut is already used by another app ({error})."))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_shortcuts_need_a_real_modifier() {
        assert!(parse("Control+Shift+KeyM").is_ok());
        assert!(parse("Alt+Space").is_ok());
        assert!(parse("Shift+KeyM").is_err());
        assert!(parse("KeyM").is_err());
        assert!(parse("Control+NotAKey").is_err());
    }
}
