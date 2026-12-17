export interface Rgb255 {
  r: number;
  g: number;
  b: number;
}

export type UnitRgb = [number, number, number];

export function parseHexToRgb(hex: string): Rgb255 {
  const cleaned = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  return { r: 15, g: 23, b: 42 };
}

export function rgba(rgb: Rgb255, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a.toFixed(3)})`;
}

export function mixRgb(base: Rgb255, accent: Rgb255, weight: number): Rgb255 {
  const w = Math.max(0, Math.min(1, weight));
  return {
    r: Math.round(base.r * (1 - w) + accent.r * w),
    g: Math.round(base.g * (1 - w) + accent.g * w),
    b: Math.round(base.b * (1 - w) + accent.b * w),
  };
}

export function toUnitRgb(c: Rgb255): UnitRgb {
  return [c.r / 255, c.g / 255, c.b / 255];
}
