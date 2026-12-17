import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, ExternalLink, RefreshCw } from 'lucide-react';
import type { BackdropTexture } from '../lib/backdrop';
import { renderPreviewScene, type PreviewScenePreset } from '../lib/previewScene';
import {
  clampInnerDeadzone,
  clampRadius,
  getOuterCancelRadius,
  getStageSize,
} from '../lib/radialGeometry';
import type { AppConfig, SlotId } from '../types/shortcut';
import { RadialMenu, type RadialCursorTelemetry } from './RadialMenu';

interface LivePreviewStageProps {
  config: AppConfig;
  onTestLiveOverlay: () => void;
}

type StageScene = Extract<PreviewScenePreset, 'mono-grid' | 'mono-contrast' | 'mono-code'>;

const SCENES: Array<{ id: StageScene; label: string }> = [
  { id: 'mono-grid', label: 'Grid' },
  { id: 'mono-contrast', label: 'Contrast' },
  { id: 'mono-code', label: 'Code' },
];

export const LivePreviewStage: React.FC<LivePreviewStageProps> = ({
  config,
  onTestLiveOverlay,
}) => {
  const [scene, setScene] = useState<StageScene>('mono-contrast');
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [openKey, setOpenKey] = useState<number>(1);
  const [committed, setCommitted] = useState<SlotId | null>(null);
  const [lastTriggered, setLastTriggered] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<RadialCursorTelemetry>({
    dist: 0,
    zone: 'idle',
    activeSlot: null,
    activeIndex: null,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameIdRef = useRef<number>(1);

  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 360, h: 360 });
  const [backdrop, setBackdrop] = useState<BackdropTexture | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const outerR = clampRadius(config.radius);
  const innerR = clampInnerDeadzone(config.innerDeadzone, outerR);
  const outerCancelR = getOuterCancelRadius(outerR, config.outerCancelMultiplier);
  const stageSize = getStageSize(outerR);

  // Ensure the entire stage (including outer cancel ring when guides are enabled) fits inside the pane
  const requiredDiameter = Math.max(
    stageSize,
    config.outerCancelEnabled ? outerCancelR * 2 + 24 : outerR * 2 + 48
  );
  const displayScale = useMemo(() => {
    const avail = Math.max(200, Math.min(boxSize.w, boxSize.h) - 16);
    return Math.min(1, avail / requiredDiameter);
  }, [boxSize.w, boxSize.h, requiredDiameter]);

  // Draw the selected monochrome/high-contrast scene and crop exact 1:1 patch under RadialMenu
  useEffect(() => {
    const bgCanvas = bgCanvasRef.current;
    if (!bgCanvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = boxSize;
    const devW = Math.max(1, Math.round(w * dpr));
    const devH = Math.max(1, Math.round(h * dpr));
    if (bgCanvas.width !== devW || bgCanvas.height !== devH) {
      bgCanvas.width = devW;
      bgCanvas.height = devH;
    }

    const bgCtx = bgCanvas.getContext('2d');
    if (!bgCtx) return;
    renderPreviewScene(bgCtx, scene, w, h, dpr, 0, 0);

    // Crop region matching the scaled stage area so optical refraction aligns 1:1 with the canvas behind it
    const visualStageCss = stageSize * displayScale;
    const cropPx = Math.max(64, Math.round(stageSize * dpr));
    if (!cropCanvasRef.current) {
      cropCanvasRef.current = document.createElement('canvas');
    }
    const cropCanvas = cropCanvasRef.current;
    if (cropCanvas.width !== cropPx || cropCanvas.height !== cropPx) {
      cropCanvas.width = cropPx;
      cropCanvas.height = cropPx;
    }
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) return;

    const sx = ((w - visualStageCss) / 2) * dpr;
    const sy = ((h - visualStageCss) / 2) * dpr;
    const sw = visualStageCss * dpr;
    const sh = visualStageCss * dpr;
    cropCtx.clearRect(0, 0, cropPx, cropPx);
    cropCtx.drawImage(bgCanvas, sx, sy, sw, sh, 0, 0, cropPx, cropPx);

    setBackdrop({
      id: ++frameIdRef.current,
      width: cropPx,
      height: cropPx,
      format: 'rgba',
      source: cropCanvas,
    });
  }, [boxSize, scene, stageSize, displayScale]);

  const handleSelectPreview = (id: SlotId) => {
    const idx = config.slots.findIndex((s) => s.id === id);
    const slot = idx >= 0 ? config.slots[idx] : null;
    if (!slot) return;
    setCommitted(id);
    setLastTriggered(`#${idx + 1} · ${slot.label}`);
    window.setTimeout(() => {
      setCommitted(null);
    }, 450);
  };

  const zoneLabel = useMemo(() => {
    switch (telemetry.zone) {
      case 'deadzone':
        return 'INNER DEADZONE';
      case 'outer-cancel':
        return 'OUTER CANCEL';
      case 'disabled':
        return `#${(telemetry.activeIndex ?? 0) + 1} · DISABLED`;
      case 'slot':
        return `#${(telemetry.activeIndex ?? 0) + 1} · ${telemetry.activeSlot?.label ?? ''}`;
      default:
        return `${config.slots.length} SLICES · ${Math.round(config.rotationOffsetDeg)}° OFFSET`;
    }
  }, [telemetry, config.slots.length, config.rotationOffsetDeg]);

  return (
    <aside
      className="flex w-[350px] shrink-0 flex-col border-l lg:w-[400px]"
      style={{
        borderColor: 'var(--s-border)',
        backgroundColor: 'var(--s-surface)',
      }}
    >
      {/* Top Preview Toolbar */}
      <div
        className="flex items-center justify-between gap-2 border-b px-4 py-3"
        style={{ borderColor: 'var(--s-border)' }}
      >
        <div className="flex items-center gap-2">
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--s-text-2)' }}
          >
            Live Preview
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Scene Segmented Switch */}
          <div
            className="inline-flex rounded-[6px] border p-0.5"
            style={{
              borderColor: 'var(--s-border)',
              backgroundColor: 'var(--s-bg)',
            }}
          >
            {SCENES.map((item) => {
              const active = scene === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScene(item.id)}
                  className="rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition"
                  style={
                    active
                      ? { backgroundColor: 'var(--s-accent-bg)', color: 'var(--s-accent-fg)' }
                      : { color: 'var(--s-text-2)' }
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowGuides((g) => !g)}
            title="Toggle deadzone & cancel guides"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] border transition"
            style={
              showGuides
                ? {
                    borderColor: 'var(--s-accent-bg)',
                    backgroundColor: 'var(--s-accent-bg)',
                    color: 'var(--s-accent-fg)',
                  }
                : {
                    borderColor: 'var(--s-border)',
                    color: 'var(--s-text-2)',
                  }
            }
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setOpenKey((k) => k + 1)}
            title="Replay open animation"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] border transition hover:opacity-80"
            style={{
              borderColor: 'var(--s-border)',
              color: 'var(--s-text-2)',
            }}
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Interactive Optical Glass Canvas */}
      <div
        ref={containerRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        style={{ backgroundColor: '#09090b' }}
      >
        <canvas
          ref={bgCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        />

        <div
          className="relative z-10 flex items-center justify-center"
          style={{
            transform: `scale(${displayScale})`,
            transformOrigin: 'center center',
          }}
        >
          <RadialMenu
            openKey={openKey}
            mode="toggle"
            radius={config.radius}
            innerDeadzone={config.innerDeadzone}
            outerCancelEnabled={config.outerCancelEnabled}
            outerCancelMultiplier={config.outerCancelMultiplier}
            rotationOffsetDeg={config.rotationOffsetDeg}
            glassOpacity={config.glassOpacity}
            glassBlur={config.glassBlur}
            refractionStrength={config.refractionStrength}
            rimIntensity={config.rimIntensity}
            glassTint={config.glassTint}
            slots={config.slots}
            externalActiveQuadrant={null}
            committedQuadrant={committed}
            backdrop={backdrop}
            showGuides={showGuides}
            displayScale={displayScale}
            visible={true}
            onSelectQuadrant={handleSelectPreview}
            onDismiss={() => setLastTriggered('CANCELLED (OUTSIDE)')}
            onCursorTelemetry={setTelemetry}
          />
        </div>

        {/* Scale indicator when radius is large */}
        {displayScale < 0.99 && (
          <div className="tabular-nums pointer-events-none absolute right-2.5 top-2.5 rounded-[4px] border border-white/15 bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {Math.round(displayScale * 100)}%
          </div>
        )}
      </div>

      {/* Cursor Telemetry & Metrics Strip */}
      <div
        className="space-y-2.5 border-t px-4 py-3"
        style={{
          borderColor: 'var(--s-border)',
          backgroundColor: 'var(--s-surface)',
        }}
      >
        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
          <span
            className="truncate font-medium"
            style={{
              color:
                telemetry.zone === 'outer-cancel' ? 'var(--s-danger)' : 'var(--s-text)',
            }}
          >
            {zoneLabel}
          </span>
          <span
            className="tabular-nums shrink-0"
            style={{ color: 'var(--s-text-2)' }}
          >
            {Math.round(telemetry.dist)} px
          </span>
        </div>

        <div
          className="tabular-nums grid grid-cols-3 gap-1.5 border-y py-2 font-mono text-[10px]"
          style={{
            borderColor: 'var(--s-border)',
            color: 'var(--s-text-2)',
          }}
        >
          <div>
            <span style={{ color: 'var(--s-text-3)' }}>INNER </span>
            <span style={{ color: 'var(--s-text)' }}>{Math.round(innerR)}px</span>
          </div>
          <div className="text-center">
            <span style={{ color: 'var(--s-text-3)' }}>RING </span>
            <span style={{ color: 'var(--s-text)' }}>{Math.round(outerR)}px</span>
          </div>
          <div className="text-right">
            <span style={{ color: 'var(--s-text-3)' }}>CANCEL </span>
            <span style={{ color: 'var(--s-text)' }}>
              {config.outerCancelEnabled ? `${Math.round(outerCancelR)}px` : 'OFF'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span
            className="truncate font-mono text-[10px]"
            style={{ color: 'var(--s-text-3)' }}
            title={lastTriggered ?? undefined}
          >
            {lastTriggered ? `LAST: ${lastTriggered}` : 'Click a slot to test action'}
          </span>

          <button
            type="button"
            onClick={onTestLiveOverlay}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-85"
            style={{
              borderColor: 'var(--s-border-strong)',
              backgroundColor: 'var(--s-elevated)',
              color: 'var(--s-text)',
            }}
          >
            <ExternalLink className="h-3 w-3" />
            Test Live Overlay
          </button>
        </div>
      </div>
    </aside>
  );
};
