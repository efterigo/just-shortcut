use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use serde::Serialize;
use tauri::{
    window::Color, AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};

use crate::backdrop::{self, BackdropMeta};
use crate::config::{outer_cancel_radius_for, AppConfig, InteractionMode, RadialSlot};
use crate::{hook, AppState};

/// Extra logical pixels around the outer ring so spring scale-up and ambient shadows never clip.
pub const OVERLAY_MARGIN_LOGICAL: f64 = 124.0;
/// Minimum logical stage size so the Quick Note Liquid Glass card (348px wide) + shadow never clips.
pub const MIN_STAGE_LOGICAL: f64 = 400.0;

static SESSION_GENERATION: AtomicU64 = AtomicU64::new(0);

pub fn next_session_generation() -> u64 {
    SESSION_GENERATION.fetch_add(1, Ordering::SeqCst) + 1
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OverlayView {
    Radial,
    QuickNote,
    Feedback,
}

#[derive(Debug, Clone)]
pub struct OverlaySession {
    pub generation: u64,
    pub view: OverlayView,
    pub press_x: i32,
    pub press_y: i32,
    pub center_x: i32,
    pub center_y: i32,
    pub scale_factor: f64,
    pub opened_at: Instant,
    pub outer_radius: f64,
    pub inner_deadzone: f64,
    pub outer_cancel_enabled: bool,
    pub outer_cancel_multiplier: f64,
    pub rotation_offset_deg: f64,
    pub slot_count: usize,
    pub active_note_path: Option<String>,
    pub mode: InteractionMode,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RadialOpenPayload {
    pub mode: InteractionMode,
    pub radius: f64,
    pub inner_deadzone: f64,
    pub outer_cancel_enabled: bool,
    pub outer_cancel_multiplier: f64,
    pub rotation_offset_deg: f64,
    pub glass_opacity: f64,
    pub glass_blur: f64,
    pub refraction_strength: f64,
    pub rim_intensity: f64,
    pub glass_tint: String,
    pub slots: Vec<RadialSlot>,
    pub scale_factor: f64,
    pub backdrop: Option<BackdropMeta>,
}

/// Pure coordinate clamp helper ensuring the entire overlay stays inside the target monitor's work area.
/// Returns `(top_left_x, top_left_y, actual_center_x, actual_center_y)` in physical screen pixels.
pub fn clamp_overlay_origin(
    cursor_x: i32,
    cursor_y: i32,
    win_w: i32,
    win_h: i32,
    mon_left: i32,
    mon_top: i32,
    mon_right: i32,
    mon_bottom: i32,
) -> (i32, i32, i32, i32) {
    let max_x = (mon_right - win_w).max(mon_left);
    let max_y = (mon_bottom - win_h).max(mon_top);

    let top_left_x = (cursor_x - win_w / 2).clamp(mon_left, max_x);
    let top_left_y = (cursor_y - win_h / 2).clamp(mon_top, max_y);

    let actual_center_x = top_left_x + win_w / 2;
    let actual_center_y = top_left_y + win_h / 2;

    (top_left_x, top_left_y, actual_center_x, actual_center_y)
}

#[cfg(windows)]
fn apply_overlay_ex_style(window: &WebviewWindow, no_activate: bool, click_through: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT,
    };

    if let Ok(raw_hwnd) = window.hwnd() {
        let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut desired = ex_style | (WS_EX_TOOLWINDOW.0 as isize);
            if no_activate {
                desired |= WS_EX_NOACTIVATE.0 as isize;
            } else {
                desired &= !(WS_EX_NOACTIVATE.0 as isize);
            }
            if click_through {
                desired |= WS_EX_TRANSPARENT.0 as isize;
            } else {
                desired &= !(WS_EX_TRANSPARENT.0 as isize);
            }
            if desired != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
            }
        }
    }
    let _ = window.set_ignore_cursor_events(click_through);
}

#[cfg(not(windows))]
fn apply_overlay_ex_style(window: &WebviewWindow, _no_activate: bool, click_through: bool) {
    let _ = window.set_ignore_cursor_events(click_through);
}

/// Immediately toggles click-through (`WS_EX_TRANSPARENT` + `set_ignore_cursor_events`)
/// on the main UI thread so clicks and scroll events pass straight through to the window below.
pub fn set_overlay_click_through(app: &AppHandle, click_through: bool) {
    if click_through {
        hook::set_radial_input_active(false, false);
    }
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = app_main.get_webview_window("overlay") {
            apply_overlay_ex_style(&window, true, click_through);
        }
    });
}

#[cfg(windows)]
pub fn configure_overlay_window(window: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWCP_DONOTROUND, DWMWA_BORDER_COLOR,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWM_WINDOW_CORNER_PREFERENCE,
    };

    let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));

    if let Ok(raw_hwnd) = window.hwnd() {
        let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
        unsafe {
            let corner_pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                (&corner_pref as *const DWM_WINDOW_CORNER_PREFERENCE).cast(),
                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
            );

            let border_none: u32 = 0xFFFF_FFFE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                (&border_none as *const u32).cast(),
                std::mem::size_of::<u32>() as u32,
            );
        }
    }

    // Start non-activating and click-through while hidden.
    apply_overlay_ex_style(window, true, true);
}

#[cfg(not(windows))]
pub fn configure_overlay_window(window: &WebviewWindow) {
    let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
    apply_overlay_ex_style(window, true, true);
}

#[cfg(windows)]
pub fn get_current_cursor_pos() -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut pt = POINT::default();
    unsafe {
        if GetCursorPos(&mut pt).is_ok() {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

#[cfg(not(windows))]
pub fn get_current_cursor_pos() -> Option<(i32, i32)> {
    Some((640, 360))
}

#[cfg(windows)]
fn get_dpi_scale_and_bounds(phys_x: i32, phys_y: i32) -> (f64, (i32, i32, i32, i32)) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

    unsafe {
        let hmon = MonitorFromPoint(
            POINT {
                x: phys_x,
                y: phys_y,
            },
            MONITOR_DEFAULTTONEAREST,
        );

        let mut dpi_x: u32 = 96;
        let mut dpi_y: u32 = 96;
        let scale = if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
            && dpi_x > 0
        {
            dpi_x as f64 / 96.0
        } else {
            1.0
        };

        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
            let r = mi.rcMonitor;
            (scale, (r.left, r.top, r.right, r.bottom))
        } else {
            (scale, (0, 0, 1920, 1080))
        }
    }
}

#[cfg(not(windows))]
fn get_dpi_scale_and_bounds(_phys_x: i32, _phys_y: i32) -> (f64, (i32, i32, i32, i32)) {
    (1.0, (0, 0, 1920, 1080))
}

pub fn get_primary_center_pos() -> (i32, i32) {
    let (_scale, (left, top, right, bottom)) = get_dpi_scale_and_bounds(0, 0);
    ((left + right) / 2, (top + bottom) / 2)
}

pub fn show_overlay_at(
    app: &AppHandle,
    phys_x: i32,
    phys_y: i32,
    mode: InteractionMode,
    config: &AppConfig,
) -> Result<OverlaySession, String> {
    let window = app
        .get_webview_window("overlay")
        .ok_or_else(|| "Overlay window not found".to_string())?;

    let radius = config.clamped_radius();
    let inner_deadzone = config.clamped_inner_deadzone();
    let outer_cancel_enabled = config.outer_cancel_enabled;
    let outer_cancel_multiplier = config.clamped_outer_cancel_multiplier();
    let rotation_offset_deg = config.clamped_rotation_offset_deg();
    let slot_count = config.slots.len();
    let (scale_factor, (mon_left, mon_top, mon_right, mon_bottom)) =
        get_dpi_scale_and_bounds(phys_x, phys_y);

    let logical_size = (radius * 2.0 + OVERLAY_MARGIN_LOGICAL).max(MIN_STAGE_LOGICAL);
    let phys_size = (logical_size * scale_factor).round() as i32;

    let (top_left_x, top_left_y, center_x, center_y) = clamp_overlay_origin(
        phys_x, phys_y, phys_size, phys_size, mon_left, mon_top, mon_right, mon_bottom,
    );

    // Ensure the overlay is never visible during BitBlt (e.g. rapid re-trigger during feedback pill).
    if hook::is_overlay_visible() {
        let _ = window.hide();
        #[cfg(windows)]
        unsafe {
            let _ = windows::Win32::Graphics::Dwm::DwmFlush();
        }
    }

    // Optical Liquid Glass: grab the exact screen rect BEFORE the overlay becomes visible.
    let backdrop_meta =
        match backdrop::capture_backdrop(top_left_x, top_left_y, phys_size, phys_size) {
            Ok((frame, meta)) => {
                let state = app.state::<AppState>();
                *state.backdrop.lock().unwrap() = Some(frame);
                Some(meta)
            }
            Err(err) => {
                eprintln!("[JustShortcut] backdrop capture failed: {err}");
                None
            }
        };

    let outside_limit_logical = if outer_cancel_enabled {
        outer_cancel_radius_for(radius, outer_cancel_multiplier)
    } else {
        radius + 24.0
    };
    let outer_radius_phys = (outside_limit_logical * scale_factor).round() as i32;
    hook::sync_overlay_state(true, center_x, center_y, outer_radius_phys);
    hook::set_quick_note_active(false, 0, 0);
    hook::set_radial_input_active(true, mode == InteractionMode::Toggle);

    let payload = RadialOpenPayload {
        mode,
        radius,
        inner_deadzone,
        outer_cancel_enabled,
        outer_cancel_multiplier,
        rotation_offset_deg,
        glass_opacity: config.clamped_glass_opacity(),
        glass_blur: config.clamped_glass_blur(),
        refraction_strength: config.clamped_refraction_strength(),
        rim_intensity: config.clamped_rim_intensity(),
        glass_tint: config.glass_tint.clone(),
        slots: config.slots.clone(),
        scale_factor,
        backdrop: backdrop_meta,
    };

    // Execute all HWND/Win32 operations strictly on the main UI thread to avoid cross-thread deadlocks.
    let app_main = app.clone();
    app.run_on_main_thread(move || {
        let Some(win) = app_main.get_webview_window("overlay") else {
            return;
        };
        let _ = win.set_size(PhysicalSize::new(phys_size as u32, phys_size as u32));
        let _ = win.set_position(PhysicalPosition::new(top_left_x, top_left_y));
        let _ = win.set_always_on_top(true);
        let _ = win.emit("radial://open", payload);

        #[cfg(windows)]
        {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW,
                SW_SHOWNOACTIVATE,
            };

            // Keep WS_EX_NOACTIVATE set so the underlying window never loses focus,
            // and clear WS_EX_TRANSPARENT so the radial menu accepts pointer interaction.
            apply_overlay_ex_style(&win, true, false);

            if let Ok(raw_hwnd) = win.hwnd() {
                let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        top_left_x,
                        top_left_y,
                        phys_size,
                        phys_size,
                        SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    );
                }
            } else {
                let _ = win.show();
            }
        }

        #[cfg(not(windows))]
        {
            apply_overlay_ex_style(&win, true, false);
            let _ = win.show();
        }
    })
    .map_err(|e| e.to_string())?;

    Ok(OverlaySession {
        generation: next_session_generation(),
        view: OverlayView::Radial,
        press_x: phys_x,
        press_y: phys_y,
        center_x,
        center_y,
        scale_factor,
        opened_at: Instant::now(),
        outer_radius: radius,
        inner_deadzone,
        outer_cancel_enabled,
        outer_cancel_multiplier,
        rotation_offset_deg,
        slot_count,
        active_note_path: None,
        mode,
    })
}

/// Activates and focuses the overlay window so the Quick Note input can immediately accept typing,
/// even when triggered from `HoldAndRelease` (`SW_SHOWNOACTIVATE`).
pub fn activate_overlay_for_quick_note(app: &AppHandle) {
    let scale = {
        let state = app.state::<AppState>();
        let guard = state.session.lock().unwrap();
        guard.as_ref().map(|s| s.scale_factor).unwrap_or(1.0)
    };

    let half_w_phys = (192.0 * scale).round() as i32;
    let half_h_phys = (118.0 * scale).round() as i32;
    hook::set_radial_input_active(false, false);
    hook::set_quick_note_active(true, half_w_phys, half_h_phys);

    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = app_main.get_webview_window("overlay") {
            // Clear both WS_EX_NOACTIVATE and WS_EX_TRANSPARENT so Quick Note can accept focus & clicks.
            apply_overlay_ex_style(&window, false, false);

            #[cfg(windows)]
            if let Ok(raw_hwnd) = window.hwnd() {
                use windows::Win32::Foundation::HWND;
                use windows::Win32::UI::WindowsAndMessaging::{
                    SetForegroundWindow, ShowWindow, SW_SHOW,
                };

                let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_SHOW);
                    let _ = SetForegroundWindow(hwnd);
                }
            }

            let _ = window.show();
            let _ = window.set_focus();
        }
    });
}

pub fn close_session_if_generation(app: &AppHandle, expected_gen: u64) {
    let should_hide = {
        let state = app.state::<AppState>();
        let mut guard = state.session.lock().unwrap();
        match guard.as_ref() {
            Some(session) if session.generation == expected_gen => {
                *guard = None;
                true
            }
            _ => false,
        }
    };

    if should_hide {
        hide_overlay_window(app);
    }
}

pub fn hide_overlay_window(app: &AppHandle) {
    hook::set_radial_input_active(false, false);
    hook::set_quick_note_active(false, 0, 0);
    hook::sync_overlay_state(false, 0, 0, 0);

    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = app_main.get_webview_window("overlay") {
            // 1. Immediately become click-through so mouse clicks & scroll wheel pass through at 0 ms.
            apply_overlay_ex_style(&window, true, true);

            // 2. Immediately hide the Win32 HWND on the main thread without waiting for animations.
            #[cfg(windows)]
            if let Ok(raw_hwnd) = window.hwnd() {
                use windows::Win32::Foundation::HWND;
                use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};

                let hwnd = HWND(raw_hwnd.0 as *mut core::ffi::c_void);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
            }

            let _ = window.hide();
            let _ = window.emit("radial://close", ());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::clamp_overlay_origin;

    #[test]
    fn centers_normally_inside_monitor() {
        let (x, y, cx, cy) = clamp_overlay_origin(960, 540, 400, 400, 0, 0, 1920, 1080);
        assert_eq!((x, y, cx, cy), (760, 340, 960, 540));
    }

    #[test]
    fn clamps_to_negative_secondary_monitor_edges() {
        let (x, y, cx, cy) = clamp_overlay_origin(-1900, 10, 400, 400, -1920, 0, 0, 1080);
        assert_eq!((x, y), (-1920, 0));
        assert_eq!((cx, cy), (-1720, 200));
    }

    #[test]
    fn clamps_to_bottom_right_edge() {
        let (x, y, cx, cy) = clamp_overlay_origin(1910, 1070, 400, 400, 0, 0, 1920, 1080);
        assert_eq!((x, y), (1520, 680));
        assert_eq!((cx, cy), (1720, 880));
    }
}
