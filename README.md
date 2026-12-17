# Just Shortcut

**Just Shortcut** (`v0.2.0`) adalah aplikasi produktivitas *radial menu* ringan untuk Windows 11 yang dibangun dengan **Tauri v2**, **Rust**, dan **React + TypeScript**. Dipicu secara global dengan `Alt + Right Click` (atau *Middle Click* / *Mouse 4*), overlay tampil seketika di sekitar kursor dengan material **Optical Liquid Glass** (*real-time screen refraction* via Win32 `BitBlt` + shader WebGL2 GLSL).

## Fitur Utama

- **Global Trigger & Dual Mode**
  - Pemicu bawaan **`Alt + Right Click`**, dengan opsi **Middle Click** dan **Mouse 4 (Back Button)**.
  - Mode **Hold & Release** (*flick gesture* cepat) atau **Toggle** (klik kuadran atau pintasan tombol `1`–`4` / `Esc`).
- **Optical Liquid Glass**
  - Menangkap *backdrop* layar fisik di bawah jendela overlay melalui Win32 GDI `BitBlt` tepat sebelum jendela muncul, lalu merender efek refraksi, *chromatic aberration*, dan *specular rim* via WebGL2 (dengan *fallback* SVG).
- **4 Kuadran Produktivitas**
  1. **Quick Note** (`Top-Left`): Kartu catatan mengambang yang langsung menambahkan entri ber-timestamp ke file Markdown (`Documents\JustShortcut\quick-notes.md`).
  2. **Quick Snippet** (`Top-Right`): Menyalin teks preset ke clipboard Windows secara instan.
  3. **Quick Timer** (`Bottom-Left`): Focus timer latar belakang (default 25 menit) dengan notifikasi toast Windows saat waktu habis.
  4. **Custom Launcher** (`Bottom-Right`): Membuka URL atau aplikasi Windows pilihan melalui `ShellExecuteW`.
- **System Tray & Settings GUI**
  - Berjalan senyap di System Tray dengan ikon periodik **`Js`**.
  - Klik kanan ikon tray → **`Settings...`** untuk membuka jendela pengaturan *dark-mode glassmorphism* (mengubah trigger, mode, radius, opasitas/tint kaca, serta konfigurasi 4 kuadran secara *live* tanpa perlu restart).

## Prasyarat

- **OS**: Windows 11 (atau Windows 10 2004+ dengan Microsoft Edge WebView2 Runtime).
- **Node.js**: v20 atau lebih baru (`npm`).
- **Rust & MSVC**: Toolchain Rust stabil (`rustup`) beserta **Visual Studio Build Tools** (*Desktop development with C++* / MSVC).

## Instalasi & Menjalankan

```powershell
# 1. Pasang dependensi frontend
npm install

# 2. Jalankan dalam mode development (Vite + Tauri)
npm run tauri dev

# 3. Build rilis produksi (installer NSIS / MSI & binary)
npm run tauri build
```

### Perintah Verifikasi

```powershell
# Type-check TypeScript & build frontend
npm run build

# Jalankan unit test & build backend Rust
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --manifest-path src-tauri/Cargo.toml
```

## Konfigurasi

Konfigurasi disimpan otomatis di:

- **Config**: `%APPDATA%\JustShortcut\config.json`
- **Quick Notes (default)**: `%USERPROFILE%\Documents\JustShortcut\quick-notes.md`

Semua perubahan melalui jendela **Settings...** atau menu **System Tray** langsung ditulis secara atomik ke `config.json` dan disinkronkan ke *hook* serta *overlay* aktif.

## Troubleshooting

- **Ikon System Tray atau Global Hook tidak merespons dari terminal IDE:**
  Beberapa terminal terintegrasi IDE menjalankan proses anak dalam *job object* atau konteks terbatas. Jalankan `npm run tauri dev` (atau binary hasil build) dari **Windows Terminal / PowerShell mandiri**.
- **Pemicu `Alt + Right Click` tidak berfungsi di atas jendela Administrator:**
  Windows **UIPI (User Interface Privilege Isolation)** secara sengaja memblokir *low-level hook* (`WH_MOUSE_LL` / `WH_KEYBOARD_LL`) dari proses standar ketika jendela yang sedang aktif dijalankan dengan **Run as Administrator** (misalnya Task Manager atau terminal elevated). Ini adalah perilaku keamanan bawaan Windows; fokuskan ke jendela pengguna biasa agar pemicu kembali aktif.
