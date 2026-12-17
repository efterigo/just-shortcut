use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::config::SlotActionType;
use crate::overlay::{self, OverlayView};
use crate::AppState;

static TIMER_GENERATION: AtomicU64 = AtomicU64::new(0);
static TIMER_ACTIVE: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickNoteOpenPayload {
    pub notes_file_path: String,
    pub radius: f64,
    pub glass_opacity: f64,
    pub glass_tint: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickNoteReceipt {
    pub saved_to: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionFeedbackPayload {
    pub quadrant_id: String,
    pub title: String,
    pub subtitle: String,
    pub accent_color: String,
    pub is_error: bool,
}

#[cfg(windows)]
pub fn local_timestamp_string() -> String {
    use windows::Win32::System::SystemInformation::GetLocalTime;

    let st = unsafe { GetLocalTime() };
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond
    )
}

#[cfg(not(windows))]
pub fn local_timestamp_string() -> String {
    "2026-12-16 00:00:00".to_string()
}

pub fn expand_path_vars(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
            return PathBuf::from(home).join(rest).to_string_lossy().into_owned();
        }
    }

    // Expand %ENV_VAR% segments on Windows
    let mut out = String::with_capacity(trimmed.len());
    let mut chars = trimmed.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '%' {
            let mut var_name = String::new();
            let mut closed = false;
            while let Some(&next_ch) = chars.peek() {
                chars.next();
                if next_ch == '%' {
                    closed = true;
                    break;
                }
                var_name.push(next_ch);
            }
            if closed && !var_name.is_empty() {
                if let Ok(val) = std::env::var(&var_name) {
                    out.push_str(&val);
                } else {
                    out.push('%');
                    out.push_str(&var_name);
                    out.push('%');
                }
            } else {
                out.push('%');
                out.push_str(&var_name);
            }
        } else {
            out.push(ch);
        }
    }
    out
}

pub fn append_quick_note_to_path(path: &Path, raw_content: &str) -> Result<QuickNoteReceipt, String> {
    let trimmed = raw_content.trim();
    if trimmed.is_empty() {
        return Err("Note cannot be empty.".to_string());
    }

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "Failed to create notes directory {}: {e}",
                    parent.display()
                )
            })?;
        }
    }

    let needs_header = match fs::metadata(path) {
        Ok(meta) => meta.len() == 0,
        Err(_) => true,
    };

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("Failed to open notes file {}: {e}", path.display()))?;

    if needs_header {
        file.write_all(b"# Just Shortcut \xE2\x80\x94 Quick Notes\n\n")
            .map_err(|e| format!("Failed to write notes header: {e}"))?;
    }

    let timestamp = local_timestamp_string();
    let normalized_lines: Vec<&str> = trimmed.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let formatted_body = normalized_lines.join(" — ");

    let entry = format!("- **[{timestamp}]** {formatted_body}\n");
    file.write_all(entry.as_bytes())
        .map_err(|e| format!("Failed to save note: {e}"))?;
    file.flush()
        .map_err(|e| format!("Failed to flush notes file: {e}"))?;

    Ok(QuickNoteReceipt {
        saved_to: path.to_string_lossy().into_owned(),
        timestamp,
    })
}

#[cfg(windows)]
pub fn copy_text_to_clipboard(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    const CF_UNICODETEXT_FORMAT: u32 = 13;

    let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = utf16.len() * std::mem::size_of::<u16>();

    unsafe {
        let mut opened = false;
        for _ in 0..4 {
            if OpenClipboard(None).is_ok() {
                opened = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(12));
        }
        if !opened {
            return Err("Windows clipboard is locked by another application.".to_string());
        }

        if let Err(err) = EmptyClipboard() {
            let _ = CloseClipboard();
            return Err(format!("Failed to clear clipboard: {err}"));
        }

        let hmem: HGLOBAL = match GlobalAlloc(GMEM_MOVEABLE, byte_len) {
            Ok(h) => h,
            Err(err) => {
                let _ = CloseClipboard();
                return Err(format!("Failed to allocate clipboard memory: {err}"));
            }
        };

        let locked_ptr = GlobalLock(hmem);
        if locked_ptr.is_null() {
            let _ = GlobalFree(hmem);
            let _ = CloseClipboard();
            return Err("Failed to lock clipboard memory.".to_string());
        }

        std::ptr::copy_nonoverlapping(utf16.as_ptr() as *const u8, locked_ptr as *mut u8, byte_len);
        let _ = GlobalUnlock(hmem);

        let set_res = SetClipboardData(CF_UNICODETEXT_FORMAT, HANDLE(hmem.0));
        let _ = CloseClipboard();

        if let Err(err) = set_res {
            let _ = GlobalFree(hmem);
            return Err(format!("Failed to copy text to clipboard: {err}"));
        }
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn copy_text_to_clipboard(_text: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn launch_target_with_args(raw_target: &str, raw_args: &str) -> Result<String, String> {
    use windows::core::{w, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let expanded = expand_path_vars(raw_target);
    if expanded.is_empty() {
        return Err("Launcher target is empty.".to_string());
    }

    let expanded_args = expand_path_vars(raw_args);
    let wide_target: Vec<u16> = expanded.encode_utf16().chain(std::iter::once(0)).collect();
    let wide_args: Vec<u16> = expanded_args
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let params_ptr = if expanded_args.is_empty() {
        PCWSTR::null()
    } else {
        PCWSTR(wide_args.as_ptr())
    };

    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(wide_target.as_ptr()),
            params_ptr,
            None,
            SW_SHOWNORMAL,
        )
    };

    let code = result.0 as isize;
    if code <= 32 {
        return Err(format!(
            "Failed to open '{}' (Win32 ShellExecute code {code}).",
            expanded
        ));
    }

    Ok(expanded)
}

#[cfg(not(windows))]
pub fn launch_target_with_args(raw_target: &str, _raw_args: &str) -> Result<String, String> {
    let expanded = expand_path_vars(raw_target);
    if expanded.is_empty() {
        return Err("Launcher target is empty.".to_string());
    }
    Ok(expanded)
}

pub fn launch_target(raw_target: &str) -> Result<String, String> {
    launch_target_with_args(raw_target, "")
}

/// Opens a native Windows File or Folder picker via COM `IFileOpenDialog`.
#[cfg(windows)]
pub fn pick_native_path(pick_folder: bool, owner_hwnd: Option<isize>) -> Result<Option<String>, String> {
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{
        FileOpenDialog, IFileOpenDialog, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
        FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
    };

    unsafe {
        let init_hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = init_hr.is_ok();

        let outcome = (|| -> Result<Option<String>, String> {
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("Failed to create FileOpenDialog: {e}"))?;

            let mut options = dialog
                .GetOptions()
                .map_err(|e| format!("Failed to read dialog options: {e}"))?;
            options |= FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
            if pick_folder {
                options |= FOS_PICKFOLDERS;
            } else {
                options |= FOS_FILEMUSTEXIST;
                let filters = [
                    COMDLG_FILTERSPEC {
                        pszName: w!("Applications & Shortcuts (*.exe;*.lnk;*.bat;*.cmd)"),
                        pszSpec: w!("*.exe;*.lnk;*.bat;*.cmd"),
                    },
                    COMDLG_FILTERSPEC {
                        pszName: w!("All Files (*.*)"),
                        pszSpec: w!("*.*"),
                    },
                ];
                let _ = dialog.SetFileTypes(&filters);
            }
            dialog
                .SetOptions(options)
                .map_err(|e| format!("Failed to set dialog options: {e}"))?;

            let title = if pick_folder {
                w!("Select Folder — Just Shortcut")
            } else {
                w!("Select Application or File — Just Shortcut")
            };
            let _ = dialog.SetTitle(PCWSTR(title.as_ptr()));

            let owner = owner_hwnd
                .filter(|&h| h != 0)
                .map(|h| HWND(h as *mut core::ffi::c_void))
                .unwrap_or_default();

            if let Err(err) = dialog.Show(owner) {
                if err.code() == ERROR_CANCELLED.to_hresult() {
                    return Ok(None);
                }
                return Err(format!("Failed to show dialog: {err}"));
            }

            let item = dialog
                .GetResult()
                .map_err(|e| format!("Failed to read dialog result: {e}"))?;
            let pwstr = item
                .GetDisplayName(SIGDN_FILESYSPATH)
                .map_err(|e| format!("Failed to read selected path: {e}"))?;
            if pwstr.is_null() {
                return Ok(None);
            }
            let mut len = 0usize;
            while *pwstr.0.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(pwstr.0, len);
            let path_str = String::from_utf16_lossy(slice);
            CoTaskMemFree(Some(pwstr.0 as *const core::ffi::c_void));
            Ok(Some(path_str))
        })();

        if should_uninit {
            CoUninitialize();
        }

        outcome
    }
}

#[cfg(not(windows))]
pub fn pick_native_path(_pick_folder: bool, _owner_hwnd: Option<isize>) -> Result<Option<String>, String> {
    Ok(None)
}

pub fn normalize_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL is empty.".to_string());
    }
    if trimmed.contains("://") || trimmed.starts_with("mailto:") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("https://{trimmed}"))
    }
}

#[cfg(windows)]
fn build_windows_shell_command(cmd: &str) -> std::process::Command {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    // Pass `/D /S /C "<cmd>"` via `raw_arg` so Rust never backslash-escapes inner double quotes
    // (such as `start "" "C:\Program Files"`) and `cmd.exe /S` strips only our outer quote pair.
    let mut command = Command::new("cmd");
    command
        .raw_arg(format!("/S /C \"{cmd}\""))
        .creation_flags(CREATE_NO_WINDOW);
    command
}

#[cfg(windows)]
pub fn run_shell_command(raw_cmd: &str) -> Result<String, String> {
    let cmd = raw_cmd.trim();
    if cmd.is_empty() {
        return Err("Command is empty.".to_string());
    }

    build_windows_shell_command(cmd)
        .spawn()
        .map_err(|e| format!("Failed to run command '{cmd}': {e}"))?;

    Ok(cmd.to_string())
}

#[cfg(not(windows))]
pub fn run_shell_command(raw_cmd: &str) -> Result<String, String> {
    let cmd = raw_cmd.trim();
    if cmd.is_empty() {
        return Err("Command is empty.".to_string());
    }
    Ok(cmd.to_string())
}

/// Manages Windows autostart safely via `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`.
#[cfg(windows)]
pub fn set_start_with_windows(enabled: bool) -> Result<(), String> {
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::ERROR_FILE_NOT_FOUND;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

    const RUN_SUBKEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const VALUE_NAME: PCWSTR = w!("JustShortcut");

    unsafe {
        let mut hkey = HKEY::default();
        let open_res = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            RUN_SUBKEY,
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if open_res.is_err() {
            return Err(format!("Failed to open Run registry key: {open_res:?}"));
        }

        let op_result = if enabled {
            let exe_path = std::env::current_exe()
                .map_err(|e| format!("Failed to resolve executable path: {e}"))?;
            let quoted = format!("\"{}\"", exe_path.to_string_lossy());
            let utf16: Vec<u16> = quoted.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes = std::slice::from_raw_parts(
                utf16.as_ptr() as *const u8,
                utf16.len() * std::mem::size_of::<u16>(),
            );
            let set_res = RegSetValueExW(hkey, VALUE_NAME, 0, REG_SZ, Some(bytes));
            if set_res.is_ok() {
                Ok(())
            } else {
                Err(format!("Failed to write autostart registry entry: {set_res:?}"))
            }
        } else {
            let del_res = RegDeleteValueW(hkey, VALUE_NAME);
            if del_res.is_ok() || del_res == ERROR_FILE_NOT_FOUND {
                Ok(())
            } else {
                Err(format!("Failed to remove autostart registry entry: {del_res:?}"))
            }
        };

        let _ = RegCloseKey(hkey);
        op_result
    }
}

#[cfg(not(windows))]
pub fn set_start_with_windows(_enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn get_start_with_windows() -> bool {
    use windows::core::{w, PCWSTR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
    };

    const RUN_SUBKEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const VALUE_NAME: PCWSTR = w!("JustShortcut");

    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            RUN_SUBKEY,
            0,
            KEY_QUERY_VALUE,
            &mut hkey,
        )
        .is_err()
        {
            return false;
        }
        let exists = RegQueryValueExW(hkey, VALUE_NAME, None, None, None, None).is_ok();
        let _ = RegCloseKey(hkey);
        exists
    }
}

#[cfg(not(windows))]
pub fn get_start_with_windows() -> bool {
    false
}

pub fn start_focus_timer(app: &AppHandle, duration: Duration, label: String) {
    let gen = TIMER_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    TIMER_ACTIVE.store(true, Ordering::SeqCst);

    sync_tray_timer_label(app, Some(&format!("Timer active: {label}")));

    let app_clone = app.clone();
    std::thread::Builder::new()
        .name(format!("just-shortcut-timer-{gen}"))
        .spawn(move || {
            let started = Instant::now();
            let mut last_minute_shown = u64::MAX;

            while started.elapsed() < duration {
                if TIMER_GENERATION.load(Ordering::SeqCst) != gen {
                    return;
                }

                let remaining = duration.saturating_sub(started.elapsed());
                let mins_left = (remaining.as_secs() + 59) / 60;
                if duration.as_secs() >= 60 && mins_left != last_minute_shown {
                    last_minute_shown = mins_left;
                    sync_tray_timer_label(
                        &app_clone,
                        Some(&format!("Timer active: ~{mins_left}m remaining")),
                    );
                }

                let sleep_step = remaining.min(Duration::from_millis(500));
                std::thread::sleep(sleep_step);
            }

            if TIMER_GENERATION.load(Ordering::SeqCst) != gen {
                return;
            }

            TIMER_ACTIVE.store(false, Ordering::SeqCst);
            sync_tray_timer_label(&app_clone, None);

            send_timer_finished_notification(&app_clone, &label);
        })
        .expect("failed to spawn focus timer thread");
}

pub fn cancel_focus_timer(app: &AppHandle) -> bool {
    let was_active = TIMER_ACTIVE.swap(false, Ordering::SeqCst);
    TIMER_GENERATION.fetch_add(1, Ordering::SeqCst);
    sync_tray_timer_label(app, None);
    was_active
}

fn sync_tray_timer_label(app: &AppHandle, status_text: Option<&str>) {
    let state = app.state::<AppState>();
    let guard = state.tray.lock().unwrap();
    if let Some(tray) = guard.as_ref() {
        tray.sync_timer_status(status_text);
    }
}

fn send_timer_finished_notification(app: &AppHandle, label: &str) {
    use tauri_plugin_notification::NotificationExt;

    let body = format!("Reminder '{label}' has finished.");
    if let Err(err) = app
        .notification()
        .builder()
        .title("Just Shortcut — Time's Up!")
        .body(&body)
        .show()
    {
        eprintln!("[JustShortcut] Failed to send Windows toast notification: {err}");
    }

    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Diagnostics::Debug::MessageBeep;
        use windows::Win32::UI::WindowsAndMessaging::MB_ICONASTERISK;
        let _ = MessageBeep(MB_ICONASTERISK);
    }
}

fn truncate_preview(s: &str, max_chars: usize) -> String {
    let single_line = s.lines().next().unwrap_or("").trim();
    let count = single_line.chars().count();
    if count <= max_chars {
        single_line.to_string()
    } else {
        let prefix: String = single_line.chars().take(max_chars.saturating_sub(1)).collect();
        format!("{prefix}…")
    }
}

/// Unified dynamic dispatcher for all configurable N-slice radial slots.
pub fn execute_quadrant_action(app: &AppHandle, quadrant_id: &str) -> Result<String, String> {
    let config = {
        let state = app.state::<AppState>();
        let guard = state.config.lock().unwrap();
        guard.clone()
    };

    let slot = config
        .find_slot(quadrant_id)
        .ok_or_else(|| format!("Unknown slot id: {quadrant_id}"))?
        .clone();

    match slot.action_type {
        SlotActionType::Disabled => {
            let state = app.state::<AppState>();
            *state.session.lock().unwrap() = None;
            overlay::hide_overlay_window(app);
            Ok("slot_disabled".to_string())
        }
        SlotActionType::QuickNote => {
            let target_path = if slot.action_value.trim().is_empty() {
                config.notes_file_path.clone()
            } else {
                slot.action_value.clone()
            };

            let gen = {
                let state = app.state::<AppState>();
                let mut guard = state.session.lock().unwrap();
                if let Some(session) = guard.as_mut() {
                    session.view = OverlayView::QuickNote;
                    session.opened_at = Instant::now();
                    session.active_note_path = Some(target_path.clone());
                    session.generation
                } else {
                    0
                }
            };

            overlay::activate_overlay_for_quick_note(app);

            if let Some(window) = app.get_webview_window("overlay") {
                let _ = window.emit(
                    "overlay://quick-note",
                    QuickNoteOpenPayload {
                        notes_file_path: target_path,
                        radius: config.clamped_radius(),
                        glass_opacity: config.clamped_glass_opacity(),
                        glass_tint: config.glass_tint.clone(),
                    },
                );
            }

            Ok(format!("quick_note_opened:{gen}"))
        }
        SlotActionType::QuickSnippet => {
            let text = if slot.action_value.is_empty() {
                config.snippet_text.clone()
            } else {
                slot.action_value.clone()
            };

            let feedback = match copy_text_to_clipboard(&text) {
                Ok(()) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Snippet Copied".to_string(),
                    subtitle: truncate_preview(&text, 34),
                    accent_color: slot.accent_color.clone(),
                    is_error: false,
                },
                Err(err) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Copy Failed".to_string(),
                    subtitle: truncate_preview(&err, 36),
                    accent_color: "#f87171".to_string(),
                    is_error: true,
                },
            };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(520));
            Ok("snippet_copied".to_string())
        }
        SlotActionType::QuickTimer => {
            let mins = slot
                .action_value
                .trim()
                .parse::<u32>()
                .unwrap_or_else(|_| config.clamped_timer_minutes())
                .clamp(1, 240);
            let label = format!("{mins}m focus");
            start_focus_timer(app, Duration::from_secs(u64::from(mins) * 60), label);

            let feedback = ActionFeedbackPayload {
                quadrant_id: slot.id.clone(),
                title: format!("Timer {mins}m Started"),
                subtitle: "Windows notification active".to_string(),
                accent_color: slot.accent_color.clone(),
                is_error: false,
            };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(520));
            Ok("timer_started".to_string())
        }
        SlotActionType::LaunchApp => {
            let target = if slot.action_value.trim().is_empty() {
                config.launcher_target.clone()
            } else {
                slot.action_value.clone()
            };

            let feedback = match launch_target_with_args(&target, &slot.action_args) {
                Ok(opened) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "App Launched".to_string(),
                    subtitle: truncate_preview(&opened, 34),
                    accent_color: slot.accent_color.clone(),
                    is_error: false,
                },
                Err(err) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Launch Failed".to_string(),
                    subtitle: truncate_preview(&err, 36),
                    accent_color: "#f87171".to_string(),
                    is_error: true,
                },
            };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(420));
            Ok("app_launched".to_string())
        }
        SlotActionType::OpenFolder => {
            let feedback = match launch_target(&slot.action_value) {
                Ok(opened) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Folder Opened".to_string(),
                    subtitle: truncate_preview(&opened, 34),
                    accent_color: slot.accent_color.clone(),
                    is_error: false,
                },
                Err(err) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Failed to Open Folder".to_string(),
                    subtitle: truncate_preview(&err, 36),
                    accent_color: "#f87171".to_string(),
                    is_error: true,
                },
            };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(420));
            Ok("folder_opened".to_string())
        }
        SlotActionType::OpenUrl => {
            let feedback =
                match normalize_url(&slot.action_value).and_then(|url| launch_target(&url)) {
                    Ok(opened) => ActionFeedbackPayload {
                        quadrant_id: slot.id.clone(),
                        title: "URL Opened".to_string(),
                        subtitle: truncate_preview(&opened, 34),
                        accent_color: slot.accent_color.clone(),
                        is_error: false,
                    },
                    Err(err) => ActionFeedbackPayload {
                        quadrant_id: slot.id.clone(),
                        title: "Failed to Open URL".to_string(),
                        subtitle: truncate_preview(&err, 36),
                        accent_color: "#f87171".to_string(),
                        is_error: true,
                    },
                };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(420));
            Ok("url_opened".to_string())
        }
        SlotActionType::RunCommand => {
            let feedback = match run_shell_command(&slot.action_value) {
                Ok(cmd) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Command Executed".to_string(),
                    subtitle: truncate_preview(&cmd, 34),
                    accent_color: slot.accent_color.clone(),
                    is_error: false,
                },
                Err(err) => ActionFeedbackPayload {
                    quadrant_id: slot.id.clone(),
                    title: "Command Failed".to_string(),
                    subtitle: truncate_preview(&err, 36),
                    accent_color: "#f87171".to_string(),
                    is_error: true,
                },
            };

            emit_feedback_and_schedule_close(app, feedback, Duration::from_millis(450));
            Ok("command_executed".to_string())
        }
    }
}

fn emit_feedback_and_schedule_close(
    app: &AppHandle,
    payload: ActionFeedbackPayload,
    delay: Duration,
) {
    // Make the overlay click-through at 0 ms so clicks and scroll wheel immediately
    // reach the window underneath while the brief feedback pill is displayed.
    overlay::set_overlay_click_through(app, true);

    let target_gen = {
        let state = app.state::<AppState>();
        let mut guard = state.session.lock().unwrap();
        if let Some(session) = guard.as_mut() {
            session.view = OverlayView::Feedback;
            session.generation
        } else {
            overlay::next_session_generation()
        }
    };

    if let Some(window) = app.get_webview_window("overlay") {
        let _ = window.emit("overlay://feedback", payload);
    }

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        overlay::close_session_if_generation(&app_clone, target_gen);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_note_creates_header_and_appends_timestamped_entries() {
        let temp_dir = std::env::temp_dir().join(format!(
            "just_shortcut_notes_test_{}",
            std::process::id()
        ));
        let note_path = temp_dir.join("JustShortcut").join("quick-notes.md");

        assert!(append_quick_note_to_path(&note_path, "   ").is_err());

        let r1 = append_quick_note_to_path(&note_path, "Ide fitur Liquid Glass v2")
            .expect("first note");
        assert!(!r1.timestamp.is_empty());

        let _r2 = append_quick_note_to_path(&note_path, "Baris satu\nBaris dua")
            .expect("second note");

        let content = fs::read_to_string(&note_path).expect("read markdown");
        assert!(content.starts_with("# Just Shortcut — Quick Notes\n\n"));
        assert!(content.contains("Ide fitur Liquid Glass v2"));
        assert!(content.contains("Baris satu — Baris dua"));
        assert_eq!(content.matches("- **[").count(), 2);

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn expand_path_vars_expands_percent_variables() {
        std::env::set_var("JS_TEST_DIR", "D:\\NotesTest");
        let expanded = expand_path_vars("%JS_TEST_DIR%\\quick-notes.md");
        assert_eq!(expanded, "D:\\NotesTest\\quick-notes.md");
    }

    #[cfg(windows)]
    #[test]
    fn quoted_shell_command_preserves_double_quotes_via_raw_arg() {
        let temp_dir = std::env::temp_dir().join(format!(
            "just shortcut quoted test {}",
            std::process::id()
        ));
        fs::create_dir_all(&temp_dir).expect("create temp dir with spaces");
        let target_file = temp_dir.join("quoted output.txt");

        // Command with multiple double-quoted segments & spaces (mirrors `start "" "C:\Program Files"`)
        let raw_cmd = format!(
            "cmd /d /c echo \"quoted payload\" > \"{}\"",
            target_file.display()
        );
        let status = build_windows_shell_command(&raw_cmd)
            .status()
            .expect("execute quoted command");
        assert!(status.success(), "cmd /D /S /C with raw_arg must succeed");

        let written = fs::read_to_string(&target_file).expect("read output file");
        assert!(
            written.contains("\"quoted payload\""),
            "inner double quotes must be preserved verbatim, got: {written}"
        );

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
