fn main() {
    // Declaring the app commands generates "allow-<command>" permissions, so the
    // capability file can grant exactly these commands to the Orbit Meet site.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "update_call_state",
        "notify",
        "set_mini_mode",
        "get_desktop_settings",
        "set_desktop_settings",
        "app_info",
        "focus_window",
    ])))
    .expect("failed to run tauri-build");
}
