# Just Shortcut

**Just Shortcut** (`v0.2.0`) is a lightweight, native-feeling Windows productivity radial menu built with **Tauri v2**, **Rust**, and **React + TypeScript**. Invoked globally at the cursor via `Alt + Right Click` (or any custom modifier + mouse button combination), it renders a real-time **Optical Liquid Glass** overlay using Win32 `BitBlt` screen capture and a custom WebGL2 GLSL refraction shader.

## Key Features

- **Dynamic N-Slice Radial Menu (2–8 Slots) & Rotation Offset**
  - Configure anywhere from **2 to 8** clockwise radial slots with a live **Rotation Offset (`0°–360°`)** and quick angle presets (`0°`, `30°`, `45°`, `90°`).
  - Adjustable **Outer Radius (`80–220px`)**, **Inner Deadzone (`16–64px`)**, and optional **Outer Cancel Radius (`1.15–2.00×`)** that cancels selection automatically if the cursor is pulled past the outer threshold.
- **Optical Liquid Glass (WebGL2 + Win32 `BitBlt`)**
  - Captures the exact physical screen rectangle behind the overlay via Win32 GDI `BitBlt` before showing the window, then renders analytic N-slice SDF refraction, RGB chromatic dispersion, frosted blur, and specular rim lighting in WebGL2 (with an automatic SVG fallback).
  - Non-activating (`WS_EX_NOACTIVATE` / `SW_SHOWNOACTIVATE`) with instant `0 ms` click-through (`WS_EX_TRANSPARENT`) and `SW_HIDE` on close so underlying apps never lose focus or drop scroll events.
- **Flexible Trigger Builder & Dual Interaction Modes**
  - Combine any **Modifier** (`None`, `Alt`, `Ctrl`, `Shift`, `Alt+Shift`) with any **Mouse Button** (`Right`, `Middle`, `Mouse 4`, `Mouse 5`).
  - Includes unassigned virtual-key (`0xE8`) Alt-masking to prevent Windows from activating application menu bars on `Alt` release, plus zero-lock fast-path forwarding for scroll wheel events.
  - Supports **Hold & Release** (fast flick gesture) and **Toggle** (click slot or press number keys `1`–`8` / `Esc`).
- **8 Configurable Slot Action Types + Native Browse Dialogs**
  - **Launch App / File** (executable or document path + optional CLI arguments, with native Windows `IFileOpenDialog` picker)
  - **Open Folder** (directory launcher with native folder picker)
  - **Open URL** (automatically prepends `https://` when omitted)
  - **Run Command** (runs shell commands cleanly via `cmd /C` without flashing a console window)
  - **Quick Note** (floating glass input card that appends timestamped entries to a Markdown file)
  - **Quick Snippet** (instantly copies preset text to the Windows clipboard)
  - **Quick Timer** (background focus countdown `1–240m` with native Windows toast notifications)
  - **Disabled** (dims and skips the slot)
- **Monochrome Precision Settings & Interactive Live Preview**
  - 3-pane desktop utility UI (`1040×680`, resizable) with **Dark / Light** theme switching that dynamically synchronizes the native Windows 11 titlebar (`DWMWA_USE_IMMERSIVE_DARK_MODE`).
  - Sticky **Live Interactive Preview Stage** rendering the real WebGL2 `RadialMenu` over selectable monochrome calibration scenes (`Grid`, `Contrast`, `Code`) with cursor telemetry, optional deadzone/cancel/sector guides, and a **Test Live Overlay** button.
- **System Tray, Single-Instance Guard & Autostart**
  - Runs quietly in the System Tray with a periodic-table **`Js`** icon.
  - Enforces a **Single Instance** via Win32 Named Mutex + Named Event: launching `just-shortcut.exe` again wakes and focuses the existing instance's Settings window instead of spawning a duplicate process.
  - Optional **Start with Windows** integration via `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (no admin rights required), plus **Export / Import JSON** and **Open Config Folder**.

## Prerequisites

- **OS**: Windows 11 (or Windows 10 2004+ with Microsoft Edge WebView2 Runtime)
- **Node.js**: v20 or later (`npm`)
- **Rust & MSVC**: Stable Rust toolchain (`rustup`) + **Visual Studio Build Tools** (*Desktop development with C++* / MSVC)

## Installation & Development

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run in development mode (Vite + Tauri)
npm run tauri dev

# 3. Build production release binary & NSIS/MSI installers
npm run tauri build
```

## Verification Commands

```powershell
# TypeScript type-check & production Vite bundle
npm run build

# Run Rust unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Build Rust backend (dev or release)
cargo build --manifest-path src-tauri/Cargo.toml
cargo build --release --manifest-path src-tauri/Cargo.toml
```

## Configuration Paths

- **Settings JSON**: `%APPDATA%\JustShortcut\config.json`
- **Default Quick Notes**: `%USERPROFILE%\Documents\JustShortcut\quick-notes.md`

Changes saved from the **Settings** window or **System Tray** menu are persisted atomically to `config.json` and applied live to the global hook, tray menu, and overlay without restarting. Legacy 4-quadrant configurations are automatically migrated to the dynamic `slots` schema.

## Troubleshooting

- **System Tray icon or global hook does not respond when launched from an IDE terminal:**
  Some embedded IDE terminals run child processes inside restricted job objects. Launch `npm run tauri dev` (or the compiled `just-shortcut.exe`) from a standalone **Windows Terminal** or **PowerShell** window.
- **Global trigger does not fire over Administrator windows:**
  Windows **UIPI (User Interface Privilege Isolation)** blocks low-level hooks (`WH_MOUSE_LL` / `WH_KEYBOARD_LL`) from standard-privilege apps whenever an elevated (**Run as Administrator**) window has focus (such as Task Manager or an elevated terminal). This is expected Windows security behavior; switch focus to a standard user window to resume global triggering.
