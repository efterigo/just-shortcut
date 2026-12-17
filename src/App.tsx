import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActionFeedbackPill } from './components/ActionFeedbackPill';
import { QuickNoteModal } from './components/QuickNoteModal';
import { RadialMenu, type GlassRenderer } from './components/RadialMenu';
import type { BackdropTexture } from './lib/backdrop';
import { renderPreviewScene, type PreviewScenePreset } from './lib/previewScene';
import { getStageSize } from './lib/radialGeometry';
import type {
  ActionFeedbackPayload,
  AppConfig,
  InteractionMode,
  OverlayViewMode,
  QuickNoteOpenPayload,
  QuickNoteReceipt,
  RadialCommitPayload,
  RadialOpenPayload,
  RadialPointerPayload,
  SlotId,
} from './types/shortcut';

const DEFAULT_CONFIG: AppConfig = {
  theme: 'dark',
  triggerKey: 'alt_right_click',
  triggerModifier: 'alt',
  triggerMouseButton: 'right',
  interactionMode: 'hold_and_release',
  radius: 128,
  innerDeadzone: 48,
  outerCancelEnabled: true,
  outerCancelMultiplier: 1.35,
  rotationOffsetDeg: 0,
  glassOpacity: 0.72,
  glassBlur: 4,
  refractionStrength: 1.0,
  rimIntensity: 1.0,
  glassTint: '#111113',
  startWithWindows: false,
  notesFilePath: 'Documents/JustShortcut/quick-notes.md',
  snippetText: 'Terima kasih! Silakan kabari jika ada yang perlu disesuaikan.',
  timerMinutes: 25,
  launcherTarget: 'https://github.com',
  slots: [
    {
      id: 'slot-1',
      label: 'Quick Note',
      subtitle: 'Markdown note',
      icon: 'notebook-pen',
      accentColor: '#fafafa',
      actionType: 'quick_note',
      actionValue: 'Documents/JustShortcut/quick-notes.md',
      actionArgs: '',
    },
    {
      id: 'slot-2',
      label: 'Quick Snippet',
      subtitle: 'Copy preset',
      icon: 'clipboard',
      accentColor: '#e4e4e7',
      actionType: 'quick_snippet',
      actionValue: 'Terima kasih! Silakan kabari jika ada yang perlu disesuaikan.',
      actionArgs: '',
    },
    {
      id: 'slot-3',
      label: 'Launcher',
      subtitle: 'Open URL / App',
      icon: 'globe',
      accentColor: '#d4d4d8',
      actionType: 'open_url',
      actionValue: 'https://github.com',
      actionArgs: '',
    },
    {
      id: 'slot-4',
      label: 'Quick Timer',
      subtitle: '25m focus',
      icon: 'timer',
      accentColor: '#a1a1aa',
      actionType: 'quick_timer',
      actionValue: '25',
      actionArgs: '',
    },
  ],
};

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const App: React.FC = () => {
  const isTauri = isTauriRuntime();

  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [openKey, setOpenKey] = useState<number>(1);
  const [overlayVisible, setOverlayVisible] = useState<boolean>(!isTauri);
  const [mode, setMode] = useState<InteractionMode>(DEFAULT_CONFIG.interactionMode);
  const [viewMode, setViewMode] = useState<OverlayViewMode>('radial');
  const [externalQuadrant, setExternalQuadrant] = useState<SlotId | null>(null);
  const [externalOutsideCancel, setExternalOutsideCancel] = useState<boolean>(false);
  const [committedQuadrant, setCommittedQuadrant] = useState<SlotId | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedbackPayload | null>(null);
  const [backdrop, setBackdrop] = useState<BackdropTexture | null>(null);
  const openReqIdRef = useRef<number>(0);

  // Browser-only preview state (ignored when running inside Tauri overlay window)
  const [previewPreset, setPreviewPreset] = useState<PreviewScenePreset>('stickers');
  const [previewIor, setPreviewIor] = useState<number>(1.4);
  const [previewRenderer, setPreviewRenderer] = useState<GlassRenderer | undefined>(undefined);
  const [activeRenderer, setActiveRenderer] = useState<GlassRenderer>('webgl');
  const [previewDrift, setPreviewDrift] = useState<boolean>(false);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [previewLog, setPreviewLog] = useState<string>(
    'Seret latar untuk menguji refraksi & chromatic aberration, atau klik kuadran'
  );

  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewFrameIdRef = useRef<number>(1);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const handleDismiss = useCallback(async () => {
    if (isTauri) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('hide_overlay');
    } else {
      setViewMode('radial');
      setFeedback(null);
      setExternalQuadrant(null);
      setCommittedQuadrant(null);
      setPreviewLog('Overlay ditutup (simulasi Esc / klik di luar)');
    }
  }, [isTauri]);

  const handleSelectQuadrant = useCallback(
    async (id: SlotId) => {
      setCommittedQuadrant(id);
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('select_quadrant', { quadrantId: id });
        return;
      }

      const slot = config.slots.find((s) => s.id === id);
      if (!slot || slot.actionType === 'disabled') {
        setCommittedQuadrant(null);
        return;
      }

      if (slot.actionType === 'quick_note') {
        setTimeout(() => {
          setCommittedQuadrant(null);
          setViewMode('quick-note');
        }, 120);
        return;
      }

      const fb: ActionFeedbackPayload = {
        quadrantId: id,
        title: slot.label,
        subtitle: slot.actionValue || slot.subtitle,
        accentColor: slot.accentColor,
        isError: false,
      };
      setFeedback(fb);
      setPreviewLog(`${fb.title} — ${fb.subtitle}`);
      setTimeout(() => {
        setFeedback(null);
        setCommittedQuadrant(null);
      }, 900);
    },
    [isTauri, config.slots]
  );

  const handleSaveQuickNote = useCallback(
    async (content: string) => {
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke<QuickNoteReceipt>('save_quick_note', { content });
        window.setTimeout(() => {
          void invoke('hide_overlay');
        }, 240);
      } else {
        setPreviewLog(`Catatan disimpan: "${content}" -> ${config.notesFilePath}`);
        window.setTimeout(() => {
          setViewMode('radial');
        }, 350);
      }
    },
    [isTauri, config.notesFilePath]
  );

  // Tauri native overlay IPC & event bindings
  useEffect(() => {
    if (!isTauri) return;

    let unlistenFns: Array<() => void> = [];
    let cancelled = false;

    const bindTauri = async () => {
      const [{ invoke }, { listen }] = await Promise.all([
        import('@tauri-apps/api/core'),
        import('@tauri-apps/api/event'),
      ]);

      try {
        const initial = await invoke<AppConfig>('get_config');
        if (!cancelled) {
          setConfig(initial);
          setMode(initial.interactionMode);
        }
      } catch {
        // Fallback to default config if called early
      }

      const toUint8Pixels = (raw: unknown, expectedBytes: number): Uint8Array | null => {
        if (raw instanceof ArrayBuffer && raw.byteLength >= expectedBytes) {
          return new Uint8Array(raw, 0, expectedBytes);
        }
        if (ArrayBuffer.isView(raw) && raw.byteLength >= expectedBytes) {
          return new Uint8Array(raw.buffer, raw.byteOffset, expectedBytes);
        }
        if (Array.isArray(raw) && raw.length >= expectedBytes) {
          return Uint8Array.from(raw.slice(0, expectedBytes));
        }
        return null;
      };

      const uOpen = await listen<RadialOpenPayload>('radial://open', async (event) => {
        const p = event.payload;
        const reqId = ++openReqIdRef.current;

        // Fetch raw binary BGRA backdrop captured right before ShowWindow so frame 0 has no flash.
        // If WebView2 is waking from SW_HIDE and takes >120ms, open immediately and still apply
        // the texture the instant the IPC promise settles so refraction is never silently dropped.
        let nextBackdrop: BackdropTexture | null = null;
        if (p.backdrop) {
          const meta = p.backdrop;
          const expectedBytes = meta.width * meta.height * 4;
          const backdropPromise = invoke<ArrayBuffer | Uint8Array>('get_backdrop', { id: meta.id })
            .then((raw) => {
              const pixels = toUint8Pixels(raw, expectedBytes);
              if (!pixels) return null;
              return {
                id: meta.id,
                width: meta.width,
                height: meta.height,
                format: meta.format,
                pixels,
              } satisfies BackdropTexture;
            })
            .catch((err) => {
              console.warn('[JustShortcut] get_backdrop failed:', err);
              return null;
            });

          const settledEarly = await Promise.race([
            backdropPromise.then((tex) => ({ timedOut: false as const, tex })),
            new Promise<{ timedOut: true; tex: null }>((resolve) =>
              window.setTimeout(() => resolve({ timedOut: true, tex: null }), 120)
            ),
          ]);

          if (cancelled || reqId !== openReqIdRef.current) return;

          if (!settledEarly.timedOut) {
            nextBackdrop = settledEarly.tex;
          } else {
            void backdropPromise.then((lateTex) => {
              if (!cancelled && reqId === openReqIdRef.current && lateTex) {
                setBackdrop(lateTex);
              }
            });
          }
        }

        if (cancelled || reqId !== openReqIdRef.current) return;

        setBackdrop(nextBackdrop);
        setViewMode('radial');
        setFeedback(null);
        setMode(p.mode);
        setConfig((prev) => ({
          ...prev,
          interactionMode: p.mode,
          radius: p.radius,
          innerDeadzone: p.innerDeadzone,
          outerCancelEnabled: p.outerCancelEnabled,
          outerCancelMultiplier: p.outerCancelMultiplier,
          rotationOffsetDeg: p.rotationOffsetDeg,
          glassOpacity: p.glassOpacity,
          glassBlur: p.glassBlur,
          refractionStrength: p.refractionStrength,
          rimIntensity: p.rimIntensity,
          glassTint: p.glassTint,
          slots: p.slots,
        }));
        setExternalQuadrant(null);
        setExternalOutsideCancel(false);
        setCommittedQuadrant(null);
        setOverlayVisible(true);
        setOpenKey((k) => k + 1);
      });

      const uPointer = await listen<RadialPointerPayload>('radial://pointer', (event) => {
        setExternalQuadrant(event.payload.activeQuadrant);
        setExternalOutsideCancel(Boolean(event.payload.outsideCancel));
      });

      const uCommit = await listen<RadialCommitPayload>('radial://commit', (event) => {
        setCommittedQuadrant(event.payload.quadrantId);
      });

      const uQuickNote = await listen<QuickNoteOpenPayload>('overlay://quick-note', (event) => {
        const p = event.payload;
        setConfig((prev) => ({
          ...prev,
          notesFilePath: p.notesFilePath,
          radius: p.radius,
          glassOpacity: p.glassOpacity,
          glassTint: p.glassTint,
        }));
        setFeedback(null);
        setCommittedQuadrant(null);
        setOverlayVisible(true);
        setViewMode('quick-note');
      });

      const uFeedback = await listen<ActionFeedbackPayload>('overlay://feedback', (event) => {
        setFeedback(event.payload);
      });

      const uClose = await listen('radial://close', () => {
        openReqIdRef.current += 1;
        setOverlayVisible(false);
        setBackdrop(null);
        setViewMode('radial');
        setFeedback(null);
        setExternalQuadrant(null);
        setExternalOutsideCancel(false);
        setCommittedQuadrant(null);
      });

      const uConfig = await listen<AppConfig>('config://updated', (event) => {
        setConfig(event.payload);
        setMode(event.payload.interactionMode);
      });

      if (cancelled) {
        uOpen();
        uPointer();
        uCommit();
        uQuickNote();
        uFeedback();
        uClose();
        uConfig();
      } else {
        unlistenFns = [uOpen, uPointer, uCommit, uQuickNote, uFeedback, uClose, uConfig];
      }
    };

    void bindTauri();

    return () => {
      cancelled = true;
      unlistenFns.forEach((fn) => fn());
    };
  }, [isTauri]);

  // Browser preview: track window resize
  useEffect(() => {
    if (isTauri) return;
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isTauri]);

  // Browser preview: optional gentle figure-eight drift so refraction motion is effortless to inspect
  useEffect(() => {
    if (isTauri || !previewDrift) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      setPreviewPan({
        x: Math.sin(t * 0.75) * 115,
        y: Math.sin(t * 1.5) * 48,
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isTauri, previewDrift]);

  // Browser preview: draw high-contrast backdrop canvas & crop exact 1:1 patch under RadialMenu
  useEffect(() => {
    if (isTauri) return;
    const bgCanvas = bgCanvasRef.current;
    if (!bgCanvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = viewport;
    const devW = Math.max(1, Math.round(w * dpr));
    const devH = Math.max(1, Math.round(h * dpr));
    if (bgCanvas.width !== devW || bgCanvas.height !== devH) {
      bgCanvas.width = devW;
      bgCanvas.height = devH;
    }

    const bgCtx = bgCanvas.getContext('2d');
    if (!bgCtx) return;
    renderPreviewScene(bgCtx, previewPreset, w, h, dpr, previewPan.x, previewPan.y);

    const stageSize = getStageSize(config.radius);
    const cropPx = Math.max(1, Math.round(stageSize * dpr));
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

    const sx = ((w - stageSize) / 2) * dpr;
    const sy = ((h - stageSize) / 2) * dpr;
    cropCtx.clearRect(0, 0, cropPx, cropPx);
    cropCtx.drawImage(bgCanvas, sx, sy, cropPx, cropPx, 0, 0, cropPx, cropPx);

    setBackdrop({
      id: ++previewFrameIdRef.current,
      width: cropPx,
      height: cropPx,
      format: 'rgba',
      source: cropCanvas,
    });
  }, [isTauri, viewport, previewPreset, previewPan, config.radius]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingTarget =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        e.preventDefault();
        void handleDismiss();
        return;
      }

      if (isTypingTarget || viewMode !== 'radial' || feedback !== null) {
        return;
      }

      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= 8) {
        const targetSlot = config.slots[num - 1];
        if (targetSlot && targetSlot.actionType !== 'disabled') {
          void handleSelectQuadrant(targetSlot.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDismiss, handleSelectQuadrant, viewMode, feedback, config.slots]);

  if (isTauri) {
    return (
      <main className="relative flex h-screen w-screen items-center justify-center bg-transparent">
        {/* Keep RadialMenu mounted so the WebGL2 context & compiled GLSL shaders stay pre-warmed */}
        <RadialMenu
          openKey={openKey}
          mode={mode}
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
          externalActiveQuadrant={externalQuadrant}
          externalOutsideCancel={externalOutsideCancel}
          committedQuadrant={committedQuadrant}
          backdrop={backdrop}
          visible={overlayVisible && viewMode === 'radial'}
          onSelectQuadrant={handleSelectQuadrant}
          onDismiss={handleDismiss}
        />

        {overlayVisible && viewMode === 'radial' && feedback && (
          <ActionFeedbackPill
            feedback={feedback}
            glassOpacity={config.glassOpacity}
            glassTint={config.glassTint}
          />
        )}

        {overlayVisible && viewMode === 'quick-note' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center">
            <QuickNoteModal
              notesFilePath={config.notesFilePath}
              glassOpacity={config.glassOpacity}
              glassTint={config.glassTint}
              onSave={handleSaveQuickNote}
              onCancel={() => void handleDismiss()}
            />
          </div>
        )}
      </main>
    );
  }

  // Browser preview playground (available via `npm run dev` outside Tauri)
  const onBgPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setPreviewDrift(false);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: previewPan.x,
      origY: previewPan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onBgPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    setPreviewPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const onBgPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <main className="relative flex h-screen w-screen items-center justify-center overflow-hidden">
      <canvas
        ref={bgCanvasRef}
        onPointerDown={onBgPointerDown}
        onPointerMove={onBgPointerMove}
        onPointerUp={onBgPointerUp}
        onPointerCancel={onBgPointerUp}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive high-contrast backdrop canvas"
      />

      <div className="relative z-10 flex items-center justify-center">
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
          externalActiveQuadrant={externalQuadrant}
          externalOutsideCancel={externalOutsideCancel}
          committedQuadrant={committedQuadrant}
          backdrop={backdrop}
          ior={previewIor}
          visible={viewMode === 'radial'}
          forceRenderer={previewRenderer}
          onRendererChange={setActiveRenderer}
          onSelectQuadrant={handleSelectQuadrant}
          onDismiss={handleDismiss}
        />

        {viewMode === 'radial' && feedback && (
          <ActionFeedbackPill
            feedback={feedback}
            glassOpacity={config.glassOpacity}
            glassTint={config.glassTint}
          />
        )}

        {viewMode === 'quick-note' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center">
            <QuickNoteModal
              notesFilePath={config.notesFilePath}
              glassOpacity={config.glassOpacity}
              glassTint={config.glassTint}
              onSave={handleSaveQuickNote}
              onCancel={() => void handleDismiss()}
            />
          </div>
        )}
      </div>

      <div className="absolute bottom-4 z-20 flex max-w-[94vw] flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-white/25 bg-slate-950/85 px-4 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-md">
        <span className="font-semibold text-sky-300">Optical Glass Preview</span>
        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono uppercase text-emerald-300">
          {activeRenderer}
        </span>

        <div className="flex items-center gap-1">
          {(['stickers', 'grid', 'light'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setPreviewPreset(preset);
                setPreviewPan({ x: 0, y: 0 });
              }}
              className={`rounded-lg px-2 py-1 capitalize transition ${
                previewPreset === preset
                  ? 'bg-white/20 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {preset === 'grid' ? 'Dark Grid' : preset === 'light' ? 'Light Doc' : 'Stickers'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 border-l border-white/15 pl-2">
          {(['webgl', 'svg'] as const).map((modeBtn) => (
            <button
              key={modeBtn}
              type="button"
              onClick={() => setPreviewRenderer(modeBtn)}
              className={`rounded-lg px-2 py-1 text-[11px] uppercase transition ${
                activeRenderer === modeBtn
                  ? 'bg-sky-500/80 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {modeBtn}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 border-l border-white/15 pl-2">
          <span>Radius</span>
          <input
            type="range"
            min={96}
            max={172}
            value={config.radius}
            onChange={(e) => setConfig((c) => ({ ...c, radius: Number(e.target.value) }))}
          />
        </label>

        <label className="flex items-center gap-1.5">
          <span>IOR {previewIor.toFixed(2)}</span>
          <input
            type="range"
            min={1.2}
            max={1.55}
            step={0.01}
            value={previewIor}
            onChange={(e) => setPreviewIor(Number(e.target.value))}
          />
        </label>

        <label className="flex items-center gap-1.5">
          <span>Tint</span>
          <input
            type="range"
            min={0.35}
            max={0.95}
            step={0.02}
            value={config.glassOpacity}
            onChange={(e) => setConfig((c) => ({ ...c, glassOpacity: Number(e.target.value) }))}
          />
        </label>

        <button
          type="button"
          onClick={() => setPreviewDrift((d) => !d)}
          className={`rounded-lg px-2.5 py-1 font-medium transition ${
            previewDrift
              ? 'bg-amber-400/90 text-slate-950'
              : 'bg-white/10 text-slate-100 hover:bg-white/20'
          }`}
        >
          {previewDrift ? 'Stop Drift' : 'Auto Drift'}
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('radial');
            setFeedback(null);
            setOpenKey((k) => k + 1);
          }}
          className="rounded-lg bg-sky-500/80 px-2.5 py-1 font-medium text-white hover:bg-sky-400"
        >
          Replay Spring
        </button>

        <span className="max-w-[260px] truncate text-slate-300" title={previewLog}>
          {previewLog}
        </span>
      </div>
    </main>
  );
};

export default App;
