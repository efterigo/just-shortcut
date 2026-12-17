use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU8, Ordering};
use std::sync::{mpsc, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::actions;
use crate::config::{
    compute_slot_index, outer_cancel_radius_for, trigger_parts_from_legacy, InteractionMode,
    SlotActionType, TriggerKey, TriggerModifier, TriggerMouseButton,
};
use crate::overlay::{self, OverlayView};
use crate::AppState;

/// Minimum logical drag distance from the initial trigger press coordinates `(press_x, press_y)`
/// required to select/execute a slot in `HoldAndRelease` mode (`12 * scale_factor` physical px).
pub const MIN_HOLD_DRAG_LOGICAL: f64 = 12.0;

static TRIGGER_MODIFIER: AtomicU8 = AtomicU8::new(1); // 0=None, 1=Alt, 2=Ctrl, 3=Shift, 4=AltShift
static TRIGGER_BUTTON: AtomicU8 = AtomicU8::new(0); // 0=Right, 1=Middle, 2=Mouse4, 3=Mouse5
static INTERACTION_MODE: AtomicU8 = AtomicU8::new(0);
static OVERLAY_VISIBLE: AtomicBool = AtomicBool::new(false);
static RADIAL_INPUT_ACTIVE: AtomicBool = AtomicBool::new(false);
static RADIAL_TOGGLE_ACTIVE: AtomicBool = AtomicBool::new(false);
static QUICK_NOTE_ACTIVE: AtomicBool = AtomicBool::new(false);
static QUICK_NOTE_HALF_W_PHYS: AtomicI32 = AtomicI32::new(192);
static QUICK_NOTE_HALF_H_PHYS: AtomicI32 = AtomicI32::new(118);
static TRIGGER_HELD: AtomicBool = AtomicBool::new(false);
static OVERLAY_CENTER_X: AtomicI32 = AtomicI32::new(0);
static OVERLAY_CENTER_Y: AtomicI32 = AtomicI32::new(0);
static OVERLAY_OUTER_RADIUS_PHYS: AtomicI32 = AtomicI32::new(172);
static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);

static EVENT_SENDER: OnceLock<mpsc::Sender<HookEvent>> = OnceLock::new();

#[derive(Debug, Clone, Copy)]
enum HookEvent {
    TriggerDown { x: i32, y: i32, mask_alt: bool },
    TriggerUp { x: i32, y: i32 },
    PointerMove { x: i32, y: i32 },
    DigitPressed { slot_index: usize },
    OutsideClick,
    EscapePressed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RadialPointerPayload {
    dx: f64,
    dy: f64,
    active_quadrant: Option<String>,
    outside_cancel: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RadialCommitPayload {
    quadrant_id: String,
}

fn encode_modifier(modifier: TriggerModifier) -> u8 {
    match modifier {
        TriggerModifier::None => 0,
        TriggerModifier::Alt => 1,
        TriggerModifier::Ctrl => 2,
        TriggerModifier::Shift => 3,
        TriggerModifier::AltShift => 4,
    }
}

fn encode_button(button: TriggerMouseButton) -> u8 {
    match button {
        TriggerMouseButton::Right => 0,
        TriggerMouseButton::Middle => 1,
        TriggerMouseButton::Mouse4 => 2,
        TriggerMouseButton::Mouse5 => 3,
    }
}

fn encode_mode(mode: InteractionMode) -> u8 {
    match mode {
        InteractionMode::HoldAndRelease => 0,
        InteractionMode::Toggle => 1,
    }
}

pub fn set_trigger_binding(modifier: TriggerModifier, button: TriggerMouseButton) {
    TRIGGER_MODIFIER.store(encode_modifier(modifier), Ordering::SeqCst);
    TRIGGER_BUTTON.store(encode_button(button), Ordering::SeqCst);
    TRIGGER_HELD.store(false, Ordering::SeqCst);
}

pub fn set_trigger_key(key: TriggerKey) {
    let (modifier, button) = trigger_parts_from_legacy(key);
    set_trigger_binding(modifier, button);
}

pub fn set_interaction_mode(mode: InteractionMode) {
    INTERACTION_MODE.store(encode_mode(mode), Ordering::SeqCst);
    TRIGGER_HELD.store(false, Ordering::SeqCst);
}

pub fn sync_overlay_state(visible: bool, center_x: i32, center_y: i32, outer_radius_phys: i32) {
    OVERLAY_CENTER_X.store(center_x, Ordering::SeqCst);
    OVERLAY_CENTER_Y.store(center_y, Ordering::SeqCst);
    OVERLAY_OUTER_RADIUS_PHYS.store(outer_radius_phys.max(1), Ordering::SeqCst);
    OVERLAY_VISIBLE.store(visible, Ordering::SeqCst);
}

pub fn is_overlay_visible() -> bool {
    OVERLAY_VISIBLE.load(Ordering::SeqCst)
}

pub fn set_radial_input_active(active: bool, is_toggle: bool) {
    RADIAL_TOGGLE_ACTIVE.store(active && is_toggle, Ordering::SeqCst);
    RADIAL_INPUT_ACTIVE.store(active, Ordering::SeqCst);
}

/// Returns `true` when the cursor has moved at least `min_drag_logical` pixels away from
/// the initial press position `(press_x, press_y)`.
pub fn has_moved_past_press_deadzone(
    press_x: i32,
    press_y: i32,
    cur_x: i32,
    cur_y: i32,
    scale_factor: f64,
    min_drag_logical: f64,
) -> bool {
    let scale = if scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let dx = (cur_x - press_x) as f64 / scale;
    let dy = (cur_y - press_y) as f64 / scale;
    dx.hypot(dy) >= min_drag_logical
}

/// Maps Win32 virtual key codes for top-row digits `'1'`..=`'8'` (`0x31..=0x38`) and
/// Numpad digits `VK_NUMPAD1`..=`VK_NUMPAD8` (`0x61..=0x68`) to 0-based slot indices `0..=7`.
pub fn vk_to_slot_index(vk_code: u32) -> Option<usize> {
    match vk_code {
        0x31..=0x38 => Some((vk_code - 0x31) as usize),
        0x61..=0x68 => Some((vk_code - 0x61) as usize),
        _ => None,
    }
}

pub fn set_quick_note_active(active: bool, half_w_phys: i32, half_h_phys: i32) {
    if active {
        QUICK_NOTE_HALF_W_PHYS.store(half_w_phys.max(100), Ordering::SeqCst);
        QUICK_NOTE_HALF_H_PHYS.store(half_h_phys.max(60), Ordering::SeqCst);
    }
    QUICK_NOTE_ACTIVE.store(active, Ordering::SeqCst);
}

pub fn start_hook(
    app: AppHandle,
    initial_modifier: TriggerModifier,
    initial_button: TriggerMouseButton,
    initial_mode: InteractionMode,
) {
    set_trigger_binding(initial_modifier, initial_button);
    set_interaction_mode(initial_mode);

    let (tx, rx) = mpsc::channel::<HookEvent>();
    let _ = EVENT_SENDER.set(tx);

    spawn_dispatcher(app, rx);

    #[cfg(windows)]
    std::thread::Builder::new()
        .name("just-shortcut-win32-hook".to_string())
        .spawn(run_windows_hook_loop)
        .expect("failed to spawn Win32 global hook thread");
}

#[cfg(windows)]
pub fn stop_hook() {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};

    let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
    if tid != 0 {
        unsafe {
            let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
}

#[cfg(not(windows))]
pub fn stop_hook() {
    let _ = HOOK_THREAD_ID.load(Ordering::SeqCst);
}

fn spawn_dispatcher(app: AppHandle, rx: mpsc::Receiver<HookEvent>) {
    std::thread::Builder::new()
        .name("just-shortcut-dispatcher".to_string())
        .spawn(move || {
            let mut last_pointer_emit = Instant::now()
                .checked_sub(Duration::from_millis(50))
                .unwrap_or_else(Instant::now);
            let mut last_active_quadrant: Option<String> = None;
            let mut last_outside_cancel = false;

            while let Ok(event) = rx.recv() {
                match event {
                    HookEvent::TriggerDown { x, y, mask_alt } => {
                        if mask_alt {
                            mask_alt_menu_activation();
                        }

                        let (mode, config, active_view) = {
                            let state = app.state::<AppState>();
                            let cfg = state.config.lock().unwrap().clone();
                            let view = state.session.lock().unwrap().as_ref().map(|s| s.view);
                            (cfg.interaction_mode, cfg, view)
                        };

                        if mode == InteractionMode::Toggle && active_view.is_some() {
                            close_session(&app);
                            last_active_quadrant = None;
                            last_outside_cancel = false;
                            continue;
                        }

                        match overlay::show_overlay_at(&app, x, y, mode, &config) {
                            Ok(session) => {
                                let state = app.state::<AppState>();
                                *state.session.lock().unwrap() = Some(session);
                                last_active_quadrant = None;
                                last_outside_cancel = false;
                            }
                            Err(err) => {
                                eprintln!("[JustShortcut] failed to show overlay: {err}");
                            }
                        }
                    }
                    HookEvent::PointerMove { x, y } => {
                        let session_opt = {
                            let state = app.state::<AppState>();
                            let guard = state.session.lock().unwrap();
                            guard.clone()
                        };
                        let Some(session) = session_opt else {
                            continue;
                        };
                        if session.view != OverlayView::Radial {
                            continue;
                        }

                        let dx = (x - session.center_x) as f64 / session.scale_factor;
                        let dy = (y - session.center_y) as f64 / session.scale_factor;
                        let moved_enough = session.mode != InteractionMode::HoldAndRelease
                            || has_moved_past_press_deadzone(
                                session.press_x,
                                session.press_y,
                                x,
                                y,
                                session.scale_factor,
                                MIN_HOLD_DRAG_LOGICAL,
                            );

                        let (active_quadrant, outside_cancel) = if !moved_enough {
                            (None, false)
                        } else {
                            let active_idx = compute_slot_index(
                                dx,
                                dy,
                                session.slot_count,
                                session.rotation_offset_deg,
                                session.outer_radius,
                                session.inner_deadzone,
                                session.outer_cancel_enabled,
                                session.outer_cancel_multiplier,
                            );
                            let quad = active_idx.and_then(|idx| {
                                let state = app.state::<AppState>();
                                let cfg = state.config.lock().unwrap();
                                cfg.slot_id_at(idx).map(str::to_string)
                            });
                            let out_cancel = session.outer_cancel_enabled
                                && dx.hypot(dy)
                                    > outer_cancel_radius_for(
                                        session.outer_radius,
                                        session.outer_cancel_multiplier,
                                    );
                            (quad, out_cancel)
                        };
                        let state_changed = active_quadrant != last_active_quadrant
                            || outside_cancel != last_outside_cancel;

                        if state_changed
                            || last_pointer_emit.elapsed() >= Duration::from_millis(8)
                        {
                            last_pointer_emit = Instant::now();
                            last_active_quadrant = active_quadrant.clone();
                            last_outside_cancel = outside_cancel;
                            if let Some(window) = app.get_webview_window("overlay") {
                                let _ = window.emit(
                                    "radial://pointer",
                                    RadialPointerPayload {
                                        dx,
                                        dy,
                                        active_quadrant,
                                        outside_cancel,
                                    },
                                );
                            }
                        }
                    }
                    HookEvent::TriggerUp { x, y } => {
                        let session_opt = {
                            let state = app.state::<AppState>();
                            let guard = state.session.lock().unwrap();
                            guard.clone()
                        };
                        let Some(session) = session_opt else {
                            continue;
                        };

                        if session.mode != InteractionMode::HoldAndRelease
                            || session.view != OverlayView::Radial
                        {
                            continue;
                        }

                        if !has_moved_past_press_deadzone(
                            session.press_x,
                            session.press_y,
                            x,
                            y,
                            session.scale_factor,
                            MIN_HOLD_DRAG_LOGICAL,
                        ) {
                            close_session(&app);
                            last_active_quadrant = None;
                            last_outside_cancel = false;
                            continue;
                        }

                        let dx = (x - session.center_x) as f64 / session.scale_factor;
                        let dy = (y - session.center_y) as f64 / session.scale_factor;
                        let selected = compute_slot_index(
                            dx,
                            dy,
                            session.slot_count,
                            session.rotation_offset_deg,
                            session.outer_radius,
                            session.inner_deadzone,
                            session.outer_cancel_enabled,
                            session.outer_cancel_multiplier,
                        )
                        .and_then(|idx| {
                            let state = app.state::<AppState>();
                            let cfg = state.config.lock().unwrap();
                            cfg.slot_id_at(idx).map(str::to_string)
                        });

                        if let Some(quadrant_id) = selected {
                            if let Some(window) = app.get_webview_window("overlay") {
                                let _ = window.emit(
                                    "radial://commit",
                                    RadialCommitPayload {
                                        quadrant_id: quadrant_id.clone(),
                                    },
                                );
                            }
                            if let Err(err) = actions::execute_quadrant_action(&app, &quadrant_id) {
                                eprintln!("[JustShortcut] Action error ({quadrant_id}): {err}");
                                close_session(&app);
                            }
                        } else {
                            close_session(&app);
                        }

                        last_active_quadrant = None;
                        last_outside_cancel = false;
                    }
                    HookEvent::DigitPressed { slot_index } => {
                        let is_radial_toggle = {
                            let state = app.state::<AppState>();
                            let guard = state.session.lock().unwrap();
                            guard
                                .as_ref()
                                .map(|s| {
                                    s.view == OverlayView::Radial
                                        && s.mode == InteractionMode::Toggle
                                })
                                .unwrap_or(false)
                        };
                        if !is_radial_toggle {
                            continue;
                        }

                        let target_slot = {
                            let state = app.state::<AppState>();
                            let cfg = state.config.lock().unwrap();
                            cfg.slots.get(slot_index).cloned()
                        };

                        if let Some(slot) = target_slot {
                            if slot.action_type == SlotActionType::Disabled {
                                continue;
                            }
                            if let Some(window) = app.get_webview_window("overlay") {
                                let _ = window.emit(
                                    "radial://commit",
                                    RadialCommitPayload {
                                        quadrant_id: slot.id.clone(),
                                    },
                                );
                            }
                            if let Err(err) = actions::execute_quadrant_action(&app, &slot.id) {
                                eprintln!("[JustShortcut] Action error ({}): {err}", slot.id);
                                close_session(&app);
                            }
                            last_active_quadrant = None;
                            last_outside_cancel = false;
                        }
                    }
                    HookEvent::OutsideClick | HookEvent::EscapePressed => {
                        close_session(&app);
                        last_active_quadrant = None;
                        last_outside_cancel = false;
                    }
                }
            }
        })
        .expect("failed to spawn hook event dispatcher");
}

fn close_session(app: &AppHandle) {
    let state = app.state::<AppState>();
    *state.session.lock().unwrap() = None;
    overlay::hide_overlay_window(app);
}

#[cfg(windows)]
fn mask_alt_menu_activation() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY,
    };

    // Unassigned VK 0xE8 cancels Windows' solo-Alt menu bar activation when Alt is released.
    const VK_ALT_MASK: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);

    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_ALT_MASK,
                    wScan: 0,
                    dwFlags: KEYBD_EVENT_FLAGS(0),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_ALT_MASK,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
    ];

    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
fn mask_alt_menu_activation() {}

#[cfg(windows)]
fn send_hook_event(evt: HookEvent) {
    if let Some(sender) = EVENT_SENDER.get() {
        let _ = sender.send(evt);
    }
}

#[cfg(windows)]
fn run_windows_hook_loop() {
    use windows::Win32::Foundation::HINSTANCE;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
        MSG, WH_KEYBOARD_LL, WH_MOUSE_LL,
    };

    unsafe {
        let tid = GetCurrentThreadId();
        HOOK_THREAD_ID.store(tid, Ordering::SeqCst);

        let hmod: HINSTANCE = GetModuleHandleW(None)
            .map(HINSTANCE::from)
            .unwrap_or_default();

        let mouse_hook = match SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), hmod, 0) {
            Ok(h) => h,
            Err(err) => {
                eprintln!("[JustShortcut] SetWindowsHookExW(WH_MOUSE_LL) failed: {err}");
                HOOK_THREAD_ID.store(0, Ordering::SeqCst);
                return;
            }
        };

        let kb_hook = match SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), hmod, 0) {
            Ok(h) => h,
            Err(err) => {
                eprintln!("[JustShortcut] SetWindowsHookExW(WH_KEYBOARD_LL) failed: {err}");
                let _ = UnhookWindowsHookEx(mouse_hook);
                HOOK_THREAD_ID.store(0, Ordering::SeqCst);
                return;
            }
        };

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        let _ = UnhookWindowsHookEx(mouse_hook);
        let _ = UnhookWindowsHookEx(kb_hook);
        HOOK_THREAD_ID.store(0, Ordering::SeqCst);
    }
}

#[cfg(windows)]
unsafe fn is_modifier_satisfied(modifier_code: u8) -> (bool, bool) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_MENU, VK_RCONTROL,
        VK_RMENU, VK_RSHIFT, VK_SHIFT,
    };

    let alt_down = || {
        ((GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_LMENU.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_RMENU.0 as i32) as u16 & 0x8000) != 0)
    };
    let ctrl_down = || {
        ((GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_LCONTROL.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_RCONTROL.0 as i32) as u16 & 0x8000) != 0)
    };
    let shift_down = || {
        ((GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_LSHIFT.0 as i32) as u16 & 0x8000) != 0)
            || ((GetAsyncKeyState(VK_RSHIFT.0 as i32) as u16 & 0x8000) != 0)
    };

    match modifier_code {
        0 => (true, false),                      // None
        1 => (alt_down(), true),                 // Alt (mask solo-Alt menu bar)
        2 => (ctrl_down(), false),               // Ctrl
        3 => (shift_down(), false),              // Shift
        4 => (alt_down() && shift_down(), true), // Alt+Shift (mask solo-Alt menu bar)
        _ => (alt_down(), true),
    }
}

#[cfg(windows)]
unsafe extern "system" fn mouse_proc(
    n_code: i32,
    w_param: windows::Win32::Foundation::WPARAM,
    l_param: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_MBUTTONUP,
        WM_MOUSEHWHEEL, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_RBUTTONDOWN, WM_RBUTTONUP,
        WM_XBUTTONDOWN, WM_XBUTTONUP,
    };

    if n_code < 0 {
        return CallNextHookEx(None, n_code, w_param, l_param);
    }

    let msg = w_param.0 as u32;

    // Fast-path: pass wheel events through immediately with zero processing or locks.
    if msg == WM_MOUSEWHEEL || msg == WM_MOUSEHWHEEL {
        return CallNextHookEx(None, n_code, w_param, l_param);
    }

    // Fast-path: pass mouse-move through immediately unless the radial overlay is actively open.
    if msg == WM_MOUSEMOVE {
        if !OVERLAY_VISIBLE.load(Ordering::Relaxed) || QUICK_NOTE_ACTIVE.load(Ordering::Relaxed) {
            return CallNextHookEx(None, n_code, w_param, l_param);
        }
        let info = &*(l_param.0 as *const MSLLHOOKSTRUCT);
        send_hook_event(HookEvent::PointerMove {
            x: info.pt.x,
            y: info.pt.y,
        });
        return CallNextHookEx(None, n_code, w_param, l_param);
    }

    let info = &*(l_param.0 as *const MSLLHOOKSTRUCT);
    let modifier_code = TRIGGER_MODIFIER.load(Ordering::Relaxed);
    let button_code = TRIGGER_BUTTON.load(Ordering::Relaxed);
    let mode = INTERACTION_MODE.load(Ordering::Relaxed);
    let visible = OVERLAY_VISIBLE.load(Ordering::Relaxed);
    let quick_note = QUICK_NOTE_ACTIVE.load(Ordering::Relaxed);

    // 1. Flexible Modifier + Mouse Button trigger detection
    let (is_down, is_up) = match button_code {
        // Right Click
        0 => (msg == WM_RBUTTONDOWN, msg == WM_RBUTTONUP),
        // Middle Click
        1 => (msg == WM_MBUTTONDOWN, msg == WM_MBUTTONUP),
        // Mouse 4 (XBUTTON1)
        2 => {
            let xbutton = (info.mouseData >> 16) & 0xFFFF;
            (
                xbutton == 1 && msg == WM_XBUTTONDOWN,
                xbutton == 1 && msg == WM_XBUTTONUP,
            )
        }
        // Mouse 5 (XBUTTON2)
        _ => {
            let xbutton = (info.mouseData >> 16) & 0xFFFF;
            (
                xbutton == 2 && msg == WM_XBUTTONDOWN,
                xbutton == 2 && msg == WM_XBUTTONUP,
            )
        }
    };

    if is_down {
        let (satisfied, mask_alt) = is_modifier_satisfied(modifier_code);
        if satisfied {
            TRIGGER_HELD.store(true, Ordering::SeqCst);
            send_hook_event(HookEvent::TriggerDown {
                x: info.pt.x,
                y: info.pt.y,
                mask_alt,
            });
            return LRESULT(1);
        }
    } else if is_up && TRIGGER_HELD.swap(false, Ordering::SeqCst) {
        send_hook_event(HookEvent::TriggerUp {
            x: info.pt.x,
            y: info.pt.y,
        });
        return LRESULT(1);
    }

    // 2. Outside-click dismissal while overlay is open
    if visible {
        if quick_note {
            if msg == WM_LBUTTONDOWN {
                let dx = (info.pt.x - OVERLAY_CENTER_X.load(Ordering::Relaxed)).abs();
                let dy = (info.pt.y - OVERLAY_CENTER_Y.load(Ordering::Relaxed)).abs();
                if dx > QUICK_NOTE_HALF_W_PHYS.load(Ordering::Relaxed)
                    || dy > QUICK_NOTE_HALF_H_PHYS.load(Ordering::Relaxed)
                {
                    send_hook_event(HookEvent::OutsideClick);
                }
            }
        } else if msg == WM_LBUTTONDOWN && mode == 1 {
            let dx = (info.pt.x - OVERLAY_CENTER_X.load(Ordering::Relaxed)) as f64;
            let dy = (info.pt.y - OVERLAY_CENTER_Y.load(Ordering::Relaxed)) as f64;
            let limit = OVERLAY_OUTER_RADIUS_PHYS.load(Ordering::Relaxed) as f64;
            if dx.hypot(dy) > limit {
                send_hook_event(HookEvent::OutsideClick);
            }
        }
    }

    CallNextHookEx(None, n_code, w_param, l_param)
}

#[cfg(windows)]
unsafe extern "system" fn keyboard_proc(
    n_code: i32,
    w_param: windows::Win32::Foundation::WPARAM,
    l_param: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::Input::KeyboardAndMouse::VK_ESCAPE;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_SYSKEYDOWN,
    };

    // Only intercept keyboard while the radial menu itself is open (pass through during
    // Quick Note and click-through feedback pill).
    let radial_active =
        RADIAL_INPUT_ACTIVE.load(Ordering::Relaxed) && !QUICK_NOTE_ACTIVE.load(Ordering::Relaxed);

    if n_code >= 0 && radial_active {
        let msg = w_param.0 as u32;
        if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
            let kb = &*(l_param.0 as *const KBDLLHOOKSTRUCT);
            if kb.vkCode == VK_ESCAPE.0 as u32 {
                // Keep TRIGGER_HELD intact so the subsequent mouse button release (e.g. WM_RBUTTONUP)
                // is still swallowed and does not leak a Windows context menu.
                send_hook_event(HookEvent::EscapePressed);
                return LRESULT(1);
            }

            if RADIAL_TOGGLE_ACTIVE.load(Ordering::Relaxed) {
                if let Some(slot_index) = vk_to_slot_index(kb.vkCode) {
                    send_hook_event(HookEvent::DigitPressed { slot_index });
                    return LRESULT(1);
                }
            }
        }
    }

    CallNextHookEx(None, n_code, w_param, l_param)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn press_deadzone_prevents_stationary_edge_clamp_trigger() {
        // Cursor pressed near right monitor edge (1910, 540), motionless or tiny tremor (< 12px)
        assert!(!has_moved_past_press_deadzone(
            1910,
            540,
            1910,
            540,
            1.0,
            MIN_HOLD_DRAG_LOGICAL
        ));
        assert!(!has_moved_past_press_deadzone(
            1910,
            540,
            1900,
            545,
            1.0,
            MIN_HOLD_DRAG_LOGICAL
        ));
        // On 150% DPI (scale 1.5), 12 * 1.5 = 18 physical px -> 15 physical px is still cancelled
        assert!(!has_moved_past_press_deadzone(
            1910,
            540,
            1895,
            540,
            1.5,
            MIN_HOLD_DRAG_LOGICAL
        ));
        // Deliberate 18 physical px drag at 1.5x DPI = 12 logical px >= 12 -> allowed
        assert!(has_moved_past_press_deadzone(
            1910,
            540,
            1892,
            540,
            1.5,
            MIN_HOLD_DRAG_LOGICAL
        ));
    }

    #[test]
    fn vk_to_slot_index_maps_top_row_and_numpad_digits_1_to_8() {
        for i in 0..8u32 {
            assert_eq!(vk_to_slot_index(0x31 + i), Some(i as usize));
            assert_eq!(vk_to_slot_index(0x61 + i), Some(i as usize));
        }
        assert_eq!(vk_to_slot_index(0x30), None); // '0'
        assert_eq!(vk_to_slot_index(0x39), None); // '9'
        assert_eq!(vk_to_slot_index(0x60), None); // Numpad 0
        assert_eq!(vk_to_slot_index(0x69), None); // Numpad 9
    }
}
