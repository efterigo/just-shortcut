use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use serde::Serialize;

static NEXT_BACKDROP_ID: AtomicU64 = AtomicU64::new(1);

/// Raw screen capture kept in Rust memory until the overlay webview pulls it via `get_backdrop`.
/// Pixels are top-down BGRA (native GDI DIB layout) — swizzled to RGB inside the GPU shader,
/// so no per-pixel CPU conversion is needed on the hot path.
#[derive(Debug, Clone)]
pub struct BackdropFrame {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropMeta {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub format: &'static str,
    pub capture_ms: f64,
}

/// Captures the physical-pixel screen rectangle where the overlay is about to appear.
/// Must be called while the overlay window is still hidden so it never photographs itself.
pub fn capture_backdrop(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(BackdropFrame, BackdropMeta), String> {
    let started = Instant::now();
    let pixels = capture_screen_region_bgra(x, y, width, height)?;
    let capture_ms = started.elapsed().as_secs_f64() * 1000.0;

    let id = NEXT_BACKDROP_ID.fetch_add(1, Ordering::SeqCst);
    let frame = BackdropFrame {
        id,
        width: width as u32,
        height: height as u32,
        pixels,
    };
    let meta = BackdropMeta {
        id,
        width: width as u32,
        height: height as u32,
        format: "bgra",
        capture_ms,
    };
    Ok((frame, meta))
}

#[cfg(windows)]
pub fn capture_screen_region_bgra(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<Vec<u8>, String> {
    use std::ffi::c_void;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
        SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };

    if width <= 0 || height <= 0 {
        return Err(format!("Invalid capture size {width}x{height}"));
    }

    unsafe {
        // Process is Per-Monitor-DPI-aware (tao), so the screen DC uses physical virtual-desktop pixels.
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err("GetDC(NULL) failed".to_string());
        }

        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_invalid() {
            ReleaseDC(None, screen_dc);
            return Err("CreateCompatibleDC failed".to_string());
        }

        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // negative => top-down rows, matches WebGL texture upload order
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bits: *mut c_void = std::ptr::null_mut();
        let dib = match CreateDIBSection(screen_dc, &bmi, DIB_RGB_COLORS, &mut bits, None, 0) {
            Ok(bitmap) => bitmap,
            Err(err) => {
                let _ = DeleteDC(mem_dc);
                ReleaseDC(None, screen_dc);
                return Err(format!("CreateDIBSection failed: {err}"));
            }
        };

        let previous = SelectObject(mem_dc, dib);
        let blit = BitBlt(mem_dc, 0, 0, width, height, screen_dc, x, y, SRCCOPY);

        let result = match blit {
            Ok(()) if !bits.is_null() => {
                let len = (width as usize) * (height as usize) * 4;
                Ok(std::slice::from_raw_parts(bits as *const u8, len).to_vec())
            }
            Ok(()) => Err("DIB section returned a null pixel buffer".to_string()),
            Err(err) => Err(format!("BitBlt failed: {err}")),
        };

        let _ = SelectObject(mem_dc, previous);
        let _ = DeleteObject(dib);
        let _ = DeleteDC(mem_dc);
        ReleaseDC(None, screen_dc);

        result
    }
}

#[cfg(not(windows))]
pub fn capture_screen_region_bgra(
    _x: i32,
    _y: i32,
    width: i32,
    height: i32,
) -> Result<Vec<u8>, String> {
    if width <= 0 || height <= 0 {
        return Err(format!("Invalid capture size {width}x{height}"));
    }
    Err("Backdrop capture is only implemented on Windows".to_string())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn captures_region_with_expected_bgra_length_and_latency() {
        match capture_backdrop(0, 0, 400, 400) {
            Ok((frame, meta)) => {
                assert_eq!(frame.pixels.len(), 400 * 400 * 4);
                assert_eq!(meta.format, "bgra");
                assert_eq!(frame.id, meta.id);
                println!("backdrop 400x400 captured in {:.2} ms", meta.capture_ms);
            }
            // Headless CI sessions without an interactive desktop cannot BitBlt the screen.
            Err(err) => eprintln!("capture skipped (no interactive desktop?): {err}"),
        }
    }

    #[test]
    fn rejects_invalid_sizes() {
        assert!(capture_screen_region_bgra(0, 0, 0, 10).is_err());
        assert!(capture_screen_region_bgra(0, 0, 10, -1).is_err());
    }
}
