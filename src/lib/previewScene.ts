/**
 * Procedural high-contrast 2D canvas scenes for the Browser Preview (`npm run dev`).
 * Drawn into the full-viewport background canvas and cropped 1:1 into `BackdropTexture.source`
 * so the WebGL2 / SVG optical glass refracts the exact pixels sitting behind it.
 */

export type PreviewScenePreset =
  | 'stickers'
  | 'grid'
  | 'light'
  | 'mono-grid'
  | 'mono-contrast'
  | 'mono-code';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawStampRect(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  tooth = 11
) {
  ctx.fillStyle = stroke;
  ctx.fillRect(-w / 2 - 7, -h / 2 - 7, w + 14, h + 14);

  // Scalloped perforations along all 4 edges
  ctx.save();
  ctx.fillStyle = fill;
  const r = tooth * 0.42;
  for (let x = -w / 2 - 4; x <= w / 2 + 4; x += tooth) {
    ctx.beginPath();
    ctx.arc(x, -h / 2 - 7, r, 0, Math.PI * 2);
    ctx.arc(x, h / 2 + 7, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let y = -h / 2 - 4; y <= h / 2 + 4; y += tooth) {
    ctx.beginPath();
    ctx.arc(-w / 2 - 7, y, r, 0, Math.PI * 2);
    ctx.arc(w / 2 + 7, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = fill;
  ctx.fillRect(-w / 2, -h / 2, w, h);
}

function drawSunburst(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rays: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#0f1115';
  const step = (Math.PI * 2) / rays;
  for (let i = 0; i < rays; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, i * step, i * step + step * 0.42);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawStickersScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  const paper = '#f6f6f4';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural dot grid
  const spacing = 24;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
  const ox = ((panX % spacing) + spacing) % spacing;
  const oy = ((panY % spacing) + spacing) % spacing;
  for (let y = oy; y < h; y += spacing) {
    for (let x = ox; x < w; x += spacing) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);

  // 1. Background huge clean editorial headline (high contrast across upper bevels)
  ctx.fillStyle = '#111318';
  ctx.font = '700 13px "Segoe UI", Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SHOP   ·   OPTICAL GLASS   ·   IOR 1.40', -240, -142);

  ctx.font = '400 58px "Segoe UI", Inter, system-ui, sans-serif';
  ctx.fillStyle = '#2c2f36';
  ctx.fillText('Coming soon', -105, -90);

  ctx.font = '500 18px "Segoe UI", Inter, system-ui, sans-serif';
  ctx.fillStyle = '#14171d';
  ctx.fillText('Meanwhile, drag and explore ↓', -112, -56);

  // 2. Left tilted postage stamp sticker (crosses left & bottom-left quadrants)
  ctx.save();
  ctx.translate(-225, -5);
  ctx.rotate(-0.14);
  drawStampRect(ctx, 136, 178, '#ffffff', '#0e1015', 13);
  ctx.fillStyle = '#0e1015';
  ctx.textAlign = 'center';
  ctx.font = '700 10px "Segoe UI", sans-serif';
  ctx.fillText('THE CEREMONY', 0, -52);
  ctx.font = '900 42px Georgia, serif';
  ctx.fillText('177', 0, 8);
  ctx.font = '800 12px "Segoe UI", sans-serif';
  ctx.fillText('CASEMATE', 0, 44);
  ctx.fillText('SQUARE', 0, 60);
  ctx.fillRect(-46, -28, 92, 4);
  ctx.fillRect(-38, 22, 76, 3);
  ctx.restore();

  // 3. Central bold black sticker plaque with italic serif "Lorem" & sans "ipsum"
  //    Positioned right across the center hub and all 4 bevel transitions!
  ctx.save();
  ctx.translate(-12, 34);
  ctx.rotate(-0.04);
  roundRectPath(ctx, -182, -74, 344, 152, 22);
  ctx.fillStyle = '#0d0f14';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'italic 700 84px Georgia, "Times New Roman", serif';
  ctx.fillText('Lorem', -8, 12);

  ctx.font = '600 56px "Segoe UI", Inter, sans-serif';
  ctx.fillText('ipsum', 10, 56);

  ctx.font = '600 11px Consolas, "JetBrains Mono", monospace';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('PLACEHOLDER STICKER  ·  CRYSTAL REFRACTION', -4, 72);
  ctx.restore();

  // 4. Crisp upper-left overlapping black "ZET" badge
  ctx.save();
  ctx.translate(-138, -96);
  ctx.rotate(-0.46);
  roundRectPath(ctx, -62, -38, 124, 76, 12);
  ctx.fillStyle = '#0e1015';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '900 38px "Segoe UI Black", Impact, sans-serif';
  ctx.fillText('ZET', 0, 6);
  ctx.font = '600 10px Consolas, monospace';
  ctx.fillText('325480238572', 0, 26);
  ctx.restore();

  // 5. Right starburst postage stamp (high-frequency radial lines -> dramatic RGB split!)
  ctx.save();
  ctx.translate(222, -4);
  ctx.rotate(0.11);
  drawStampRect(ctx, 142, 184, '#ffffff', '#0e1015', 13);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-62, -76, 124, 152);
  ctx.clip();
  drawSunburst(ctx, 0, -4, 120, 28);
  ctx.restore();
  ctx.save();
  ctx.rotate(-0.18);
  roundRectPath(ctx, -64, -22, 128, 48, 10);
  ctx.fillStyle = '#0e1015';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'italic 700 28px Georgia, serif';
  ctx.fillText('Glass', 0, 10);
  ctx.restore();
  ctx.restore();

  // 6. Upper-right tilted UI card sticker ("1x / Export Frame")
  ctx.save();
  ctx.translate(152, -78);
  ctx.rotate(0.24);
  roundRectPath(ctx, -78, -42, 156, 84, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0e1015';
  ctx.stroke();
  ctx.fillStyle = '#0e1015';
  ctx.textAlign = 'left';
  ctx.font = '700 18px "Segoe UI", sans-serif';
  ctx.fillText('1x', -60, -10);
  ctx.fillStyle = '#64748b';
  ctx.fillText('Suf', -20, -10);
  ctx.fillStyle = '#0e1015';
  ctx.fillRect(-60, 2, 120, 2.5);
  ctx.font = '600 16px "Segoe UI", sans-serif';
  ctx.fillText('Export Frame', -60, 28);
  ctx.restore();

  // 7. Bottom-left bold pixel-checker strip + "1%" badge
  ctx.save();
  ctx.translate(-92, 128);
  ctx.rotate(-0.22);
  const cell = 10;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 11; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#0d0f14' : '#ffffff';
      ctx.fillRect(-55 + c * cell, -15 + r * cell, cell, cell);
    }
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#0d0f14';
  ctx.strokeRect(-55, -15, 110, 30);
  ctx.restore();

  ctx.save();
  ctx.translate(48, 126);
  ctx.rotate(0.28);
  roundRectPath(ctx, -44, -28, 88, 56, 8);
  ctx.fillStyle = '#0d0f14';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '900 32px Consolas, monospace';
  ctx.fillText('1%', 0, 11);
  ctx.restore();

  // 8. Bottom-right crisp striped emblem + color accent pills
  ctx.save();
  ctx.translate(148, 112);
  ctx.rotate(-0.16);
  roundRectPath(ctx, -64, -34, 128, 68, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0d0f14';
  ctx.stroke();
  ctx.fillStyle = '#0d0f14';
  ctx.textAlign = 'center';
  ctx.font = '800 22px "Segoe UI", sans-serif';
  ctx.fillText('v60 & chill', 0, 7);
  ctx.restore();

  // Thin crisp high-contrast vertical stripes above the headline so the top bevel pops without overlapping text
  ctx.save();
  ctx.translate(6, -172);
  for (let i = -3; i <= 3; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0d0f14' : '#38bdf8';
    ctx.fillRect(i * 14 - 4, -10, 6, 20);
  }
  ctx.restore();

  ctx.restore();
}

function drawDarkGridScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  ctx.fillStyle = '#090d1a';
  ctx.fillRect(0, 0, w, h);

  // Crisp optical calibration grid
  const step = 28;
  const ox = ((panX % step) + step) % step;
  const oy = ((panY % step) + step) % step;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = ox; x < w; x += step) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = oy; y < h; y += step) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  // Bright major cross lines
  const major = step * 4;
  const mox = ((panX % major) + major) % major;
  const moy = ((panY % major) + major) % major;
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = mox; x < w; x += major) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = moy; y < h; y += major) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);

  // Code lines for dark IDE legibility & refraction check
  const lines: Array<[string, string]> = [
    ['// Optical Liquid Glass · Snell + Cauchy RGB', '#64748b'],
    ['const IOR = 1.40;  // borosilicate crown', '#38bdf8'],
    ['vec3 R = refract(vec3(0.0, 0.0, -1.0), N, eta);', '#f8fafc'],
    ['col.r = sampleBackdrop(base + oR).r;', '#fb7185'],
    ['col.g = sampleBackdrop(base + oG).g;', '#34d399'],
    ['col.b = sampleBackdrop(base + oB).b;', '#60a5fa'],
    ['fn capture_backdrop(x, y, w, h) -> BitBlt {}', '#fbbf24'],
    ['JustShortcut::overlay(HoldAndRelease);', '#c084fc'],
    ['export const SPRING = { stiffness: 420 };', '#f8fafc'],
  ];

  ctx.font = '600 18px Consolas, "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  lines.forEach(([text, color], idx) => {
    ctx.fillStyle = color;
    ctx.fillText(text, 0, -140 + idx * 34);
  });

  // High-contrast zebra bar near bottom
  for (let i = -8; i <= 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#090d1a';
    ctx.fillRect(i * 18, 162, 18, 26);
  }

  ctx.restore();
}

function drawLightDocScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);

  // Crisp white editorial page (simulates Word / Notion / Browser)
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = '800 44px "Segoe UI", Inter, sans-serif';
  ctx.fillText('Just Shortcut Notes', -250, -108);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-250, -90, 500, 3);

  ctx.font = '500 19px "Segoe UI", Inter, sans-serif';
  ctx.fillStyle = '#1e293b';
  const rows = [
    '• Quick Note saves timestamped Markdown directly to Documents.',
    '• Quick Snippet copies preset templates via Win32 clipboard.',
    '• Quick Timer runs a background countdown with Windows Toast.',
    '• Custom Launcher opens URLs, folders, or local executables.',
    '• Crystal optical refraction keeps bright pages sharp & crisp.',
    '• Chromatic aberration highlights appear strictly on the bevel.',
  ];
  rows.forEach((line, i) => {
    ctx.fillText(line, -250, -48 + i * 38);
  });

  // High-contrast ruled grid at bottom
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.strokeRect(-250, 174, 500, 48);
  for (let x = -150; x <= 150; x += 100) {
    ctx.beginPath();
    ctx.moveTo(x, 174);
    ctx.lineTo(x, 222);
    ctx.stroke();
  }

  ctx.restore();
}

function drawMonoGridScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);

  const step = 20;
  const ox = ((panX % step) + step) % step;
  const oy = ((panY % step) + step) % step;
  ctx.strokeStyle = 'rgba(250, 250, 250, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = ox; x < w; x += step) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = oy; y < h; y += step) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  const major = step * 4;
  const mox = ((panX % major) + major) % major;
  const moy = ((panY % major) + major) % major;
  ctx.strokeStyle = 'rgba(250, 250, 250, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = mox; x < w; x += major) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = moy; y < h; y += major) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);
  ctx.strokeStyle = 'rgba(250, 250, 250, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-180, 0);
  ctx.lineTo(180, 0);
  ctx.moveTo(0, -180);
  ctx.lineTo(0, 180);
  ctx.stroke();

  ctx.fillStyle = '#fafafa';
  ctx.font = '600 11px Consolas, "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('OPTICAL CALIBRATION · 1:1 PX', 0, -112);
  ctx.fillStyle = '#a1a1aa';
  ctx.fillText('REFRACTION · BEVEL · RIM SPECULAR', 0, 126);

  // High-contrast monochrome fiducial bars
  for (let i = -7; i <= 7; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#fafafa' : '#18181b';
    ctx.fillRect(i * 14 - 7, -148, 14, 14);
    ctx.fillRect(i * 14 - 7, 138, 14, 14);
  }
  ctx.restore();
}

function drawMonoContrastScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  // Architectural split light/dark monochrome wallpaper so both bright & dark refraction shine
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);

  // Bold diagonal black band
  ctx.fillStyle = '#09090b';
  ctx.beginPath();
  ctx.moveTo(-w, -40);
  ctx.lineTo(w, -180);
  ctx.lineTo(w, 80);
  ctx.lineTo(-w, 220);
  ctx.closePath();
  ctx.fill();

  // Sharp architectural stripes
  ctx.fillStyle = '#ffffff';
  for (let i = -6; i <= 6; i++) {
    ctx.fillRect(-200, i * 26 - 4, 400, 4);
  }

  // Crisp Swiss typography specimen
  ctx.fillStyle = '#09090b';
  ctx.font = '800 56px "Segoe UI", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Js 0.2', 0, -96);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 44px "Segoe UI", Inter, sans-serif';
  ctx.fillText('LIQUID', 0, 14);

  ctx.fillStyle = '#09090b';
  ctx.font = '700 32px Consolas, monospace';
  ctx.fillText('GLASS // 1.40', 0, 118);

  ctx.restore();
}

function drawMonoCodeScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  ctx.fillStyle = '#111113';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2 + panX, h / 2 + panY);

  const lines: Array<[string, string]> = [
    ['01  // Just Shortcut — Optical Liquid Glass', '#71717a'],
    ['02  pub fn compute_quadrant(dx: f64, dy: f64) {', '#fafafa'],
    ['03    let dist = dx.hypot(dy);', '#d4d4d8'],
    ['04    if dist < inner_deadzone { return None; }', '#a1a1aa'],
    ['05    if dist > outer_cancel  { return None; }', '#e4e4e7'],
    ['06    match (dx.abs() <= dy.abs(), dy < 0.0) {', '#fafafa'],
    ['07      (true,  true)  => Some("slot-top"),', '#d4d4d8'],
    ['08      (true,  false) => Some("slot-bottom"),', '#a1a1aa'],
    ['09      (false, _) if dx > 0.0 => Some("slot-right"),', '#e4e4e7'],
    ['10      _ => Some("slot-left"),', '#fafafa'],
    ['11    }', '#71717a'],
    ['12  }', '#71717a'],
  ];

  ctx.font = '500 13px Consolas, "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  lines.forEach(([line, color], idx) => {
    ctx.fillStyle = color;
    ctx.fillText(line, -168, -142 + idx * 26);
  });

  ctx.restore();
}

export function renderPreviewScene(
  ctx: CanvasRenderingContext2D,
  preset: PreviewScenePreset,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  panX: number,
  panY: number
) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (preset === 'stickers') {
    drawStickersScene(ctx, cssWidth, cssHeight, panX, panY);
  } else if (preset === 'grid') {
    drawDarkGridScene(ctx, cssWidth, cssHeight, panX, panY);
  } else if (preset === 'mono-grid') {
    drawMonoGridScene(ctx, cssWidth, cssHeight, panX, panY);
  } else if (preset === 'mono-contrast') {
    drawMonoContrastScene(ctx, cssWidth, cssHeight, panX, panY);
  } else if (preset === 'mono-code') {
    drawMonoCodeScene(ctx, cssWidth, cssHeight, panX, panY);
  } else {
    drawLightDocScene(ctx, cssWidth, cssHeight, panX, panY);
  }
  ctx.restore();
}
