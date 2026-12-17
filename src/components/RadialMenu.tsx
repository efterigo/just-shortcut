import React, { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { BackdropTexture } from '../lib/backdrop';
import { mixRgb, parseHexToRgb, rgba, toUnitRgb, type UnitRgb } from '../lib/color';
import { QuadrantIcon } from '../lib/quadrantIcons';
import {
  GLASS_SDF_CORNER,
  MAX_SLOTS,
  RADIAL_CORNER_INNER,
  RADIAL_CORNER_OUTER,
  RADIAL_GAP_PX,
  clampInnerDeadzone,
  clampRadius,
  clampRotationDeg,
  createRoundedAnnularSectorPath,
  getHoverOffset,
  getHubRadius,
  getOuterCancelRadius,
  getQuadrantIconPoint,
  getSliceAngles,
  getStageSize,
  hitTestSlotIndex,
  isOutsideCancelRadius,
} from '../lib/radialGeometry';
import { HOVER_SPRING, OPEN_SPRING, useSpringValues } from '../lib/spring';
import type { InteractionMode, RadialSlot, SlotId } from '../types/shortcut';
import { LiquidGlassCanvas, supportsWebGL2 } from './LiquidGlassCanvas';
import { SvgRefractionLayer } from './SvgRefractionLayer';

export type GlassRenderer = 'webgl' | 'svg';

export interface RadialCursorTelemetry {
  dist: number;
  zone: 'idle' | 'deadzone' | 'slot' | 'disabled' | 'outer-cancel';
  activeSlot: RadialSlot | null;
  activeIndex: number | null;
}

interface RadialMenuProps {
  openKey: number;
  mode: InteractionMode;
  radius: number;
  innerDeadzone?: number;
  outerCancelEnabled?: boolean;
  outerCancelMultiplier?: number;
  rotationOffsetDeg?: number;
  glassOpacity: number;
  glassBlur?: number;
  refractionStrength?: number;
  rimIntensity?: number;
  glassTint: string;
  slots: RadialSlot[];
  externalActiveQuadrant: SlotId | null;
  externalOutsideCancel?: boolean;
  committedQuadrant: SlotId | null;
  backdrop: BackdropTexture | null;
  visible?: boolean;
  ior?: number;
  showGuides?: boolean;
  displayScale?: number;
  forceRenderer?: GlassRenderer;
  onRendererChange?: (renderer: GlassRenderer) => void;
  onSelectQuadrant: (id: SlotId) => void;
  onDismiss: () => void;
  onLocalPointerHover?: (id: SlotId | null) => void;
  onCursorTelemetry?: (telemetry: RadialCursorTelemetry) => void;
}

const OPEN_TARGET = [1] as const;
const OPEN_FROM = [0] as const;

const ICON_SHADOW =
  'drop-shadow(0 0 1.2px rgba(2,6,23,0.92)) drop-shadow(0 1px 3px rgba(2,6,23,0.58))';
const LABEL_SHADOW =
  '0 0 2px rgba(2,6,23,0.92), 0 0 7px rgba(2,6,23,0.58), 0 1px 2px rgba(2,6,23,0.82)';

export const RadialMenu: React.FC<RadialMenuProps> = ({
  openKey,
  mode,
  radius,
  innerDeadzone,
  outerCancelEnabled = true,
  outerCancelMultiplier = 1.35,
  rotationOffsetDeg = 0,
  glassOpacity,
  glassBlur = 4,
  refractionStrength = 1,
  rimIntensity = 1,
  glassTint,
  slots,
  externalActiveQuadrant,
  externalOutsideCancel = false,
  committedQuadrant,
  backdrop,
  visible = true,
  ior = 1.4,
  showGuides = false,
  displayScale = 1,
  forceRenderer,
  onRendererChange,
  onSelectQuadrant,
  onDismiss,
  onLocalPointerHover,
  onCursorTelemetry,
}) => {
  const [localHovered, setLocalHovered] = useState<SlotId | null>(null);
  const [localOutsideCancel, setLocalOutsideCancel] = useState<boolean>(false);
  const [autoRenderer, setAutoRenderer] = useState<GlassRenderer>(() =>
    supportsWebGL2() ? 'webgl' : 'svg'
  );
  const renderer: GlassRenderer = forceRenderer ?? autoRenderer;

  useEffect(() => {
    onRendererChange?.(renderer);
  }, [renderer, onRendererChange]);

  useEffect(() => {
    setLocalHovered(null);
    setLocalOutsideCancel(false);
  }, [openKey]);

  const slotCount = Math.max(2, Math.min(MAX_SLOTS, slots.length));
  const safeSlots = useMemo(() => slots.slice(0, MAX_SLOTS), [slots]);
  const rotationDeg = clampRotationDeg(rotationOffsetDeg);

  const outerR = clampRadius(radius);
  const innerR =
    innerDeadzone !== undefined
      ? clampInnerDeadzone(innerDeadzone, outerR)
      : outerR * 0.4;
  const outerCancelR = getOuterCancelRadius(outerR, outerCancelMultiplier);
  const stageSize = getStageSize(outerR);
  const cx = stageSize / 2;
  const cy = stageSize / 2;
  const hubR = getHubRadius(innerR);
  const clampedOpacity = Math.max(0.15, Math.min(0.95, glassOpacity));

  const rawActiveId =
    committedQuadrant ??
    (externalOutsideCancel ? null : (externalActiveQuadrant ?? localHovered));

  const geometry = useMemo(
    () =>
      safeSlots.map((slot, idx) => {
        const angles = getSliceAngles(idx, slotCount, rotationDeg);
        return {
          ...slot,
          index: idx,
          ...angles,
          path: createRoundedAnnularSectorPath(
            cx,
            cy,
            innerR,
            outerR,
            angles.startDeg,
            angles.endDeg,
            RADIAL_GAP_PX,
            RADIAL_CORNER_OUTER,
            RADIAL_CORNER_INNER
          ),
          iconPt: getQuadrantIconPoint(cx, cy, innerR, outerR, angles.midDeg),
          hoverOffset: getHoverOffset(angles.midDeg, 4.5),
          accentRgb: parseHexToRgb(slot.accentColor),
        };
      }),
    [safeSlots, slotCount, rotationDeg, cx, cy, innerR, outerR]
  );

  const activeInfo = useMemo(() => {
    const found = geometry.find((s) => s.id === rawActiveId) ?? null;
    if (found && found.actionType === 'disabled') return null;
    return found;
  }, [geometry, rawActiveId]);

  const activeSlotId = activeInfo ? activeInfo.id : null;
  const tintRgb = useMemo(() => parseHexToRgb(glassTint), [glassTint]);

  // Fixed-length 17-channel spring integrator: [hover x8, commit x8, hubActive]
  // Keeps spring continuity stable even when the user adds/removes slots live!
  const springTargets = useMemo(() => {
    const targets: number[] = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const slot = geometry[i];
      targets.push(slot && activeSlotId === slot.id ? 1 : 0);
    }
    for (let i = 0; i < MAX_SLOTS; i++) {
      const slot = geometry[i];
      targets.push(slot && committedQuadrant === slot.id ? 1 : 0);
    }
    targets.push(activeSlotId ? 1 : 0);
    return targets;
  }, [geometry, activeSlotId, committedQuadrant]);

  const springs = useSpringValues(springTargets, HOVER_SPRING);
  const openRaw = useSpringValues(
    visible ? OPEN_TARGET : OPEN_FROM,
    OPEN_SPRING,
    openKey,
    OPEN_FROM
  )[0];
  const open = visible ? openRaw : 0;
  const openScale = 0.74 + 0.26 * open;
  const openAlpha = visible ? Math.max(0, Math.min(1, open * 1.35)) : 0;

  const hoverArr = springs.slice(0, MAX_SLOTS);
  const commitArr = springs.slice(MAX_SLOTS, MAX_SLOTS * 2);
  const accentArr: UnitRgb[] = Array.from({ length: MAX_SLOTS }, (_, i) =>
    geometry[i] ? toUnitRgb(geometry[i].accentRgb) : [1, 1, 1]
  );
  const hubActive = springs[MAX_SLOTS * 2] ?? 0;
  const hubAccent: UnitRgb = activeInfo ? toUnitRgb(activeInfo.accentRgb) : [0.85, 0.85, 0.88];

  // ---- Pointer handling on the unscaled root (accounts for optional displayScale in preview)
  const localDelta = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = displayScale > 0 ? displayScale : 1;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    return {
      dx: (e.clientX - centerX) / scale,
      dy: (e.clientY - centerY) / scale,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { dx, dy } = localDelta(e);
    const dist = Math.hypot(dx, dy);
    const outside = isOutsideCancelRadius(
      dx,
      dy,
      outerR,
      outerCancelEnabled,
      outerCancelMultiplier
    );
    if (outside !== localOutsideCancel) {
      setLocalOutsideCancel(outside);
    }

    const hitIndex = hitTestSlotIndex(
      dx,
      dy,
      slotCount,
      rotationDeg,
      outerR,
      innerR,
      outerCancelEnabled,
      outerCancelMultiplier
    );
    const hitSlot = hitIndex !== null ? safeSlots[hitIndex] ?? null : null;
    const effectiveHit = hitSlot && hitSlot.actionType !== 'disabled' ? hitSlot.id : null;

    if (effectiveHit !== localHovered) {
      setLocalHovered(effectiveHit);
      onLocalPointerHover?.(effectiveHit);
    }

    if (onCursorTelemetry) {
      if (outside) {
        onCursorTelemetry({ dist, zone: 'outer-cancel', activeSlot: null, activeIndex: null });
      } else if (dist < innerR) {
        onCursorTelemetry({ dist, zone: 'deadzone', activeSlot: null, activeIndex: null });
      } else if (hitSlot?.actionType === 'disabled') {
        onCursorTelemetry({ dist, zone: 'disabled', activeSlot: hitSlot, activeIndex: hitIndex });
      } else if (hitSlot) {
        onCursorTelemetry({ dist, zone: 'slot', activeSlot: hitSlot, activeIndex: hitIndex });
      } else {
        onCursorTelemetry({ dist, zone: 'idle', activeSlot: null, activeIndex: null });
      }
    }
  };

  const handlePointerLeave = () => {
    setLocalOutsideCancel(false);
    if (localHovered !== null) {
      setLocalHovered(null);
      onLocalPointerHover?.(null);
    }
    onCursorTelemetry?.({ dist: 0, zone: 'idle', activeSlot: null, activeIndex: null });
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const { dx, dy } = localDelta(e);
    if (
      isOutsideCancelRadius(dx, dy, outerR, outerCancelEnabled, outerCancelMultiplier) ||
      (!outerCancelEnabled && Math.hypot(dx, dy) > outerR + 18)
    ) {
      onDismiss();
      return;
    }
    if (mode === 'toggle') {
      const hitIndex = hitTestSlotIndex(
        dx,
        dy,
        slotCount,
        rotationDeg,
        outerR,
        innerR,
        outerCancelEnabled,
        outerCancelMultiplier
      );
      const hitSlot = hitIndex !== null ? safeSlots[hitIndex] ?? null : null;
      if (hitSlot && hitSlot.actionType !== 'disabled') {
        onSelectQuadrant(hitSlot.id);
      }
    }
  };

  const isCancelZone =
    !committedQuadrant && !activeInfo && (externalOutsideCancel || localOutsideCancel);

  const isSvg = renderer === 'svg';
  const hasFallbackImage = isSvg && backdrop !== null;
  const bodyFillOpacity = hasFallbackImage ? 0.14 : 1;

  const baseIconSize = slotCount >= 7 ? 17 : slotCount >= 5 ? 19 : 20;
  const activeIconSize = slotCount >= 7 ? 20 : slotCount >= 5 ? 22 : 24;

  // Sector boundary rays for optional precision guides in Live Preview
  const guideRayLength = outerCancelEnabled ? outerCancelR : outerR + 16;

  return (
    <div
      className="relative"
      style={{
        width: stageSize,
        height: stageSize,
        cursor: mode === 'toggle' ? 'pointer' : 'default',
        pointerEvents: visible ? 'auto' : 'none',
        visibility: visible ? 'visible' : 'hidden',
        opacity: isCancelZone ? 0.56 : 1,
        transition: 'opacity 140ms ease',
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      role="menu"
      aria-label="Just Shortcut Radial Menu"
    >
      {renderer === 'webgl' && (
        <LiquidGlassCanvas
          className="pointer-events-none absolute inset-0"
          stageSize={stageSize}
          slotCount={slotCount}
          rotationOffsetDeg={rotationDeg}
          outerR={outerR}
          innerR={innerR}
          hubR={hubR}
          gap={RADIAL_GAP_PX}
          corner={GLASS_SDF_CORNER}
          hover={hoverArr}
          commit={commitArr}
          accents={accentArr}
          hubActive={hubActive}
          hubAccent={hubAccent}
          open={open}
          glassOpacity={clampedOpacity}
          glassBlur={glassBlur}
          refractionStrength={refractionStrength}
          rimIntensity={rimIntensity}
          tint={toUnitRgb(tintRgb)}
          ior={ior}
          visible={visible}
          backdrop={backdrop}
          onUnsupported={(reason) => {
            console.warn(`[JustShortcut] WebGL2 Liquid Glass unavailable → SVG fallback (${reason})`);
            setAutoRenderer('svg');
          }}
        />
      )}

      {isSvg && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ transform: `scale(${openScale})`, opacity: openAlpha }}
        >
          <SvgRefractionLayer
            stageSize={stageSize}
            slotCount={slotCount}
            rotationOffsetDeg={rotationDeg}
            innerR={innerR}
            outerR={outerR}
            hubR={hubR}
            paths={geometry.map((s) => s.path)}
            backdrop={backdrop}
          />
        </div>
      )}

      <svg
        width={stageSize}
        height={stageSize}
        viewBox={`0 0 ${stageSize} ${stageSize}`}
        className="pointer-events-none absolute inset-0 block overflow-visible"
        style={{ transform: `scale(${openScale})`, transformOrigin: 'center', opacity: openAlpha }}
      >
        <defs>
          <radialGradient id="icon-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(9, 9, 11, 0.68)" />
            <stop offset="48%" stopColor="rgba(9, 9, 11, 0.42)" />
            <stop offset="78%" stopColor="rgba(9, 9, 11, 0.14)" />
            <stop offset="100%" stopColor="rgba(9, 9, 11, 0)" />
          </radialGradient>

          {isSvg && (
            <>
              <filter id="liquid-ambient-shadow" x="-35%" y="-35%" width="170%" height="170%">
                <feDropShadow dx="0" dy="8" stdDeviation="11" floodColor="#09090b" floodOpacity="0.36" />
                <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#09090b" floodOpacity="0.28" />
              </filter>
              <linearGradient id="specular-rim-idle" x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="rgba(255, 255, 255, 0.88)" />
                <stop offset="38%" stopColor="rgba(255, 255, 255, 0.26)" />
                <stop offset="72%" stopColor="rgba(255, 255, 255, 0.14)" />
                <stop offset="100%" stopColor="rgba(255, 255, 255, 0.46)" />
              </linearGradient>
              <linearGradient id="specular-rim-active" x1="8%" y1="5%" x2="92%" y2="95%">
                <stop offset="0%" stopColor="rgba(255, 255, 255, 0.98)" />
                <stop offset="45%" stopColor="rgba(255, 255, 255, 0.45)" />
                <stop offset="100%" stopColor="rgba(255, 255, 255, 0.72)" />
              </linearGradient>
              <linearGradient id="caustic-sheen" x1="15%" y1="10%" x2="85%" y2="90%">
                <stop offset="0%" stopColor="rgba(255, 255, 255, 0.24)" />
                <stop offset="45%" stopColor="rgba(255, 255, 255, 0.04)" />
                <stop offset="100%" stopColor="rgba(255, 255, 255, 0.12)" />
              </linearGradient>
              <radialGradient id="hub-glass-fill" cx="35%" cy="28%" r="72%">
                <stop
                  offset="0%"
                  stopColor={rgba(
                    mixRgb(tintRgb, { r: 161, g: 161, b: 170 }, 0.16),
                    Math.min(0.94, clampedOpacity + 0.1) * bodyFillOpacity
                  )}
                />
                <stop
                  offset="100%"
                  stopColor={rgba(tintRgb, Math.min(0.96, clampedOpacity + 0.14) * bodyFillOpacity)}
                />
              </radialGradient>
              {geometry.map((s) => (
                <React.Fragment key={`defs-${s.id}`}>
                  <clipPath id={`clip-${s.id}`}>
                    <path d={s.path} />
                  </clipPath>
                  <linearGradient id={`glass-idle-${s.id}`} x1="15%" y1="10%" x2="85%" y2="90%">
                    <stop
                      offset="0%"
                      stopColor={rgba(mixRgb(tintRgb, { r: 228, g: 228, b: 231 }, 0.12), clampedOpacity * 0.94)}
                    />
                    <stop
                      offset="55%"
                      stopColor={rgba(mixRgb(tintRgb, s.accentRgb, 0.08), clampedOpacity)}
                    />
                    <stop
                      offset="100%"
                      stopColor={rgba(tintRgb, Math.min(0.96, clampedOpacity + 0.06))}
                    />
                  </linearGradient>
                  <linearGradient id={`glass-active-${s.id}`} x1="12%" y1="8%" x2="88%" y2="92%">
                    <stop
                      offset="0%"
                      stopColor={rgba(
                        mixRgb(tintRgb, s.accentRgb, 0.28),
                        Math.min(0.96, clampedOpacity + 0.14)
                      )}
                    />
                    <stop
                      offset="100%"
                      stopColor={rgba(
                        mixRgb(tintRgb, s.accentRgb, 0.16),
                        Math.min(0.95, clampedOpacity + 0.1)
                      )}
                    />
                  </linearGradient>
                </React.Fragment>
              ))}
            </>
          )}
        </defs>

        {/* Optional precision geometry guides: inner deadzone, outer cancel ring, and N-slice sector dividers */}
        {showGuides && (
          <g className="pointer-events-none">
            {geometry.map((s) => {
              const rad = (s.startDeg * Math.PI) / 180;
              const x1 = cx + innerR * Math.cos(rad);
              const y1 = cy + innerR * Math.sin(rad);
              const x2 = cx + guideRayLength * Math.cos(rad);
              const y2 = cy + guideRayLength * Math.sin(rad);
              return (
                <line
                  key={`ray-${s.id}`}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="rgba(250, 250, 250, 0.34)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              );
            })}
            <circle
              cx={cx}
              cy={cy}
              r={innerR}
              fill="none"
              stroke="rgba(250, 250, 250, 0.72)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            {outerCancelEnabled && (
              <circle
                cx={cx}
                cy={cy}
                r={outerCancelR}
                fill="none"
                stroke={isCancelZone ? 'rgba(248, 113, 113, 0.85)' : 'rgba(250, 250, 250, 0.55)'}
                strokeWidth={1.15}
                strokeDasharray="5 4"
              />
            )}
          </g>
        )}

        <g filter={isSvg ? 'url(#liquid-ambient-shadow)' : undefined}>
          {geometry.map((s, i) => {
            const h = hoverArr[i] ?? 0;
            const isDisabled = s.actionType === 'disabled';
            const isActive = !isDisabled && activeSlotId === s.id;
            const tx = s.hoverOffset.x * h;
            const ty = s.hoverOffset.y * h;
            const sc = 1 + 0.045 * h;

            return (
              <g
                key={s.id}
                role="menuitem"
                aria-label={s.label}
                aria-disabled={isDisabled}
                style={{
                  transform: `translate(${tx}px, ${ty}px) scale(${sc})`,
                  transformOrigin: `${cx}px ${cy}px`,
                  opacity: isDisabled ? 0.34 : 1,
                }}
              >
                {isSvg && (
                  <>
                    <path d={s.path} fill="none" stroke="rgba(9, 9, 11, 0.52)" strokeWidth={2} />
                    <path
                      d={s.path}
                      fill={`url(#${isActive ? 'glass-active' : 'glass-idle'}-${s.id})`}
                      fillOpacity={bodyFillOpacity}
                    />
                    <g clipPath={`url(#clip-${s.id})`}>
                      <path d={s.path} fill="url(#caustic-sheen)" />
                      <path
                        d={s.path}
                        fill="none"
                        stroke={isActive ? 'url(#specular-rim-active)' : 'url(#specular-rim-idle)'}
                        strokeWidth={isActive ? 2.4 : 1.7}
                      />
                    </g>
                  </>
                )}

                <circle
                  cx={s.iconPt.x}
                  cy={s.iconPt.y}
                  r={slotCount >= 7 ? 19 : 22}
                  fill="url(#icon-halo)"
                />
                <foreignObject x={s.iconPt.x - 14} y={s.iconPt.y - 14} width={28} height={28}>
                  <div className="flex h-full w-full items-center justify-center">
                    <QuadrantIcon
                      name={isDisabled ? 'ban' : s.icon}
                      size={isActive ? activeIconSize : baseIconSize}
                      strokeWidth={isActive ? 2.25 : 1.85}
                      style={{
                        color: '#fafafa',
                        filter: ICON_SHADOW,
                        transition: 'width 150ms ease, height 150ms ease',
                      }}
                    />
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </g>

        {/* Center hub lens label */}
        <g>
          {isSvg && (
            <g filter="url(#liquid-ambient-shadow)">
              <circle
                cx={cx}
                cy={cy}
                r={hubR}
                fill="url(#hub-glass-fill)"
                stroke="rgba(9, 9, 11, 0.58)"
                strokeWidth={1.5}
              />
              <circle
                cx={cx}
                cy={cy}
                r={hubR - 1}
                fill="none"
                stroke={activeInfo ? 'rgba(250, 250, 250, 0.82)' : 'url(#specular-rim-idle)'}
                strokeWidth={activeInfo ? 1.4 : 1.15}
              />
            </g>
          )}

          <foreignObject
            x={cx - hubR + 4}
            y={cy - hubR + 4}
            width={Math.max(16, (hubR - 4) * 2)}
            height={Math.max(16, (hubR - 4) * 2)}
          >
            <div className="flex h-full w-full flex-col items-center justify-center px-1 text-center">
              {committedQuadrant && activeInfo ? (
                <div
                  key={`commit-${activeInfo.id}`}
                  className="radial-hub-label flex flex-col items-center gap-0.5"
                >
                  <Check
                    size={16}
                    strokeWidth={2.75}
                    style={{ color: '#fafafa', filter: ICON_SHADOW }}
                  />
                  <span
                    className="max-w-full truncate text-[10px] font-semibold leading-tight tracking-tight text-white"
                    style={{ textShadow: LABEL_SHADOW }}
                  >
                    {activeInfo.label}
                  </span>
                </div>
              ) : activeInfo ? (
                <div
                  key={`active-${activeInfo.id}`}
                  className="radial-hub-label flex flex-col items-center gap-0.5"
                >
                  <span
                    className="max-w-full truncate text-[10.5px] font-semibold leading-tight tracking-tight text-white"
                    style={{ textShadow: LABEL_SHADOW }}
                  >
                    {activeInfo.label}
                  </span>
                  {hubR >= 34 && activeInfo.subtitle && (
                    <span
                      className="max-w-full truncate text-[9px] font-medium leading-tight text-zinc-200"
                      style={{ textShadow: LABEL_SHADOW }}
                    >
                      {activeInfo.subtitle}
                    </span>
                  )}
                </div>
              ) : isCancelZone ? (
                <div
                  key="outer-cancel"
                  className="radial-hub-label flex flex-col items-center gap-0.5"
                >
                  <X
                    size={15}
                    strokeWidth={2.5}
                    className="text-red-300"
                    style={{ filter: ICON_SHADOW }}
                  />
                  <span
                    className="text-[10px] font-semibold leading-tight tracking-tight text-red-100"
                    style={{ textShadow: LABEL_SHADOW }}
                  >
                    Cancel
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-0.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/90 shadow-sm" />
                  {hubR >= 30 && (
                    <span
                      className="mt-0.5 text-[9.5px] font-semibold tracking-tight text-white"
                      style={{ textShadow: LABEL_SHADOW }}
                    >
                      {mode === 'hold_and_release' ? 'Cancel' : 'Select'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </foreignObject>
        </g>
      </svg>
    </div>
  );
};
