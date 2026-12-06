//! `meetlane://` links: `meetlane://join/<room-id>` and `meetlane://invite/<code>`.
//! The old `orbitmeet://` scheme keeps working for links people already have.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use url::Url;

use crate::{show_main_window, AppState, MAIN_WINDOW};

pub const SCHEMES: [&str; 2] = ["meetlane", "orbitmeet"];
pub const OPEN_MEETING_EVENT: &str = "desktop://open-meeting";

#[derive(Clone, Serialize)]
struct OpenMeeting {
    url: String,
}

fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.chars().enumerate().all(|(index, char)| match index {
            8 | 13 | 18 | 23 => char == '-',
            _ => char.is_ascii_hexdigit(),
        })
}

/// Turns a deep link into the web app address for that meeting, or None if it isn't valid.
pub fn meeting_url(base: &Url, link: &str) -> Option<Url> {
    let link = Url::parse(link).ok()?;
    if !SCHEMES.contains(&link.scheme()) {
        return None;
    }
    // orbitmeet://join/<id> parses as host "join" and path "/<id>".
    let kind = link.host_str()?;
    let id = link.path().trim_matches('/').to_ascii_lowercase();
    if !is_uuid(&id) {
        return None;
    }
    let param = match kind {
        "join" | "room" => "room",
        "invite" => "invite",
        _ => return None,
    };
    let mut target = base.clone();
    target.set_path("/");
    target.query_pairs_mut().clear().append_pair(param, &id);
    Some(target)
}

/// Opens a meeting from a link. During a call the web app asks before leaving.
pub fn open<R: Runtime>(app: &AppHandle<R>, link: &str) {
    let state = app.state::<AppState>();
    let Some(target) = meeting_url(&state.base_url, link) else { return };
    show_main_window(app);
    let in_call = state.call.lock().map(|call| call.in_call).unwrap_or(false);
    if in_call {
        let _ = app.emit(OPEN_MEETING_EVENT, OpenMeeting { url: target.to_string() });
    } else if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.navigate(target);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_meeting_urls_from_links() {
        let base = Url::parse("https://voice-chat-khaki.vercel.app").unwrap();
        let id = "24c9c1ea-15b7-4a8b-ba2d-ffe2b1aa7349";
        assert_eq!(meeting_url(&base, &format!("orbitmeet://join/{id}")).unwrap().as_str(), format!("https://voice-chat-khaki.vercel.app/?room={id}"));
        assert_eq!(meeting_url(&base, &format!("orbitmeet://invite/{id}/")).unwrap().as_str(), format!("https://voice-chat-khaki.vercel.app/?invite={id}"));
        assert!(meeting_url(&base, "orbitmeet://join/not-a-room").is_none());
        assert!(meeting_url(&base, &format!("https://evil.example/join/{id}")).is_none());
        assert!(meeting_url(&base, &format!("orbitmeet://delete/{id}")).is_none());
        assert_eq!(meeting_url(&base, &format!("meetlane://join/{id}")).unwrap().as_str(), format!("https://voice-chat-khaki.vercel.app/?room={id}"));
    }
}
