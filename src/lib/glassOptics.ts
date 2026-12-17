/**
 * CPU port of the Liquid Glass SDF + refraction model (see liquidGlassShader.ts).
 * Used only to bake a displacement map for the SVG `feDisplacementMap` fallback
 * when WebGL2 is unavailable. Rest state (no hover offsets).
 */

export interface GlassSdfParams {
  slotCount: number;
  rotationOffsetDeg: number;
  innerR: number;
  outerR: number;
  hubR: number;
  gap: number;
  corner: number;
  ior: number;
}

function sdSectorLocal(
  px: number,
  py: number,
  midRad: number,
  halfAngle: number,
  p: GlassSdfParams
): number {
  const c = Math.cos(midRad);
  const s = Math.sin(midRad);
  const lx = px * c + py * s;
  const ly = Math.abs(-px * s + py * c);

  const midR = 0.5 * (p.innerR + p.outerR);
  const halfW = 0.5 * (p.outerR - p.innerR);
  const dRing = Math.abs(Math.hypot(lx, ly) - midR) - halfW;

  const hg = 0.5 * p.gap;
  const dSide = -lx * Math.sin(halfAngle) + ly * Math.cos(halfAngle) + hg;

  const maxChord = Math.max(p.innerR * Math.sin(halfAngle) - hg - 1, 2);
  const r = Math.min(p.corner, Math.min(halfW * 0.62, maxChord * 0.85));
  const ux = Math.max(dRing + r, 0);
  const uy = Math.max(dSide + r, 0);
  return Math.min(-r, Math.max(dRing, dSide)) + Math.hypot(ux, uy);
}

function quadDist(px: number, py: number, p: GlassSdfParams): number {
  const n = Math.max(2, Math.min(8, p.slotCount));
  const halfAngle = Math.PI / n;
  const rotRad = (p.rotationOffsetDeg * Math.PI) / 180;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const midRad = rotRad + (i * Math.PI * 2) / n - Math.PI / 2;
    const d = sdSectorLocal(px, py, midRad, halfAngle, p);
    if (d < best) best = d;
  }
  return best;
}

export interface GlassSample {
  d: number;
  nx: number;
  ny: number;
  isHub: boolean;
}

export function sampleGlass(px: number, py: number, p: GlassSdfParams): GlassSample {
  const dQ = quadDist(px, py, p);
  const dH = Math.hypot(px, py) - p.hubR;
  if (dH < dQ) {
    const len = Math.hypot(px, py) || 1;
    return { d: dH, nx: px / len, ny: py / len, isHub: true };
  }
  const e = 0.6;
  const gx = quadDist(px + e, py, p) - quadDist(px - e, py, p);
  const gy = quadDist(px, py + e, p) - quadDist(px, py - e, p);
  const len = Math.hypot(gx, gy) || 1;
  return { d: dQ, nx: gx / len, ny: gy / len, isHub: false };
}

/** Snell refraction of a straight-down view ray through a tilted bevel normal. */
function refractOffset(nx: number, ny: number, slope: number, ior: number, thickness: number) {
  let Nx = nx * slope;
  let Ny = ny * slope;
  let Nz = 1;
  const len = Math.hypot(Nx, Ny, Nz);
  Nx /= len;
  Ny /= len;
  Nz /= len;
  const eta = 1 / ior;
  const cosi = Nz;
  const k = 1 - eta * eta * (1 - cosi * cosi);
  if (k < 0) return { ox: 0, oy: 0 };
  const coef = eta * cosi - Math.sqrt(k);
  const rx = coef * Nx;
  const ry = coef * Ny;
  const rz = -eta + coef * Nz;
  const z = Math.max(-rz, 0.2);
  return { ox: (rx / z) * thickness, oy: (ry / z) * thickness };
}

/**
 * Bakes an RG displacement map (128 = neutral). feDisplacementMap applies
 * `offset = scale * (C - 0.5)`, so we encode `C = 0.5 + offset / scale`.
 */
export function buildDisplacementMapUrl(
  stageSize: number,
  params: GlassSdfParams,
  scale: number
): string | null {
  const size = Math.max(64, Math.round(stageSize / 2));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = stageSize / 2;
  const midR = 0.5 * (params.innerR + params.outerR);

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const px = ((i + 0.5) / size) * stageSize - half;
      const py = ((j + 0.5) / size) * stageSize - half;
      const idx = (j * size + i) * 4;
      let ox = 0;
      let oy = 0;

      const g = sampleGlass(px, py, params);
      if (g.d < 1.5) {
        const bevel = g.isHub ? 13 : 17;
        const t = Math.min(1, Math.max(0, -g.d / bevel));
        const s = Math.min(1 - t, 0.985);
        const slope = (s / Math.sqrt(1 - s * s)) * 0.85;
        const thickness = g.isHub ? 26 : 34;
        const refr = refractOffset(g.nx, g.ny, slope, params.ior, thickness);

        const sx = px < 0 ? -1 : 1;
        const sy = py < 0 ? -1 : 1;
        const lcx = g.isHub ? 0 : sx * midR * Math.SQRT1_2;
        const lcy = g.isHub ? 0 : sy * midR * Math.SQRT1_2;
        const mag = g.isHub ? 1.08 : 1.06;
        const bx = lcx + (px - lcx) / mag;
        const by = lcy + (py - lcy) / mag;

        ox = bx + refr.ox - px;
        oy = by + refr.oy - py;
      }

      data[idx] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + ox / scale)));
      data[idx + 1] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + oy / scale)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
