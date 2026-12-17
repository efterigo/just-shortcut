use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const MIN_SLOTS: usize = 2;
pub const MAX_SLOTS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AppTheme {
    Dark,
    Light,
}

impl Default for AppTheme {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InteractionMode {
    HoldAndRelease,
    Toggle,
}

impl Default for InteractionMode {
    fn default() -> Self {
        Self::HoldAndRelease
    }
}

/// Legacy single-preset trigger enum kept for tray quick-presets & backward compatibility.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerKey {
    AltRightClick,
    MiddleClick,
    Mouse4,
}

impl Default for TriggerKey {
    fn default() -> Self {
        Self::AltRightClick
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerModifier {
    None,
    Alt,
    Ctrl,
    Shift,
    AltShift,
}

impl Default for TriggerModifier {
    fn default() -> Self {
        Self::Alt
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerMouseButton {
    Right,
    Middle,
    Mouse4,
    Mouse5,
}

impl Default for TriggerMouseButton {
    fn default() -> Self {
        Self::Right
    }
}

pub fn trigger_parts_from_legacy(key: TriggerKey) -> (TriggerModifier, TriggerMouseButton) {
    match key {
        TriggerKey::AltRightClick => (TriggerModifier::Alt, TriggerMouseButton::Right),
        TriggerKey::MiddleClick => (TriggerModifier::None, TriggerMouseButton::Middle),
        TriggerKey::Mouse4 => (TriggerModifier::None, TriggerMouseButton::Mouse4),
    }
}

pub fn legacy_trigger_from_parts(
    modifier: TriggerModifier,
    button: TriggerMouseButton,
) -> Option<TriggerKey> {
    match (modifier, button) {
        (TriggerModifier::Alt, TriggerMouseButton::Right) => Some(TriggerKey::AltRightClick),
        (TriggerModifier::None, TriggerMouseButton::Middle) => Some(TriggerKey::MiddleClick),
        (TriggerModifier::None, TriggerMouseButton::Mouse4) => Some(TriggerKey::Mouse4),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SlotActionType {
    QuickNote,
    QuickSnippet,
    QuickTimer,
    LaunchApp,
    OpenFolder,
    OpenUrl,
    RunCommand,
    Disabled,
}

impl Default for SlotActionType {
    fn default() -> Self {
        Self::Disabled
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RadialSlot {
    pub id: String,
    pub label: String,
    pub subtitle: String,
    pub icon: String,
    pub accent_color: String,
    pub action_type: SlotActionType,
    pub action_value: String,
    pub action_args: String,
}

impl Default for RadialSlot {
    fn default() -> Self {
        Self {
            id: "slot-1".to_string(),
            label: "Action".to_string(),
            subtitle: String::new(),
            icon: "zap".to_string(),
            accent_color: "#fafafa".to_string(),
            action_type: SlotActionType::Disabled,
            action_value: String::new(),
            action_args: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    pub theme: AppTheme,
    pub trigger_key: TriggerKey,
    pub trigger_modifier: TriggerModifier,
    pub trigger_mouse_button: TriggerMouseButton,
    pub interaction_mode: InteractionMode,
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
    pub start_with_windows: bool,
    pub notes_file_path: String,
    pub snippet_text: String,
    pub timer_minutes: u32,
    pub launcher_target: String,
    pub slots: Vec<RadialSlot>,
}

pub fn default_slots() -> Vec<RadialSlot> {
    let notes_path = default_notes_file_path().to_string_lossy().into_owned();
    vec![
        RadialSlot {
            id: "slot-1".to_string(),
            label: "Quick Note".to_string(),
            subtitle: "Markdown note".to_string(),
            icon: "notebook-pen".to_string(),
            accent_color: "#fafafa".to_string(),
            action_type: SlotActionType::QuickNote,
            action_value: notes_path,
            action_args: String::new(),
        },
        RadialSlot {
            id: "slot-2".to_string(),
            label: "Quick Snippet".to_string(),
            subtitle: "Copy preset".to_string(),
            icon: "clipboard".to_string(),
            accent_color: "#e4e4e7".to_string(),
            action_type: SlotActionType::QuickSnippet,
            action_value: "Terima kasih! Silakan kabari jika ada yang perlu disesuaikan."
                .to_string(),
            action_args: String::new(),
        },
        RadialSlot {
            id: "slot-3".to_string(),
            label: "Launcher".to_string(),
            subtitle: "Open URL / App".to_string(),
            icon: "globe".to_string(),
            accent_color: "#d4d4d8".to_string(),
            action_type: SlotActionType::OpenUrl,
            action_value: "https://github.com".to_string(),
            action_args: String::new(),
        },
        RadialSlot {
            id: "slot-4".to_string(),
            label: "Quick Timer".to_string(),
            subtitle: "25m focus".to_string(),
            icon: "timer".to_string(),
            accent_color: "#a1a1aa".to_string(),
            action_type: SlotActionType::QuickTimer,
            action_value: "25".to_string(),
            action_args: String::new(),
        },
    ]
}

#[cfg(windows)]
fn resolve_documents_dir() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Documents, KF_FLAG_DEFAULT, SHGetKnownFolderPath};

    unsafe {
        let pwstr = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok()?;
        if pwstr.is_null() {
            return None;
        }
        let mut len = 0usize;
        while *pwstr.0.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(pwstr.0, len);
        let path_str = String::from_utf16_lossy(slice);
        CoTaskMemFree(Some(pwstr.0 as *const core::ffi::c_void));
        if path_str.trim().is_empty() {
            None
        } else {
            Some(PathBuf::from(path_str))
        }
    }
}

#[cfg(not(windows))]
fn resolve_documents_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Documents"))
}

pub fn default_notes_file_path() -> PathBuf {
    if let Some(docs) = resolve_documents_dir() {
        return docs.join("JustShortcut").join("quick-notes.md");
    }
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        return PathBuf::from(profile)
            .join("Documents")
            .join("JustShortcut")
            .join("quick-notes.md");
    }
    PathBuf::from("JustShortcut").join("quick-notes.md")
}

pub fn default_config_file_path() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata)
            .join("JustShortcut")
            .join("config.json");
    }
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        return PathBuf::from(profile)
            .join(".just-shortcut")
            .join("config.json");
    }
    PathBuf::from("config.json")
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme: AppTheme::Dark,
            trigger_key: TriggerKey::AltRightClick,
            trigger_modifier: TriggerModifier::Alt,
            trigger_mouse_button: TriggerMouseButton::Right,
            interaction_mode: InteractionMode::HoldAndRelease,
            radius: 128.0,
            inner_deadzone: 48.0,
            outer_cancel_enabled: true,
            outer_cancel_multiplier: 1.35,
            rotation_offset_deg: 0.0,
            glass_opacity: 0.72,
            glass_blur: 4.0,
            refraction_strength: 1.0,
            rim_intensity: 1.0,
            glass_tint: "#111113".to_string(),
            start_with_windows: false,
            notes_file_path: default_notes_file_path().to_string_lossy().into_owned(),
            snippet_text: "Terima kasih! Silakan kabari jika ada yang perlu disesuaikan."
                .to_string(),
            timer_minutes: 25,
            launcher_target: "https://github.com".to_string(),
            slots: default_slots(),
        }
    }
}

fn is_valid_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7
        && bytes[0] == b'#'
        && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

pub fn is_valid_icon_name(name: &str) -> bool {
    matches!(
        name,
        "notebook-pen"
            | "clipboard"
            | "timer"
            | "rocket"
            | "globe"
            | "terminal"
            | "folder"
            | "file-text"
            | "zap"
            | "command"
            | "code"
            | "link"
            | "play"
            | "search"
            | "bookmark"
            | "ban"
    )
}

impl AppConfig {
    pub fn clamped_radius(&self) -> f64 {
        self.radius.clamp(80.0, 220.0)
    }

    pub fn clamped_inner_deadzone(&self) -> f64 {
        let max_allowed = (self.clamped_radius() * 0.65).min(64.0);
        self.inner_deadzone.clamp(16.0, max_allowed.max(16.0))
    }

    pub fn clamped_outer_cancel_multiplier(&self) -> f64 {
        self.outer_cancel_multiplier.clamp(1.15, 2.0)
    }

    pub fn clamped_rotation_offset_deg(&self) -> f64 {
        if !self.rotation_offset_deg.is_finite() {
            return 0.0;
        }
        self.rotation_offset_deg.clamp(0.0, 360.0)
    }

    pub fn clamped_glass_opacity(&self) -> f64 {
        self.glass_opacity.clamp(0.15, 0.95)
    }

    pub fn clamped_glass_blur(&self) -> f64 {
        self.glass_blur.clamp(0.0, 24.0)
    }

    pub fn clamped_refraction_strength(&self) -> f64 {
        self.refraction_strength.clamp(0.0, 2.0)
    }

    pub fn clamped_rim_intensity(&self) -> f64 {
        self.rim_intensity.clamp(0.0, 2.0)
    }

    pub fn clamped_timer_minutes(&self) -> u32 {
        self.timer_minutes.clamp(1, 240)
    }

    pub fn sanitized(mut self) -> Self {
        self.radius = self.clamped_radius();
        self.inner_deadzone = self.clamped_inner_deadzone();
        self.outer_cancel_multiplier = self.clamped_outer_cancel_multiplier();
        self.rotation_offset_deg = self.clamped_rotation_offset_deg();
        self.glass_opacity = self.clamped_glass_opacity();
        self.glass_blur = self.clamped_glass_blur();
        self.refraction_strength = self.clamped_refraction_strength();
        self.rim_intensity = self.clamped_rim_intensity();
        self.timer_minutes = self.clamped_timer_minutes();

        if let Some(legacy) =
            legacy_trigger_from_parts(self.trigger_modifier, self.trigger_mouse_button)
        {
            self.trigger_key = legacy;
        }

        self.notes_file_path = self.notes_file_path.trim().to_string();
        if self.notes_file_path.is_empty() {
            self.notes_file_path = default_notes_file_path().to_string_lossy().into_owned();
        }
        let trimmed_tint = self.glass_tint.trim().to_string();
        if is_valid_hex_color(&trimmed_tint) {
            self.glass_tint = trimmed_tint;
        } else {
            self.glass_tint = "#111113".to_string();
        }

        // Enforce 2..=8 slots
        if self.slots.len() > MAX_SLOTS {
            self.slots.truncate(MAX_SLOTS);
        }
        let defaults = default_slots();
        while self.slots.len() < MIN_SLOTS {
            let next_idx = self.slots.len();
            self.slots.push(
                defaults
                    .get(next_idx)
                    .cloned()
                    .unwrap_or_else(|| RadialSlot {
                        id: format!("slot-{}", next_idx + 1),
                        label: format!("Slot {}", next_idx + 1),
                        ..RadialSlot::default()
                    }),
            );
        }

        let legacy_notes = self.notes_file_path.clone();
        let legacy_snippet = self.snippet_text.clone();
        let legacy_timer = self.timer_minutes.to_string();
        let legacy_launcher = self.launcher_target.clone();
        let mut seen_ids = HashSet::new();

        for (idx, slot) in self.slots.iter_mut().enumerate() {
            // Migrate legacy Phase-2 action IDs if action_type was defaulted to Disabled
            if slot.action_type == SlotActionType::Disabled && slot.action_value.is_empty() {
                match slot.id.as_str() {
                    "quick-note" => {
                        slot.action_type = SlotActionType::QuickNote;
                        slot.action_value = legacy_notes.clone();
                        slot.icon = "notebook-pen".to_string();
                    }
                    "quick-snippet" => {
                        slot.action_type = SlotActionType::QuickSnippet;
                        slot.action_value = legacy_snippet.clone();
                        slot.icon = "clipboard".to_string();
                    }
                    "quick-timer" => {
                        slot.action_type = SlotActionType::QuickTimer;
                        slot.action_value = legacy_timer.clone();
                        slot.icon = "timer".to_string();
                    }
                    "custom-launcher" => {
                        slot.action_type = if legacy_launcher.starts_with("http://")
                            || legacy_launcher.starts_with("https://")
                        {
                            SlotActionType::OpenUrl
                        } else {
                            SlotActionType::LaunchApp
                        };
                        slot.action_value = legacy_launcher.clone();
                        slot.icon = "globe".to_string();
                    }
                    _ => {}
                }
            }

            let trimmed_id = slot.id.trim().to_string();
            if trimmed_id.is_empty() || seen_ids.contains(&trimmed_id) {
                let mut candidate = format!("slot-{}", idx + 1);
                let mut suffix = 1usize;
                while seen_ids.contains(&candidate) {
                    candidate = format!("slot-{}-{suffix}", idx + 1);
                    suffix += 1;
                }
                slot.id = candidate;
            } else {
                slot.id = trimmed_id;
            }
            seen_ids.insert(slot.id.clone());

            slot.label = slot.label.trim().to_string();
            if slot.label.is_empty() {
                slot.label = format!("Slot {}", idx + 1);
            }
            slot.subtitle = slot.subtitle.trim().to_string();
            slot.action_args = slot.action_args.trim().to_string();

            let icon = slot.icon.trim().to_string();
            if is_valid_icon_name(&icon) {
                slot.icon = icon;
            } else {
                slot.icon = "zap".to_string();
            }

            let accent = slot.accent_color.trim().to_string();
            if is_valid_hex_color(&accent) {
                slot.accent_color = accent;
            } else {
                slot.accent_color = "#fafafa".to_string();
            }

            if slot.action_type == SlotActionType::QuickTimer {
                let mins = slot
                    .action_value
                    .trim()
                    .parse::<u32>()
                    .unwrap_or(self.timer_minutes)
                    .clamp(1, 240);
                slot.action_value = mins.to_string();
                if slot.subtitle.ends_with("m focus") {
                    slot.subtitle = format!("{mins}m focus");
                }
            } else if slot.action_type == SlotActionType::QuickNote
                && slot.action_value.trim().is_empty()
            {
                slot.action_value = legacy_notes.clone();
            }
        }

        // Keep convenience fields synced for tray shortcuts
        if let Some(s) = self
            .slots
            .iter()
            .find(|s| s.action_type == SlotActionType::QuickNote && !s.action_value.trim().is_empty())
        {
            self.notes_file_path = s.action_value.clone();
        }
        if let Some(s) = self
            .slots
            .iter()
            .find(|s| s.action_type == SlotActionType::QuickTimer)
        {
            if let Ok(mins) = s.action_value.trim().parse::<u32>() {
                self.timer_minutes = mins.clamp(1, 240);
            }
        }

        self
    }

    pub fn find_slot(&self, id: &str) -> Option<&RadialSlot> {
        self.slots.iter().find(|s| s.id == id)
    }

    pub fn slot_id_at(&self, index: usize) -> Option<&str> {
        self.slots.get(index).map(|s| s.id.as_str())
    }
}

/// Parses a JSON string into `AppConfig` while seamlessly migrating legacy `quadrants`
/// and legacy `triggerKey` fields into `slots` and split trigger bindings.
pub fn parse_config_json(raw: &str) -> Result<AppConfig, String> {
    let mut val = serde_json::from_str::<serde_json::Value>(raw)
        .map_err(|e| format!("Format JSON tidak valid: {e}"))?;

    let has_split_trigger =
        val.get("triggerModifier").is_some() || val.get("triggerMouseButton").is_some();

    // Backward-compatible migration: move legacy `quadrants` array into `slots` when `slots` is absent
    if let Some(obj) = val.as_object_mut() {
        let missing_slots = match obj.get("slots") {
            None => true,
            Some(v) => v.as_array().map(|a| a.is_empty()).unwrap_or(true),
        };
        if missing_slots {
            if let Some(legacy_quads) = obj.remove("quadrants") {
                obj.insert("slots".to_string(), legacy_quads);
            }
        }
    }

    let mut parsed = serde_json::from_value::<AppConfig>(val)
        .map_err(|e| format!("Skema konfigurasi tidak valid: {e}"))?;

    if !has_split_trigger {
        let (modifier, button) = trigger_parts_from_legacy(parsed.trigger_key);
        parsed.trigger_modifier = modifier;
        parsed.trigger_mouse_button = button;
    }

    Ok(parsed.sanitized())
}

pub fn load_config_from_path(path: &Path) -> AppConfig {
    match fs::read_to_string(path) {
        Ok(raw) => match parse_config_json(&raw) {
            Ok(cfg) => cfg,
            Err(err) => {
                eprintln!(
                    "[JustShortcut] Failed to parse config at {}: {err}. Falling back to defaults.",
                    path.display()
                );
                AppConfig::default()
            }
        },
        Err(_) => {
            let default_cfg = AppConfig::default();
            let _ = save_config_to_path(&default_cfg, path);
            default_cfg
        }
    }
}

pub fn save_config_to_path(config: &AppConfig, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!("Failed to create config directory {}: {e}", parent.display())
            })?;
        }
    }

    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json.as_bytes())
        .map_err(|e| format!("Failed to write temp config {}: {e}", tmp_path.display()))?;

    fs::rename(&tmp_path, path).or_else(|_| {
        fs::copy(&tmp_path, path)
            .map_err(|e| format!("Failed to save config {}: {e}", path.display()))?;
        let _ = fs::remove_file(&tmp_path);
        Ok(())
    })
}

/// Outer cancel boundary in logical pixels for a given radius and multiplier.
pub fn outer_cancel_radius_for(outer_radius: f64, multiplier: f64) -> f64 {
    let mult = multiplier.clamp(1.15, 2.0);
    (outer_radius * mult).max(outer_radius + 24.0)
}

/// Computes the active slice index (`0..slot_count`) for logical pointer delta `(dx, dy)`
/// relative to the radial menu center.
///
/// Angle convention (100% mirrored in `src/lib/radialGeometry.ts` & GLSL):
/// - `0°` is straight Up (`dx = 0, dy < 0`), increasing clockwise.
/// - Slice `i` has angular span `slice_angle = 360.0 / slot_count` centered at
///   `rotation_offset_deg + i * slice_angle`.
/// - Returns `None` when inside `inner_deadzone`, beyond `outer_cancel_radius` (if enabled),
///   or if `slot_count < 2`.
pub fn compute_slot_index(
    dx: f64,
    dy: f64,
    slot_count: usize,
    rotation_offset_deg: f64,
    outer_radius: f64,
    inner_deadzone: f64,
    outer_cancel_enabled: bool,
    outer_cancel_multiplier: f64,
) -> Option<usize> {
    if slot_count < MIN_SLOTS {
        return None;
    }

    let dist = dx.hypot(dy);
    if dist < inner_deadzone {
        return None;
    }
    if outer_cancel_enabled && dist > outer_cancel_radius_for(outer_radius, outer_cancel_multiplier) {
        return None;
    }

    let slice_angle = 360.0 / (slot_count as f64);
    let theta_cw = (dy.atan2(dx).to_degrees() + 90.0).rem_euclid(360.0);
    let shifted = (theta_cw - rotation_offset_deg + slice_angle * 0.5).rem_euclid(360.0);
    let idx = (shifted / slice_angle).floor() as usize;
    Some(idx % slot_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn polar_delta(clockwise_deg: f64, dist: f64) -> (f64, f64) {
        let rad = (clockwise_deg - 90.0).to_radians();
        (dist * rad.cos(), dist * rad.sin())
    }

    #[test]
    fn deadzone_and_outer_cancel_return_none() {
        // Inside deadzone
        assert_eq!(compute_slot_index(0.0, 0.0, 4, 0.0, 128.0, 48.0, true, 1.35), None);
        assert_eq!(compute_slot_index(25.0, -25.0, 4, 0.0, 128.0, 48.0, true, 1.35), None);

        // Inside active ring
        assert_eq!(compute_slot_index(0.0, -90.0, 4, 0.0, 128.0, 48.0, true, 1.35), Some(0));

        // Outside outer cancel (128 * 1.35 = 172.8)
        assert_eq!(compute_slot_index(0.0, -175.0, 4, 0.0, 128.0, 48.0, true, 1.35), None);

        // Disabled outer cancel allows far cursor
        assert_eq!(compute_slot_index(240.0, 0.0, 4, 0.0, 128.0, 48.0, false, 1.35), Some(1));
    }

    #[test]
    fn maps_dynamic_slice_counts_2_4_6_8_with_rotations() {
        for &count in &[2usize, 4, 6, 8] {
            let slice = 360.0 / (count as f64);
            for &rot in &[0.0, 45.0, 90.0] {
                for i in 0..count {
                    let center_deg = rot + (i as f64) * slice;
                    let (dx, dy) = polar_delta(center_deg, 96.0);
                    let got = compute_slot_index(dx, dy, count, rot, 128.0, 40.0, true, 1.35);
                    assert_eq!(
                        got,
                        Some(i),
                        "count={count}, rot={rot}, slot={i}, center={center_deg}"
                    );
                }
            }
        }
    }

    #[test]
    fn config_round_trip_and_legacy_quadrant_migration() {
        let temp_dir = std::env::temp_dir().join(format!(
            "just_shortcut_cfg_n_slice_test_{}",
            std::process::id()
        ));
        let cfg_path = temp_dir.join("config.json");

        let mut custom = AppConfig::default();
        custom.theme = AppTheme::Light;
        custom.rotation_offset_deg = 45.0;
        custom.trigger_modifier = TriggerModifier::Ctrl;
        custom.trigger_mouse_button = TriggerMouseButton::Mouse5;
        custom.slots.push(RadialSlot {
            id: "slot-5".to_string(),
            label: "Downloads".to_string(),
            subtitle: "Folder".to_string(),
            icon: "folder".to_string(),
            accent_color: "#fafafa".to_string(),
            action_type: SlotActionType::OpenFolder,
            action_value: "%USERPROFILE%\\Downloads".to_string(),
            action_args: String::new(),
        });
        custom.slots.push(RadialSlot {
            id: "slot-6".to_string(),
            label: "Terminal".to_string(),
            subtitle: "wt.exe".to_string(),
            icon: "terminal".to_string(),
            accent_color: "#fafafa".to_string(),
            action_type: SlotActionType::LaunchApp,
            action_value: "wt.exe".to_string(),
            action_args: "-d C:\\".to_string(),
        });

        save_config_to_path(&custom, &cfg_path).expect("save config");
        let loaded = load_config_from_path(&cfg_path);
        assert_eq!(loaded.slots.len(), 6);
        assert_eq!(loaded.rotation_offset_deg, 45.0);
        assert_eq!(loaded.slots[4].action_type, SlotActionType::OpenFolder);
        assert_eq!(loaded.slots[5].action_args, "-d C:\\");

        // Legacy 4-quadrant JSON with `quadrants` key migrates cleanly to `slots`
        let legacy_json = r##"{
            "triggerKey": "middle_click",
            "interactionMode": "toggle",
            "radius": 140.0,
            "snippetText": "Legacy snippet",
            "quadrants": [
                {"id":"quick-note","label":"Quick Note","subtitle":"MD","accentColor":"#38bdf8","position":"top-left"},
                {"id":"quick-snippet","label":"Snippet","subtitle":"Copy","accentColor":"#a78bfa","position":"top-right"},
                {"id":"quick-timer","label":"Timer","subtitle":"25m focus","accentColor":"#fbbf24","position":"bottom-left"},
                {"id":"custom-launcher","label":"Web","subtitle":"Open","accentColor":"#34d399","position":"bottom-right"}
            ]
        }"##;
        fs::write(&cfg_path, legacy_json).expect("write legacy json");
        let migrated = load_config_from_path(&cfg_path);
        assert_eq!(migrated.slots.len(), 4);
        assert_eq!(migrated.trigger_modifier, TriggerModifier::None);
        assert_eq!(migrated.trigger_mouse_button, TriggerMouseButton::Middle);
        assert_eq!(migrated.slots[0].action_type, SlotActionType::QuickNote);
        assert_eq!(migrated.slots[1].action_type, SlotActionType::QuickSnippet);
        assert_eq!(migrated.slots[1].action_value, "Legacy snippet");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn sanitized_clamps_slot_bounds_and_rotation() {
        let mut cfg = AppConfig::default();
        cfg.rotation_offset_deg = 999.0;
        cfg.slots = vec![RadialSlot::default()]; // fewer than MIN_SLOTS
        let clean_min = cfg.sanitized();
        assert_eq!(clean_min.slots.len(), MIN_SLOTS);
        assert_eq!(clean_min.rotation_offset_deg, 360.0);

        let mut cfg_max = AppConfig::default();
        cfg_max.slots = (0..12).map(|_| RadialSlot::default()).collect(); // more than MAX_SLOTS
        let clean_max = cfg_max.sanitized();
        assert_eq!(clean_max.slots.len(), MAX_SLOTS);
    }
}
