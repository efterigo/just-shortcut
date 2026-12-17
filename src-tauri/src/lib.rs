mod actions;
mod backdrop;
mod config;
mod hook;
mod overlay;
mod tray;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use actions::QuickNoteReceipt;
use config::{
    default_config_file_path, load_config_from_path, parse_config_json, save_config_to_path,
    AppConfig, AppTheme, InteractionMode, TriggerKey,
};
use overlay::{OverlaySession, OverlayView};
use serde::Serialize;
use tauri::{
    window::Color, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};
use tray::TrayControls;

pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub config_path: PathBuf,
    pub session: Mutex<Option<OverlaySession>>,
    pub tray: Mutex<Option<TrayControls>>,
    pub backdrop: Mutex<Option<backdrop::BackdropFrame>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuadrantActionResult {
    pub quadrant_id: String,
    pub status: String,
}

fn apply_persisted_config(
    app: &AppHandle,
    state: &AppState,
    sanitized: AppConfig,
) -> Result<AppConfig, String> {
    let prev_autostart = {
        let guard = state.config.lock().unwrap();
        guard.start_with_windows
    };

    if sanitized.start_with_windows != prev_autostart {
        actions::set_start_with_windows(sanitized.start_with_windows)?;
    }

    save_config_to_path(&sanitized, &state.config_path)?;

    {
        let mut guard = state.config.lock().unwrap();
        *guard = sanitized.clone();
    }

    hook::set_interaction_mode(sanitized.interaction_mode);
    hook::set_trigger_binding(sanitized.trigger_modifier, sanitized.trigger_mouse_button);

    if let Some(tray) = state.tray.lock().unwrap().as_ref() {
        tray.sync_mode(sanitized.interaction_mode);
        tray.sync_trigger_parts(sanitized.trigger_modifier, sanitized.trigger_mouse_button);
    }

    sync_settings_window_theme(app, sanitized.theme);
    let _ = app.emit("config://updated", sanitized.clone());
    Ok(sanitized)
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> AppConfig {
    let mut cfg = state.config.lock().unwrap().clone();
    cfg.start_with_windows = actions::get_start_with_windows();
    cfg
}

/// Returns the latest captured backdrop as a raw binary IPC body (arrives as `ArrayBuffer` in JS),
/// avoiding base64/JSON overhead for the ~0.6–1.5 MB BGRA frame.
#[tauri::command]
fn get_backdrop(state: State<'_, AppState>, id: u64) -> Result<tauri::ipc::Response, String> {
    let guard = state.backdrop.lock().unwrap();
    let result = match guard.as_ref() {
        Some(frame) if frame.id == id => Ok(tauri::ipc::Response::new(frame.pixels.clone())),
        _ => Err("Backdrop frame is no longer available".to_string()),
    };
    result
}

#[tauri::command]
fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    new_config: AppConfig,
) -> Result<AppConfig, String> {
    let sanitized = new_config.sanitized();
    apply_persisted_config(&app, &state, sanitized)
}

#[tauri::command]
fn reset_config(app: AppHandle, state: State<'_, AppState>) -> Result<AppConfig, String> {
    let default_cfg = AppConfig::default().sanitized();
    apply_persisted_config(&app, &state, default_cfg)
}

#[tauri::command]
fn get_config_path(state: State<'_, AppState>) -> String {
    state.config_path.to_string_lossy().into_owned()
}

#[tauri::command]
fn open_config_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state
        .config_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    if !dir.exists() {
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Gagal membuat folder konfigurasi: {e}"))?;
    }
    let _ = actions::launch_target(&dir.to_string_lossy())?;
    Ok(())
}

#[tauri::command]
fn export_config_json(state: State<'_, AppState>) -> Result<String, String> {
    let cfg = state.config.lock().unwrap().clone();
    serde_json::to_string_pretty(&cfg).map_err(|e| format!("Gagal mengekspor JSON: {e}"))
}

#[tauri::command]
fn import_config_json(
    app: AppHandle,
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<AppConfig, String> {
    let sanitized = parse_config_json(&raw_json)?;
    apply_persisted_config(&app, &state, sanitized)
}

#[cfg(windows)]
fn settings_owner_hwnd(app: &AppHandle) -> Option<isize> {
    app.get_webview_window("settings")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize)
}

#[cfg(not(windows))]
fn settings_owner_hwnd(_app: &AppHandle) -> Option<isize> {
    None
}

#[tauri::command]
async fn browse_file(app: AppHandle) -> Result<Option<String>, String> {
    let owner = settings_owner_hwnd(&app);
    tauri::async_runtime::spawn_blocking(move || actions::pick_native_path(false, owner))
        .await
        .map_err(|e| format!("Gagal menjalankan file dialog: {e}"))?
}

#[tauri::command]
async fn browse_folder(app: AppHandle) -> Result<Option<String>, String> {
    let owner = settings_owner_hwnd(&app);
    tauri::async_runtime::spawn_blocking(move || actions::pick_native_path(true, owner))
        .await
        .map_err(|e| format!("Gagal menjalankan folder dialog: {e}"))?
}

#[tauri::command]
fn set_settings_window_theme(app: AppHandle, theme: AppTheme) {
    sync_settings_window_theme(&app, theme);
}

#[tauri::command]
fn preview_radial_menu(
    app: AppHandle,
    override_config: Option<AppConfig>,
) -> Result<(), String> {
    let (x, y) =
        overlay::get_current_cursor_pos().unwrap_or_else(overlay::get_primary_center_pos);
    let cfg = match override_config {
        Some(custom) => custom.sanitized(),
        None => {
            let state = app.state::<AppState>();
            let guard = state.config.lock().unwrap();
            guard.clone()
        }
    };
    let session = overlay::show_overlay_at(&app, x, y, InteractionMode::Toggle, &cfg)?;
    let state = app.state::<AppState>();
    *state.session.lock().unwrap() = Some(session);
    Ok(())
}

#[cfg(windows)]
fn apply_window_titlebar_theme(window: &tauri::WebviewWindow, theme: AppTheme) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE};

    let bg = match theme {
        AppTheme::Dark => Color(9, 9, 11, 255),
        AppTheme::Light => Color(250, 250, 250, 255),
    };
    let _ = window.set_background_color(Some(bg));

    if let Ok(raw_hwnd) = window.hwnd() {
        let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
        let dark: i32 = match theme {
            AppTheme::Dark => 1,
            AppTheme::Light => 0,
        };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&dark as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            );
        }
    }
}

#[cfg(not(windows))]
fn apply_window_titlebar_theme(window: &tauri::WebviewWindow, theme: AppTheme) {
    let bg = match theme {
        AppTheme::Dark => Color(9, 9, 11, 255),
        AppTheme::Light => Color(250, 250, 250, 255),
    };
    let _ = window.set_background_color(Some(bg));
}

fn sync_settings_window_theme(app: &AppHandle, theme: AppTheme) {
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_main.get_webview_window("settings") {
            apply_window_titlebar_theme(&win, theme);
        }
    });
}

/// Opens the Settings window or brings the existing instance to the foreground.
/// Runs strictly on the main UI thread so Win32/WebView2 operations stay deadlock-free.
pub fn open_settings_window(app: &AppHandle) {
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        let current_cfg = {
            let state = app_main.state::<AppState>();
            let mut cfg = state.config.lock().unwrap().clone();
            cfg.start_with_windows = actions::get_start_with_windows();
            cfg
        };

        if let Some(existing) = app_main.get_webview_window("settings") {
            apply_window_titlebar_theme(&existing, current_cfg.theme);
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            let _ = existing.emit("config://updated", current_cfg);
            return;
        }

        let builder = WebviewWindowBuilder::new(
            &app_main,
            "settings",
            WebviewUrl::App("index.html?window=settings".into()),
        )
        .title("Just Shortcut — Settings")
        .inner_size(1040.0, 680.0)
        .min_inner_size(860.0, 580.0)
        .resizable(true)
        .decorations(true)
        .transparent(false)
        .center()
        .visible(true)
        .focused(true);

        match builder.build() {
            Ok(win) => {
                apply_window_titlebar_theme(&win, current_cfg.theme);
                let win_for_close = win.clone();
                win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win_for_close.hide();
                    }
                });
            }
            Err(err) => {
                eprintln!("[JustShortcut] Failed to create settings window: {err}");
            }
        }
    });
}

#[tauri::command]
fn hide_overlay(app: AppHandle, state: State<'_, AppState>) {
    *state.session.lock().unwrap() = None;
    overlay::hide_overlay_window(&app);
}

#[tauri::command]
fn select_quadrant(
    app: AppHandle,
    state: State<'_, AppState>,
    quadrant_id: String,
) -> Result<QuadrantActionResult, String> {
    let exists = {
        let cfg = state.config.lock().unwrap();
        cfg.find_slot(&quadrant_id).is_some()
    };
    if !exists {
        return Err(format!("Unknown slot id: {quadrant_id}"));
    }

    let status = actions::execute_quadrant_action(&app, &quadrant_id)?;

    Ok(QuadrantActionResult {
        quadrant_id,
        status,
    })
}

#[tauri::command]
fn save_quick_note(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String,
) -> Result<QuickNoteReceipt, String> {
    let raw_notes_path = {
        let session_path = state
            .session
            .lock()
            .unwrap()
            .as_ref()
            .and_then(|s| s.active_note_path.clone());
        match session_path {
            Some(p) if !p.trim().is_empty() => p,
            _ => state.config.lock().unwrap().notes_file_path.clone(),
        }
    };
    let expanded = actions::expand_path_vars(&raw_notes_path);
    let receipt = actions::append_quick_note_to_path(Path::new(&expanded), &content)?;
    overlay::set_overlay_click_through(&app, true);
    Ok(receipt)
}

#[tauri::command]
fn set_interaction_mode(app: AppHandle, mode: InteractionMode) {
    tray::update_mode(&app, mode);
}

#[tauri::command]
fn set_trigger_key(app: AppHandle, trigger: TriggerKey) {
    tray::update_trigger(&app, trigger);
}

#[cfg(windows)]
mod single_instance {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, WAIT_OBJECT_0,
    };
    use windows::Win32::System::Threading::{
        CreateEventW, CreateMutexW, OpenEventW, SetEvent, WaitForSingleObject, EVENT_MODIFY_STATE,
        INFINITE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

    pub struct SingleInstanceGuard {
        mutex_raw: isize,
        wake_event_raw: isize,
    }

    impl SingleInstanceGuard {
        /// Acquires a per-session Win32 Named Mutex.
        /// - Returns `Some(guard)` if this is the primary instance.
        /// - If another instance is already running, signals its wake event (allowing foreground
        ///   activation) and returns `None` so the caller can exit immediately.
        pub fn acquire(mutex_name: &str, event_name: &str) -> Option<Self> {
            let mutex_wide: Vec<u16> = mutex_name.encode_utf16().chain(std::iter::once(0)).collect();
            let event_wide: Vec<u16> = event_name.encode_utf16().chain(std::iter::once(0)).collect();

            unsafe {
                let mutex = match CreateMutexW(None, false, PCWSTR(mutex_wide.as_ptr())) {
                    Ok(h) => h,
                    Err(err) => {
                        eprintln!("[JustShortcut] CreateMutexW failed: {err}");
                        return Some(Self {
                            mutex_raw: 0,
                            wake_event_raw: 0,
                        });
                    }
                };

                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(mutex);
                    // Permit the existing primary instance to bring its Settings window to the front.
                    let _ = AllowSetForegroundWindow(ASFW_ANY);
                    if let Ok(ev) = OpenEventW(
                        EVENT_MODIFY_STATE,
                        false,
                        PCWSTR(event_wide.as_ptr()),
                    ) {
                        let _ = SetEvent(ev);
                        let _ = CloseHandle(ev);
                    }
                    return None;
                }

                let wake_event = CreateEventW(None, false, false, PCWSTR(event_wide.as_ptr()))
                    .map(|h| h.0 as isize)
                    .unwrap_or(0);

                Some(Self {
                    mutex_raw: mutex.0 as isize,
                    wake_event_raw: wake_event,
                })
            }
        }

        pub fn wake_event_raw(&self) -> isize {
            self.wake_event_raw
        }

        /// Spawns a zero-CPU-idle background thread that waits on the named wake event and
        /// invokes `on_wake` whenever a second instance tries to launch.
        pub fn spawn_wake_listener_raw<F>(ev_raw: isize, on_wake: F)
        where
            F: Fn() + Send + 'static,
        {
            if ev_raw == 0 {
                return;
            }
            let _ = std::thread::Builder::new()
                .name("just-shortcut-single-instance".to_string())
                .spawn(move || unsafe {
                    let handle = HANDLE(ev_raw as *mut core::ffi::c_void);
                    loop {
                        let wait = WaitForSingleObject(handle, INFINITE);
                        if wait == WAIT_OBJECT_0 {
                            on_wake();
                        } else {
                            break;
                        }
                    }
                });
        }
    }

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            unsafe {
                if self.wake_event_raw != 0 {
                    let _ = CloseHandle(HANDLE(self.wake_event_raw as *mut core::ffi::c_void));
                }
                if self.mutex_raw != 0 {
                    let _ = CloseHandle(HANDLE(self.mutex_raw as *mut core::ffi::c_void));
                }
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        use std::time::Duration;

        #[test]
        fn second_instance_is_blocked_and_signals_primary() {
            let pid = std::process::id();
            let mutex_name = format!("Local\\JustShortcut_TestMutex_{pid}");
            let event_name = format!("Local\\JustShortcut_TestEvent_{pid}");

            let primary = SingleInstanceGuard::acquire(&mutex_name, &event_name)
                .expect("primary instance must acquire mutex");

            let woke = Arc::new(AtomicBool::new(false));
            let woke_clone = Arc::clone(&woke);
            SingleInstanceGuard::spawn_wake_listener_raw(primary.wake_event_raw(), move || {
                woke_clone.store(true, Ordering::SeqCst);
            });

            // Second attempt must fail and signal the wake event
            assert!(
                SingleInstanceGuard::acquire(&mutex_name, &event_name).is_none(),
                "second instance must be rejected"
            );

            for _ in 0..40 {
                if woke.load(Ordering::SeqCst) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            assert!(woke.load(Ordering::SeqCst), "primary wake listener must fire");
        }
    }
}

#[cfg(not(windows))]
mod single_instance {
    pub struct SingleInstanceGuard;

    impl SingleInstanceGuard {
        pub fn acquire(_mutex_name: &str, _event_name: &str) -> Option<Self> {
            Some(Self)
        }

        pub fn wake_event_raw(&self) -> isize {
            0
        }

        pub fn spawn_wake_listener_raw<F>(_ev_raw: isize, _on_wake: F)
        where
            F: Fn() + Send + 'static,
        {
        }
    }
}

const SINGLE_INSTANCE_MUTEX: &str = "Local\\JustShortcut_SingleInstance_Mutex";
const SINGLE_INSTANCE_EVENT: &str = "Local\\JustShortcut_WakeSettings_Event";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Enforce single instance before creating any windows, tray icons, or hooks.
    // If another instance is already running, it is signaled to open & focus Settings.
    let Some(instance_guard) =
        single_instance::SingleInstanceGuard::acquire(SINGLE_INSTANCE_MUTEX, SINGLE_INSTANCE_EVENT)
    else {
        return;
    };
    let wake_event_raw = instance_guard.wake_event_raw();

    let config_path = default_config_file_path();
    let mut initial_config = load_config_from_path(&config_path);
    initial_config.start_with_windows = actions::get_start_with_windows();

    let initial_modifier = initial_config.trigger_modifier;
    let initial_button = initial_config.trigger_mouse_button;
    let initial_mode = initial_config.interaction_mode;
    let tray_initial_cfg = initial_config.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(AppState {
            config: Mutex::new(initial_config),
            config_path,
            session: Mutex::new(None),
            tray: Mutex::new(None),
            backdrop: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            get_config_path,
            get_backdrop,
            update_config,
            reset_config,
            open_config_folder,
            export_config_json,
            import_config_json,
            browse_file,
            browse_folder,
            set_settings_window_theme,
            preview_radial_menu,
            hide_overlay,
            select_quadrant,
            save_quick_note,
            set_interaction_mode,
            set_trigger_key,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            if let Some(window) = app.get_webview_window("overlay") {
                overlay::configure_overlay_window(&window);
                let win_app = handle.clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let state = win_app.state::<AppState>();
                        *state.session.lock().unwrap() = None;
                        overlay::hide_overlay_window(&win_app);
                    }
                    WindowEvent::Focused(false) => {
                        let should_hide = {
                            let state = win_app.state::<AppState>();
                            let guard = state.session.lock().unwrap();
                            match guard.as_ref() {
                                Some(session) => {
                                    (session.mode == InteractionMode::Toggle
                                        || session.view == OverlayView::QuickNote)
                                        && session.opened_at.elapsed()
                                            > Duration::from_millis(220)
                                }
                                None => false,
                            }
                        };
                        if should_hide {
                            let state = win_app.state::<AppState>();
                            *state.session.lock().unwrap() = None;
                            overlay::hide_overlay_window(&win_app);
                        }
                    }
                    _ => {}
                });
            } else {
                eprintln!("[JustShortcut] WebviewWindow 'overlay' not found during setup");
            }

            let controls = tray::setup_tray(&handle, &tray_initial_cfg)?;
            {
                let state = handle.state::<AppState>();
                *state.tray.lock().unwrap() = Some(controls);
            }

            let wake_handle = handle.clone();
            single_instance::SingleInstanceGuard::spawn_wake_listener_raw(
                wake_event_raw,
                move || {
                    open_settings_window(&wake_handle);
                },
            );

            hook::start_hook(handle, initial_modifier, initial_button, initial_mode);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Just Shortcut");

    drop(instance_guard);
}
