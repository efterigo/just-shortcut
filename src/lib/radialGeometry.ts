export interface Point2D {
  x: number;
  y: number;
}

export interface SliceAngles {
  startDeg: number;
  endDeg: number;
  midDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;

/** Shared radial geometry constants (SVG paths, WebGL SDF, and Rust stage size must agree). */
export const MIN_SLOTS = 2;
export const MAX_SLOTS = 8;
export const RADIAL_GAP_PX = 8;
export const RADIAL_CORNER_OUTER = 14;
export const RADIAL_CORNER_INNER = 10;
export const GLASS_SDF_CORNER = 12;
export const OVERLAY_MARGIN = 124;
export const MIN_STAGE = 400;

export function clampRadius(radius: number): number {
  return Math.max(80, Math.min(220, radius));
}

export function clampInnerDeadzone(deadzone: number, outerR: number): number {
  const maxAllowed = Math.min(64, clampRadius(outerR) * 0.65);
  return Math.max(16, Math.min(maxAllowed, deadzone));
}

export function clampRotationDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(0, Math.min(360, deg));
}

/** Mirrors Rust `overlay.rs`: max(MIN_STAGE_LOGICAL, radius * 2 + OVERLAY_MARGIN_LOGICAL). */
export function getStageSize(radius: number): number {
  return Math.max(MIN_STAGE, clampRadius(radius) * 2 + OVERLAY_MARGIN);
}

export function getHubRadius(innerRadius: number): number {
  return Math.max(22, Math.min(54, innerRadius - 5));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function polarPoint(cx: number, cy: number, radius: number, angleRad: number): Point2D {
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  };
}

function offsetRayPoint(
  cx: number,
  cy: number,
  radialDist: number,
  boundaryAngleRad: number,
  perpOffset: number
): Point2D {
  const ux = Math.cos(boundaryAngleRad);
  const uy = Math.sin(boundaryAngleRad);
  const nx = -uy;
  const ny = ux;
  return {
    x: cx + radialDist * ux + perpOffset * nx,
    y: cy + radialDist * uy + perpOffset * ny,
  };
}

/**
 * Returns screen-space angles (`0°` East, `-90°` North, increasing clockwise) for slice `index`
 * out of `count` total slices with `rotationOffsetDeg` (`0°` centers slice 0 at straight Up).
 */
export function getSliceAngles(
  index: number,
  count: number,
  rotationOffsetDeg = 0
): SliceAngles {
  const safeCount = Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, count));
  const slice = 360 / safeCount;
  const midDeg = rotationOffsetDeg + index * slice - 90;
  return {
    startDeg: midDeg - slice / 2,
    endDeg: midDeg + slice / 2,
    midDeg,
  };
}

/**
 * Generates a C1-tangent rounded annular sector SVG path with parallel linear gap spacing.
 * Safe for all dynamic slice counts from 2 (180°) through 8 (45°).
 */
export function createRoundedAnnularSectorPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number,
  gapPx = 8,
  cornerRadiusOuter = 14,
  cornerRadiusInner = 10
): string {
  const halfGap = Math.max(0, gapPx / 2);
  const radialSpan = Math.max(8, outerR - innerR);
  const startRad = startDeg * DEG_TO_RAD;
  const endRad = endDeg * DEG_TO_RAD;
  const halfSpan = Math.max(0.05, (endRad - startRad) * 0.5);

  // Limit corner radii so the arc never collapses even at 8 slices with compact innerR
  const maxInnerChord = Math.max(1, innerR * Math.sin(halfSpan) - halfGap - 1);
  const maxOuterChord = Math.max(1, outerR * Math.sin(halfSpan) - halfGap - 1);
  const rcOut = clamp(cornerRadiusOuter, 1, Math.min(radialSpan * 0.34, maxOuterChord * 0.85));
  const rcIn = clamp(cornerRadiusInner, 1, Math.min(radialSpan * 0.30, maxInnerChord * 0.85));

  const rCenterOut = Math.max(1, outerR - rcOut);
  const rCenterIn = Math.max(1, innerR + rcIn);

  const maxAngleTrim = halfSpan * 0.92;
  const alpha = Math.min(
    maxAngleTrim,
    Math.asin(clamp((halfGap + rcOut) / rCenterOut, 0, 0.96))
  );
  const beta = Math.min(
    maxAngleTrim,
    Math.asin(clamp((halfGap + rcIn) / rCenterIn, 0, 0.96))
  );

  const outerStartAngle = startRad + alpha;
  const outerEndAngle = endRad - alpha;
  const innerStartAngle = startRad + beta;
  const innerEndAngle = endRad - beta;

  const pOuterStartArc = polarPoint(cx, cy, outerR, outerStartAngle);
  const pOuterEndArc = polarPoint(cx, cy, outerR, outerEndAngle);

  const pInnerEndArc = polarPoint(cx, cy, innerR, innerEndAngle);
  const pInnerStartArc = polarPoint(cx, cy, innerR, innerStartAngle);

  const pOuterStartEdge = offsetRayPoint(
    cx,
    cy,
    rCenterOut * Math.cos(alpha),
    startRad,
    halfGap
  );
  const pInnerStartEdge = offsetRayPoint(
    cx,
    cy,
    rCenterIn * Math.cos(beta),
    startRad,
    halfGap
  );

  const pOuterEndEdge = offsetRayPoint(
    cx,
    cy,
    rCenterOut * Math.cos(alpha),
    endRad,
    -halfGap
  );
  const pInnerEndEdge = offsetRayPoint(
    cx,
    cy,
    rCenterIn * Math.cos(beta),
    endRad,
    -halfGap
  );

  const largeOuterArc = outerEndAngle - outerStartAngle > Math.PI ? 1 : 0;
  const largeInnerArc = innerEndAngle - innerStartAngle > Math.PI ? 1 : 0;

  const fmt = (n: number) => n.toFixed(2);

  return [
    `M ${fmt(pOuterStartArc.x)} ${fmt(pOuterStartArc.y)}`,
    `A ${fmt(outerR)} ${fmt(outerR)} 0 ${largeOuterArc} 1 ${fmt(pOuterEndArc.x)} ${fmt(pOuterEndArc.y)}`,
    `A ${fmt(rcOut)} ${fmt(rcOut)} 0 0 1 ${fmt(pOuterEndEdge.x)} ${fmt(pOuterEndEdge.y)}`,
    `L ${fmt(pInnerEndEdge.x)} ${fmt(pInnerEndEdge.y)}`,
    `A ${fmt(rcIn)} ${fmt(rcIn)} 0 0 1 ${fmt(pInnerEndArc.x)} ${fmt(pInnerEndArc.y)}`,
    `A ${fmt(innerR)} ${fmt(innerR)} 0 ${largeInnerArc} 0 ${fmt(pInnerStartArc.x)} ${fmt(pInnerStartArc.y)}`,
    `A ${fmt(rcIn)} ${fmt(rcIn)} 0 0 1 ${fmt(pInnerStartEdge.x)} ${fmt(pInnerStartEdge.y)}`,
    `L ${fmt(pOuterStartEdge.x)} ${fmt(pOuterStartEdge.y)}`,
    `A ${fmt(rcOut)} ${fmt(rcOut)} 0 0 1 ${fmt(pOuterStartArc.x)} ${fmt(pOuterStartArc.y)}`,
    'Z',
  ].join(' ');
}

export function getQuadrantIconPoint(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  midDeg: number
): Point2D {
  const midRadius = innerR + (outerR - innerR) * 0.52;
  return polarPoint(cx, cy, midRadius, midDeg * DEG_TO_RAD);
}

export function getHoverOffset(midDeg: number, distancePx: number): Point2D {
  const rad = midDeg * DEG_TO_RAD;
  return {
    x: Math.cos(rad) * distancePx,
    y: Math.sin(rad) * distancePx,
  };
}

/**
 * Mirrors Rust `config::outer_cancel_radius_for`: max(outerR * mult, outerR + 24).
 */
export function getOuterCancelRadius(outerR: number, multiplier = 1.35): number {
  const mult = Math.max(1.15, Math.min(2.0, multiplier));
  return Math.max(outerR * mult, outerR + 24);
}

export function isOutsideCancelRadius(
  dx: number,
  dy: number,
  outerR: number,
  outerCancelEnabled = true,
  outerCancelMultiplier = 1.35
): boolean {
  if (!outerCancelEnabled) return false;
  return Math.hypot(dx, dy) > getOuterCancelRadius(outerR, outerCancelMultiplier);
}

function remEuclid(a: number, b: number): number {
  return ((a % b) + b) % b;
}

/**
 * Mirrors Rust `config::compute_slot_index` 1:1 for dynamic N-slice (2..8) + rotationOffsetDeg.
 */
export function hitTestSlotIndex(
  dx: number,
  dy: number,
  slotCount: number,
  rotationOffsetDeg: number,
  outerR: number,
  innerDeadzone?: number,
  outerCancelEnabled = true,
  outerCancelMultiplier = 1.35
): number | null {
  if (slotCount < MIN_SLOTS) return null;

  const innerR =
    innerDeadzone !== undefined
      ? clampInnerDeadzone(innerDeadzone, outerR)
      : outerR * 0.40;
  const dist = Math.hypot(dx, dy);
  if (dist < innerR) {
    return null;
  }
  if (outerCancelEnabled && dist > getOuterCancelRadius(outerR, outerCancelMultiplier)) {
    return null;
  }

  const sliceAngle = 360 / slotCount;
  const thetaCw = remEuclid((Math.atan2(dy, dx) * 180) / Math.PI + 90, 360);
  const shifted = remEuclid(thetaCw - rotationOffsetDeg + sliceAngle * 0.5, 360);
  return Math.floor(shifted / sliceAngle) % slotCount;
}
