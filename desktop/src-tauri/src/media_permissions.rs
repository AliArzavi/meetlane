//! Windows: answer WebView2's microphone/camera/notification prompts for Orbit Meet itself.
//!
//! The app only ever shows Orbit Meet, so asking "allow microphone?" on every launch
//! is noise. Requests from any other origin keep WebView2's normal prompt.

use tauri::{Runtime, WebviewWindow};
use url::Url;
use webview2_com::{
    CoTaskMemPWSTR,
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    },
    PermissionRequestedEventHandler,
};
use windows::core::PWSTR;

fn trusted_kind(kind: COREWEBVIEW2_PERMISSION_KIND) -> bool {
    kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE || kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA || kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS
}

pub fn install<R: Runtime>(window: &WebviewWindow<R>, base: &Url) {
    let origin = base.origin().ascii_serialization();
    let _ = window.with_webview(move |webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let origin = origin.clone();
        let handler = PermissionRequestedEventHandler::create(Box::new(move |_sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut uri = PWSTR::null();
            args.Uri(&mut uri)?;
            let uri = CoTaskMemPWSTR::from(uri).to_string();
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            let same_origin = Url::parse(&uri).map(|url| url.origin().ascii_serialization() == origin).unwrap_or(false);
            if same_origin && trusted_kind(kind) {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_PermissionRequested(&handler, &mut token);
    });
}
