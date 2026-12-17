use std::fs;
use std::path::Path;
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::config::{
    legacy_trigger_from_parts, save_config_to_path, trigger_parts_from_legacy, AppConfig,
    InteractionMode, TriggerKey, TriggerModifier, TriggerMouseButton,
};
use crate::{actions, hook, overlay, AppState};

pub struct TrayControls {
    pub _tray_icon: TrayIcon<Wry>,
    pub status_item: MenuItem<Wry>,
    pub cancel_timer_item: MenuItem<Wry>,
    pub mode_hold: CheckMenuItem<Wry>,
    pub mode_toggle: CheckMenuItem<Wry>,
    pub trigger_alt_rc: CheckMenuItem<Wry>,
    pub trigger_middle: CheckMenuItem<Wry>,
    pub trigger_mouse4: CheckMenuItem<Wry>,
}

impl TrayControls {
    pub fn sync_mode(&self, mode: InteractionMode) {
        let _ = self
            .mode_hold
            .set_checked(mode == InteractionMode::HoldAndRelease);
        let _ = self
            .mode_toggle
            .set_checked(mode == InteractionMode::Toggle);
    }

    pub fn sync_trigger(&self, trigger: TriggerKey) {
        let _ = self
            .trigger_alt_rc
            .set_checked(trigger == TriggerKey::AltRightClick);
        let _ = self
            .trigger_middle
            .set_checked(trigger == TriggerKey::MiddleClick);
        let _ = self
            .trigger_mouse4
            .set_checked(trigger == TriggerKey::Mouse4);
    }

    pub fn sync_trigger_parts(&self, modifier: TriggerModifier, button: TriggerMouseButton) {
        match legacy_trigger_from_parts(modifier, button) {
            Some(legacy) => self.sync_trigger(legacy),
            None => {
                let _ = self.trigger_alt_rc.set_checked(false);
                let _ = self.trigger_middle.set_checked(false);
                let _ = self.trigger_mouse4.set_checked(false);
            }
        }
    }

    pub fn sync_timer_status(&self, active_text: Option<&str>) {
        match active_text {
            Some(text) => {
                let _ = self.status_item.set_text(format!("Just Shortcut — {text}"));
                let _ = self.cancel_timer_item.set_enabled(true);
            }
            None => {
                let _ = self.status_item.set_text("Just Shortcut v0.2.0");
                let _ = self.cancel_timer_item.set_enabled(false);
            }
        }
    }
}

pub fn setup_tray(app: &AppHandle, initial_cfg: &AppConfig) -> tauri::Result<TrayControls> {
    let status_item = MenuItem::with_id(
        app,
        "status",
        "Just Shortcut v0.2.0",
        false,
        None::<&str>,
    )?;
    let preview = MenuItem::with_id(
        app,
        "test_open",
        "Show Radial Menu (Toggle Preview)",
        true,
        None::<&str>,
    )?;

    let mode_hold = CheckMenuItem::with_id(
        app,
        "mode_hold",
        "Hold & Release (Default)",
        true,
        initial_cfg.interaction_mode == InteractionMode::HoldAndRelease,
        None::<&str>,
    )?;
    let mode_toggle = CheckMenuItem::with_id(
        app,
        "mode_toggle",
        "Toggle (Click to Select)",
        true,
        initial_cfg.interaction_mode == InteractionMode::Toggle,
        None::<&str>,
    )?;
    let mode_submenu =
        Submenu::with_items(app, "Interaction Mode", true, &[&mode_hold, &mode_toggle])?;

    let legacy_trigger = legacy_trigger_from_parts(
        initial_cfg.trigger_modifier,
        initial_cfg.trigger_mouse_button,
    );
    let trigger_alt_rc = CheckMenuItem::with_id(
        app,
        "trigger_alt_rc",
        "Alt + Right Click (Default)",
        true,
        legacy_trigger == Some(TriggerKey::AltRightClick),
        None::<&str>,
    )?;
    let trigger_middle = CheckMenuItem::with_id(
        app,
        "trigger_middle",
        "Middle Click",
        true,
        legacy_trigger == Some(TriggerKey::MiddleClick),
        None::<&str>,
    )?;
    let trigger_mouse4 = CheckMenuItem::with_id(
        app,
        "trigger_mouse4",
        "Mouse 4 (Back Button)",
        true,
        legacy_trigger == Some(TriggerKey::Mouse4),
        None::<&str>,
    )?;
    let trigger_submenu = Submenu::with_items(
        app,
        "Global Trigger",
        true,
        &[&trigger_alt_rc, &trigger_middle, &trigger_mouse4],
    )?;

    let test_timer_5s = MenuItem::with_id(
        app,
        "test_timer_5s",
        "Test Timer Notification (5s)",
        true,
        None::<&str>,
    )?;
    let cancel_timer_item = MenuItem::with_id(
        app,
        "cancel_timer",
        "Cancel Active Timer",
        false,
        None::<&str>,
    )?;
    let open_notes = MenuItem::with_id(
        app,
        "open_notes",
        "Open Quick Notes (.md)",
        true,
        None::<&str>,
    )?;
    let open_config = MenuItem::with_id(
        app,
        "open_config",
        "Open config.json",
        true,
        None::<&str>,
    )?;

    let settings = MenuItem::with_id(
        app,
        "settings",
        "Settings...",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep3 = PredefinedMenuItem::separator(app)?;

    let menu = Menu::with_items(
        app,
        &[
            &status_item,
            &preview,
            &sep1,
            &mode_submenu,
            &trigger_submenu,
            &sep2,
            &test_timer_5s,
            &cancel_timer_item,
            &open_notes,
            &open_config,
            &sep3,
            &settings,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("Just Shortcut — Productivity Radial Menu")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "test_open" => {
                let (x, y) = overlay::get_current_cursor_pos()
                    .unwrap_or_else(overlay::get_primary_center_pos);
                let cfg = {
                    let state = app.state::<AppState>();
                    let guard = state.config.lock().unwrap();
                    guard.clone()
                };
                if let Ok(session) =
                    overlay::show_overlay_at(app, x, y, InteractionMode::Toggle, &cfg)
                {
                    let state = app.state::<AppState>();
                    *state.session.lock().unwrap() = Some(session);
                }
            }
            "mode_hold" => update_mode(app, InteractionMode::HoldAndRelease),
            "mode_toggle" => update_mode(app, InteractionMode::Toggle),
            "trigger_alt_rc" => update_trigger(app, TriggerKey::AltRightClick),
            "trigger_middle" => update_trigger(app, TriggerKey::MiddleClick),
            "trigger_mouse4" => update_trigger(app, TriggerKey::Mouse4),
            "test_timer_5s" => {
                actions::start_focus_timer(
                    app,
                    Duration::from_secs(5),
                    "5-Second Test Timer".to_string(),
                );
            }
            "cancel_timer" => {
                actions::cancel_focus_timer(app);
            }
            "open_notes" => {
                let notes_path = {
                    let state = app.state::<AppState>();
                    let raw = state.config.lock().unwrap().notes_file_path.clone();
                    actions::expand_path_vars(&raw)
                };
                let path = Path::new(&notes_path);
                if !path.exists() {
                    if let Some(parent) = path.parent() {
                        let _ = fs::create_dir_all(parent);
                    }
                    let _ = fs::write(path, "# Just Shortcut — Quick Notes\n\n");
                }
                let _ = actions::launch_target(&notes_path);
            }
            "open_config" => {
                let cfg_path = {
                    let state = app.state::<AppState>();
                    let path_str = state.config_path.to_string_lossy().into_owned();
                    path_str
                };
                let _ = actions::launch_target(&cfg_path);
            }
            "settings" => {
                crate::open_settings_window(app);
            }
            "quit" => {
                hook::stop_hook();
                app.exit(0);
            }
            _ => {}
        });

    match tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon.png")) {
        Ok(tray_icon) => {
            builder = builder.icon(tray_icon);
        }
        Err(err) => {
            eprintln!(
                "[JustShortcut] Failed to decode tray-icon.png ({err}); falling back to default_window_icon"
            );
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
        }
    }

    let tray_icon = builder.build(app)?;
    if let Err(err) = tray_icon.set_visible(true) {
        eprintln!("[JustShortcut] tray_icon.set_visible(true) failed: {err}");
    }

    Ok(TrayControls {
        _tray_icon: tray_icon,
        status_item,
        cancel_timer_item,
        mode_hold,
        mode_toggle,
        trigger_alt_rc,
        trigger_middle,
        trigger_mouse4,
    })
}

pub fn update_mode(app: &AppHandle, mode: InteractionMode) {
    let state = app.state::<AppState>();
    let updated_cfg = {
        let mut cfg = state.config.lock().unwrap();
        cfg.interaction_mode = mode;
        cfg.clone()
    };
    hook::set_interaction_mode(mode);
    if let Err(err) = save_config_to_path(&updated_cfg, &state.config_path) {
        eprintln!("[JustShortcut] Failed to persist interaction_mode: {err}");
    }
    if let Some(tray) = state.tray.lock().unwrap().as_ref() {
        tray.sync_mode(mode);
    }
    let _ = app.emit("config://updated", updated_cfg);
}

pub fn update_trigger(app: &AppHandle, trigger: TriggerKey) {
    let state = app.state::<AppState>();
    let (modifier, button) = trigger_parts_from_legacy(trigger);
    let updated_cfg = {
        let mut cfg = state.config.lock().unwrap();
        cfg.trigger_key = trigger;
        cfg.trigger_modifier = modifier;
        cfg.trigger_mouse_button = button;
        cfg.clone()
    };
    hook::set_trigger_key(trigger);
    if let Err(err) = save_config_to_path(&updated_cfg, &state.config_path) {
        eprintln!("[JustShortcut] Failed to persist trigger_key: {err}");
    }
    if let Some(tray) = state.tray.lock().unwrap().as_ref() {
        tray.sync_trigger(trigger);
    }
    let _ = app.emit("config://updated", updated_cfg);
}

#[cfg(test)]
mod tests {
    #[test]
    fn tray_icon_png_decodes_to_valid_rgba() {
        let img = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon.png"))
            .expect("tray-icon.png must decode cleanly via tauri::image::Image::from_bytes");
        assert_eq!(img.width(), 32);
        assert_eq!(img.height(), 32);
        assert_eq!(img.rgba().len(), 32 * 32 * 4);
    }
}
