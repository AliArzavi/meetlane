//! Desktop-only preferences, saved as JSON in the app's config folder.

use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager, Runtime};

const FILE_NAME: &str = "desktop-settings.json";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct DesktopSettings {
    /// Closing the window keeps Orbit Meet running in the tray (like Discord).
    pub close_to_tray: bool,
    /// Start Orbit Meet when you sign in to Windows (hidden in the tray).
    pub start_with_system: bool,
    /// Show Windows notifications when the window is in the background.
    pub notifications: bool,
    /// Global shortcut that mutes/unmutes from any app, e.g. "Control+Shift+KeyM".
    pub mute_shortcut: Option<String>,
    /// Hold-to-talk global shortcut. None turns push-to-talk off.
    pub push_to_talk_shortcut: Option<String>,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            start_with_system: false,
            notifications: true,
            mute_shortcut: Some("Control+Shift+KeyM".into()),
            push_to_talk_shortcut: None,
        }
    }
}

fn path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(FILE_NAME))
}

/// Loads saved settings, falling back to defaults when the file is missing or unreadable.
pub fn load<R: Runtime>(app: &AppHandle<R>) -> DesktopSettings {
    path(app)
        .and_then(|file| fs::read_to_string(file).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save<R: Runtime>(app: &AppHandle<R>, settings: &DesktopSettings) -> Result<(), String> {
    let file = path(app).ok_or("Could not find the settings folder.")?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|error| format!("Could not create the settings folder: {error}"))?;
    }
    let text = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    fs::write(file, text).map_err(|error| format!("Could not save settings: {error}"))
}
