import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  FileSearch,
  FolderOpen,
  FolderSearch,
  Layers,
  Moon,
  MousePointerClick,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Sliders,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { QUADRANT_ICON_OPTIONS, QuadrantIcon } from '../lib/quadrantIcons';
import {
  MAX_SLOTS,
  MIN_SLOTS,
  clampInnerDeadzone,
  getOuterCancelRadius,
} from '../lib/radialGeometry';
import type {
  AppConfig,
  AppTheme,
  InteractionMode,
  RadialSlot,
  SlotActionType,
  TriggerModifier,
  TriggerMouseButton,
} from '../types/shortcut';
import { LivePreviewStage } from './LivePreviewStage';

type SettingsTab = 'trigger' | 'geometry' | 'slots' | 'system';

interface StatusBanner {
  kind: 'success' | 'error' | 'info';
  message: string;
}

const FALLBACK_CONFIG: AppConfig = {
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
  snippetText: 'Thanks! Let me know if you need any adjustments.',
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
      actionValue: 'Thanks! Let me know if you need any adjustments.',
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

const MODIFIER_OPTIONS: Array<{ value: TriggerModifier; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'alt', label: 'Alt' },
  { value: 'ctrl', label: 'Ctrl' },
  { value: 'shift', label: 'Shift' },
  { value: 'alt_shift', label: 'Alt+Shift' },
];

const BUTTON_OPTIONS: Array<{ value: TriggerMouseButton; label: string }> = [
  { value: 'right', label: 'Right' },
  { value: 'middle', label: 'Middle' },
  { value: 'mouse4', label: 'Mouse 4' },
  { value: 'mouse5', label: 'Mouse 5' },
];

const MODE_OPTIONS: Array<{
  value: InteractionMode;
  label: string;
  description: string;
}> = [
  {
    value: 'hold_and_release',
    label: 'Hold & Release',
    description: 'Hold trigger, flick toward slot, release to execute.',
  },
  {
    value: 'toggle',
    label: 'Toggle',
    description: 'Press once to open, click slot or press 1–8 / Esc.',
  },
];

const ROTATION_PRESETS = [0, 30, 45, 90];

const GLASS_PRESETS: Array<{
  name: string;
  tint: string;
  opacity: number;
  blur: number;
  refraction: number;
  rim: number;
}> = [
  { name: 'Obsidian', tint: '#09090b', opacity: 0.84, blur: 6, refraction: 1.0, rim: 1.0 },
  { name: 'Smoked', tint: '#18181b', opacity: 0.68, blur: 10, refraction: 1.1, rim: 0.9 },
  { name: 'Frosted', tint: '#e4e4e7', opacity: 0.56, blur: 16, refraction: 0.85, rim: 1.25 },
  { name: 'Clear', tint: '#111113', opacity: 0.24, blur: 1, refraction: 1.35, rim: 1.3 },
];

const ACTION_TYPES: Array<{
  value: SlotActionType;
  label: string;
  valueLabel: string;
  placeholder: string;
}> = [
  {
    value: 'launch_app',
    label: 'Launch App / File',
    valueLabel: 'Executable or File Path',
    placeholder: 'C:\\Program Files\\...\\app.exe or notepad.exe',
  },
  {
    value: 'open_folder',
    label: 'Open Folder',
    valueLabel: 'Directory Path',
    placeholder: '%USERPROFILE%\\Downloads',
  },
  {
    value: 'open_url',
    label: 'Open URL',
    valueLabel: 'Web Address (auto-prepends https:// if missing)',
    placeholder: 'github.com or https://github.com',
  },
  {
    value: 'run_command',
    label: 'Run Command',
    valueLabel: 'Shell Command (cmd /C)',
    placeholder: 'wt.exe -d %USERPROFILE%',
  },
  {
    value: 'quick_note',
    label: 'Quick Note',
    valueLabel: 'Markdown File Path',
    placeholder: '%USERPROFILE%\\Documents\\JustShortcut\\quick-notes.md',
  },
  {
    value: 'quick_snippet',
    label: 'Quick Snippet',
    valueLabel: 'Clipboard Text',
    placeholder: 'Text copied immediately to clipboard...',
  },
  {
    value: 'quick_timer',
    label: 'Quick Timer',
    valueLabel: 'Duration (minutes, 1–240)',
    placeholder: '25',
  },
  {
    value: 'disabled',
    label: 'Disabled',
    valueLabel: '',
    placeholder: '',
  },
];

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

function cloneConfig(cfg: AppConfig): AppConfig {
  return {
    ...cfg,
    slots: cfg.slots.map((s) => ({ ...s })),
  };
}

function formatTriggerSummary(mod: TriggerModifier, btn: TriggerMouseButton): string {
  const m = MODIFIER_OPTIONS.find((o) => o.value === mod)?.label ?? 'Alt';
  const b = BUTTON_OPTIONS.find((o) => o.value === btn)?.label ?? 'Right';
  return mod === 'none' ? `${b} Click` : `${m} + ${b} Click`;
}

function nextUniqueSlotId(slots: RadialSlot[]): string {
  const existing = new Set(slots.map((s) => s.id));
  for (let i = 1; i <= 64; i++) {
    const candidate = `slot-${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `slot-${Date.now()}`;
}

function extractFileStem(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  return last.replace(/\.[^.]+$/, '') || last;
}

/** Monochrome periodic-table "Js" tile matching assets/app-icon.svg */
const BrandTile: React.FC = () => (
  <div
    className="flex h-9 w-9 shrink-0 flex-col justify-between rounded-[7px] border px-1 py-0.5"
    style={{
      backgroundColor: 'var(--s-accent-bg)',
      color: 'var(--s-accent-fg)',
      borderColor: 'var(--s-border-strong)',
    }}
    aria-hidden="true"
  >
    <div className="tabular-nums flex items-center justify-between text-[6px] font-medium leading-none">
      <span>32</span>
      <span>2,35</span>
    </div>
    <div className="-my-1 text-center text-[15px] font-bold leading-none tracking-tight">Js</div>
    <div className="text-center text-[4.5px] font-medium leading-none">JustShortcut</div>
  </div>
);

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const MonoSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-[4px] border transition"
    style={{
      borderColor: checked ? 'var(--s-accent-bg)' : 'var(--s-border-strong)',
      backgroundColor: checked ? 'var(--s-accent-bg)' : 'var(--s-input-bg)',
    }}
  >
    <span
      className="inline-block h-3.5 w-3.5 rounded-[2px] transition-transform"
      style={{
        backgroundColor: checked ? 'var(--s-accent-fg)' : 'var(--s-text-2)',
        transform: checked ? 'translateX(17px)' : 'translateX(2px)',
      }}
    />
  </button>
);

export const SettingsWindow: React.FC = () => {
  const isTauri = isTauriRuntime();

  const [activeTab, setActiveTab] = useState<SettingsTab>('trigger');
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [savedConfig, setSavedConfig] = useState<AppConfig>(FALLBACK_CONFIG);
  const [draft, setDraft] = useState<AppConfig>(FALLBACK_CONFIG);
  const [configPath, setConfigPath] = useState<string>('%APPDATA%\\JustShortcut\\config.json');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [browsing, setBrowsing] = useState<boolean>(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [status, setStatus] = useState<StatusBanner | null>(null);

  const dirtyRef = useRef<boolean>(false);
  const statusTimerRef = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedConfig),
    [draft, savedConfig]
  );

  useEffect(() => {
    dirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    document.documentElement.dataset.theme = draft.theme;
  }, [draft.theme]);

  // Keep selected slot index inside bounds whenever slots are added/removed
  useEffect(() => {
    if (activeSlotIdx >= draft.slots.length) {
      setActiveSlotIdx(Math.max(0, draft.slots.length - 1));
    }
  }, [activeSlotIdx, draft.slots.length]);

  const showStatus = useCallback((next: StatusBanner, autoClearMs = 3400) => {
    setStatus(next);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    if (autoClearMs > 0) {
      statusTimerRef.current = window.setTimeout(() => {
        setStatus(null);
        statusTimerRef.current = null;
      }, autoClearMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  // Load initial config and subscribe to live backend updates
  useEffect(() => {
    if (!isTauri) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let unlisten: (() => void) | null = null;

    const init = async () => {
      try {
        const [{ invoke }, { listen }] = await Promise.all([
          import('@tauri-apps/api/core'),
          import('@tauri-apps/api/event'),
        ]);

        const [cfg, path] = await Promise.all([
          invoke<AppConfig>('get_config'),
          invoke<string>('get_config_path'),
        ]);

        if (!cancelled) {
          setSavedConfig(cloneConfig(cfg));
          setDraft(cloneConfig(cfg));
          setConfigPath(path);
          document.documentElement.dataset.theme = cfg.theme;
          setLoading(false);
        }

        const stop = await listen<AppConfig>('config://updated', (event) => {
          if (cancelled) return;
          const updated = cloneConfig(event.payload);
          setSavedConfig(updated);
          if (!dirtyRef.current) {
            setDraft(cloneConfig(updated));
          }
        });

        if (cancelled) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          showStatus({ kind: 'error', message: `Failed to load configuration: ${String(err)}` }, 0);
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [isTauri, showStatus]);

  const handleThemeToggle = useCallback(
    async (nextTheme: AppTheme) => {
      setConfirmReset(false);
      setDraft((prev) => ({ ...prev, theme: nextTheme }));
      document.documentElement.dataset.theme = nextTheme;
      if (isTauri) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('set_settings_window_theme', { theme: nextTheme });
        } catch {
          // Non-fatal titlebar sync
        }
      }
    },
    [isTauri]
  );

  const handleSave = useCallback(async () => {
    if (saving) return;

    if (!isHexColor(draft.glassTint)) {
      showStatus({ kind: 'error', message: 'Glass Tint must be a valid hex color (#RRGGBB).' });
      return;
    }

    setSaving(true);
    setConfirmReset(false);
    try {
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        const persisted = await invoke<AppConfig>('update_config', { newConfig: draft });
        setSavedConfig(cloneConfig(persisted));
        setDraft(cloneConfig(persisted));
      } else {
        setSavedConfig(cloneConfig(draft));
      }
      showStatus({ kind: 'success', message: 'Saved and applied.' });
    } catch (err) {
      showStatus({ kind: 'error', message: `Failed to save: ${String(err)}` }, 0);
    } finally {
      setSaving(false);
    }
  }, [draft, isTauri, saving, showStatus]);

  const handleReset = useCallback(async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }

    setSaving(true);
    setConfirmReset(false);
    try {
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        const restored = await invoke<AppConfig>('reset_config');
        setSavedConfig(cloneConfig(restored));
        setDraft(cloneConfig(restored));
      } else {
        setSavedConfig(cloneConfig(FALLBACK_CONFIG));
        setDraft(cloneConfig(FALLBACK_CONFIG));
      }
      setActiveSlotIdx(0);
      showStatus({ kind: 'info', message: 'Restored default configuration.' });
    } catch (err) {
      showStatus({ kind: 'error', message: `Failed to reset: ${String(err)}` }, 0);
    } finally {
      setSaving(false);
    }
  }, [confirmReset, isTauri, showStatus]);

  const handleTestLiveOverlay = useCallback(async () => {
    if (!isTauri) {
      showStatus({ kind: 'info', message: 'Live Win32 overlay is only available inside the Tauri app.' });
      return;
    }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('preview_radial_menu', { overrideConfig: draft });
    } catch (err) {
      showStatus({ kind: 'error', message: `Failed to open overlay: ${String(err)}` });
    }
  }, [draft, isTauri, showStatus]);

  const handleOpenConfigFolder = useCallback(async () => {
    if (!isTauri) {
      showStatus({ kind: 'info', message: `Path: ${configPath}` });
      return;
    }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_config_folder');
    } catch (err) {
      showStatus({ kind: 'error', message: `Failed to open folder: ${String(err)}` });
    }
  }, [configPath, isTauri, showStatus]);

  const handleExportJson = useCallback(async () => {
    try {
      let jsonStr: string;
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        jsonStr = await invoke<string>('export_config_json');
      } else {
        jsonStr = JSON.stringify(draft, null, 2);
      }

      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'just-shortcut-config.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showStatus({ kind: 'success', message: 'Exported just-shortcut-config.json.' });
    } catch (err) {
      showStatus({ kind: 'error', message: `Export failed: ${String(err)}` });
    }
  }, [draft, isTauri, showStatus]);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      try {
        const rawText = await file.text();
        if (isTauri) {
          const { invoke } = await import('@tauri-apps/api/core');
          const imported = await invoke<AppConfig>('import_config_json', { rawJson: rawText });
          setSavedConfig(cloneConfig(imported));
          setDraft(cloneConfig(imported));
        } else {
          const parsed = JSON.parse(rawText) as AppConfig;
          setSavedConfig(cloneConfig(parsed));
          setDraft(cloneConfig(parsed));
        }
        setActiveSlotIdx(0);
        showStatus({ kind: 'success', message: `Imported ${file.name}.` });
      } catch (err) {
        showStatus({ kind: 'error', message: `Import failed: ${String(err)}` }, 0);
      }
    },
    [isTauri, showStatus]
  );

  // Ctrl+S save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty && !saving) {
          void handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, isDirty, saving]);

  const updateSlot = useCallback((index: number, patch: Partial<RadialSlot>) => {
    setConfirmReset(false);
    setDraft((prev) => ({
      ...prev,
      slots: prev.slots.map((s, idx) => (idx === index ? { ...s, ...patch } : s)),
    }));
  }, []);

  const handleAddSlot = useCallback(() => {
    setConfirmReset(false);
    setDraft((prev) => {
      if (prev.slots.length >= MAX_SLOTS) return prev;
      const nextNum = prev.slots.length + 1;
      const newSlot: RadialSlot = {
        id: nextUniqueSlotId(prev.slots),
        label: `Slot ${nextNum}`,
        subtitle: 'Custom action',
        icon: 'zap',
        accentColor: '#fafafa',
        actionType: 'launch_app',
        actionValue: '',
        actionArgs: '',
      };
      const nextSlots = [...prev.slots, newSlot];
      setActiveSlotIdx(nextSlots.length - 1);
      return { ...prev, slots: nextSlots };
    });
  }, []);

  const handleDeleteSlot = useCallback((index: number) => {
    setConfirmReset(false);
    setDraft((prev) => {
      if (prev.slots.length <= MIN_SLOTS) return prev;
      const nextSlots = prev.slots.filter((_, i) => i !== index);
      setActiveSlotIdx((curr) => {
        if (curr >= nextSlots.length) return nextSlots.length - 1;
        if (curr > index) return curr - 1;
        return curr;
      });
      return { ...prev, slots: nextSlots };
    });
  }, []);

  const handleMoveSlot = useCallback((index: number, delta: -1 | 1) => {
    setConfirmReset(false);
    setDraft((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.slots.length) return prev;
      const nextSlots = [...prev.slots];
      const [moved] = nextSlots.splice(index, 1);
      nextSlots.splice(target, 0, moved);
      setActiveSlotIdx(target);
      return { ...prev, slots: nextSlots };
    });
  }, []);

  const handleBrowseNative = useCallback(
    async (kind: 'file' | 'folder', slotIndex: number) => {
      if (!isTauri) {
        showStatus({
          kind: 'info',
          message: 'Native file dialog is only available inside the Tauri app.',
        });
        return;
      }
      if (browsing) return;
      setBrowsing(true);
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const cmd = kind === 'folder' ? 'browse_folder' : 'browse_file';
        const picked = await invoke<string | null>(cmd);
        if (picked) {
          setDraft((prev) => {
            const slot = prev.slots[slotIndex];
            if (!slot) return prev;
            const stem = extractFileStem(picked);
            const autoLabel =
              slot.label.startsWith('Slot ') || slot.label === 'Action' ? stem : slot.label;
            const nextSlots = prev.slots.map((s, idx) =>
              idx === slotIndex
                ? {
                    ...s,
                    actionValue: picked,
                    label: autoLabel || s.label,
                  }
                : s
            );
            return { ...prev, slots: nextSlots };
          });
        }
      } catch (err) {
        showStatus({ kind: 'error', message: `Dialog failed: ${String(err)}` });
      } finally {
        setBrowsing(false);
      }
    },
    [browsing, isTauri, showStatus]
  );

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'trigger', label: 'Trigger', icon: MousePointerClick },
    { id: 'geometry', label: 'Geometry & Glass', icon: Sliders },
    { id: 'slots', label: 'Slots', icon: Layers },
    { id: 'system', label: 'System', icon: Settings2 },
  ];

  const safeSlotIdx = Math.min(activeSlotIdx, Math.max(0, draft.slots.length - 1));
  const currentSlot = draft.slots[safeSlotIdx] ?? draft.slots[0];
  const currentActionMeta =
    ACTION_TYPES.find((a) => a.value === currentSlot?.actionType) ?? ACTION_TYPES[0];
  const clampedDeadzone = clampInnerDeadzone(draft.innerDeadzone, draft.radius);
  const outerCancelPx = getOuterCancelRadius(draft.radius, draft.outerCancelMultiplier);
  const sliceAngleDeg = 360 / Math.max(MIN_SLOTS, draft.slots.length);

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      style={{ backgroundColor: 'var(--s-bg)', color: 'var(--s-text)' }}
    >
      {/* Column 1: Thin Monochrome Navigation Sidebar */}
      <aside
        className="flex w-[188px] shrink-0 flex-col border-r px-3 py-4"
        style={{
          borderColor: 'var(--s-border)',
          backgroundColor: 'var(--s-surface)',
        }}
      >
        <div className="mb-4 flex items-center gap-2.5 px-1">
          <BrandTile />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold leading-tight tracking-tight">
              Just Shortcut
            </div>
            <div
              className="tabular-nums mt-0.5 font-mono text-[10px]"
              style={{ color: 'var(--s-text-3)' }}
            >
              v0.2.0
            </div>
          </div>
        </div>

        {/* Dark / Light Theme Switcher */}
        <div
          className="mb-4 grid grid-cols-2 rounded-[6px] border p-0.5"
          style={{
            borderColor: 'var(--s-border)',
            backgroundColor: 'var(--s-bg)',
          }}
        >
          {(['dark', 'light'] as const).map((t) => {
            const active = draft.theme === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => void handleThemeToggle(t)}
                className="flex items-center justify-center gap-1.5 rounded-[4px] py-1 text-[11px] font-medium capitalize transition"
                style={
                  active
                    ? { backgroundColor: 'var(--s-accent-bg)', color: 'var(--s-accent-fg)' }
                    : { color: 'var(--s-text-2)' }
                }
              >
                {t === 'dark' ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
                {t}
              </button>
            );
          })}
        </div>

        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Settings Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-[12px] font-medium transition"
                style={
                  active
                    ? { backgroundColor: 'var(--s-accent-bg)', color: 'var(--s-accent-fg)' }
                    : { color: 'var(--s-text-2)' }
                }
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'slots' && (
                  <span className="tabular-nums font-mono text-[10px] opacity-75">
                    {draft.slots.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div
          className="mt-3 space-y-1.5 border-t pt-3 font-mono text-[10px]"
          style={{ borderColor: 'var(--s-border)', color: 'var(--s-text-3)' }}
        >
          <div>
            <div>TRIGGER</div>
            <div className="mt-0.5 truncate" style={{ color: 'var(--s-text)' }}>
              {formatTriggerSummary(draft.triggerModifier, draft.triggerMouseButton)}
            </div>
          </div>
          <div className="tabular-nums flex items-center justify-between">
            <span>LAYOUT</span>
            <span style={{ color: 'var(--s-text)' }}>
              {draft.slots.length}× · {Math.round(draft.rotationOffsetDeg)}°
            </span>
          </div>
        </div>
      </aside>

      {/* Column 2: Scrollable Control Panel + Sticky Action Footer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="settings-scroll flex-1 overflow-y-auto px-6 py-5">
          {loading ? (
            <div
              className="flex h-full items-center justify-center font-mono text-xs"
              style={{ color: 'var(--s-text-3)' }}
            >
              LOADING CONFIGURATION...
            </div>
          ) : (
            <div className="mx-auto max-w-[540px] space-y-6 pb-4">
              {/* TAB 1: TRIGGER */}
              {activeTab === 'trigger' && (
                <>
                  <header className="border-b pb-3" style={{ borderColor: 'var(--s-border)' }}>
                    <h2 className="text-[15px] font-semibold tracking-tight">Trigger & Input</h2>
                    <p className="mt-0.5 text-[12px]" style={{ color: 'var(--s-text-2)' }}>
                      Combine any keyboard modifier with a mouse button for the global Win32 hook.
                    </p>
                  </header>

                  <section className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium">Modifier Key</label>
                      <span className="font-mono text-[11px]" style={{ color: 'var(--s-text-2)' }}>
                        {formatTriggerSummary(draft.triggerModifier, draft.triggerMouseButton)}
                      </span>
                    </div>
                    <div
                      className="grid grid-cols-5 gap-1 rounded-[6px] border p-1"
                      style={{
                        borderColor: 'var(--s-border)',
                        backgroundColor: 'var(--s-surface)',
                      }}
                    >
                      {MODIFIER_OPTIONS.map((opt) => {
                        const active = draft.triggerModifier === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setConfirmReset(false);
                              setDraft((p) => ({ ...p, triggerModifier: opt.value }));
                            }}
                            className="rounded-[4px] py-1.5 text-[11px] font-medium transition"
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--s-accent-bg)',
                                    color: 'var(--s-accent-fg)',
                                  }
                                : { color: 'var(--s-text-2)' }
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <label className="block text-[12px] font-medium">Mouse Button</label>
                    <div
                      className="grid grid-cols-4 gap-1 rounded-[6px] border p-1"
                      style={{
                        borderColor: 'var(--s-border)',
                        backgroundColor: 'var(--s-surface)',
                      }}
                    >
                      {BUTTON_OPTIONS.map((opt) => {
                        const active = draft.triggerMouseButton === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setConfirmReset(false);
                              setDraft((p) => ({ ...p, triggerMouseButton: opt.value }));
                            }}
                            className="rounded-[4px] py-1.5 text-[11px] font-medium transition"
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--s-accent-bg)',
                                    color: 'var(--s-accent-fg)',
                                  }
                                : { color: 'var(--s-text-2)' }
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {draft.triggerModifier === 'none' && draft.triggerMouseButton === 'right' && (
                      <p className="text-[11px]" style={{ color: 'var(--s-danger)' }}>
                        Warning: Right Click without a modifier intercepts normal context menus.
                      </p>
                    )}
                  </section>

                  <section
                    className="space-y-2.5 border-t pt-5"
                    style={{ borderColor: 'var(--s-border)' }}
                  >
                    <label className="block text-[12px] font-medium">Interaction Mode</label>
                    <div className="grid grid-cols-2 gap-2.5">
                      {MODE_OPTIONS.map((opt) => {
                        const active = draft.interactionMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setConfirmReset(false);
                              setDraft((p) => ({ ...p, interactionMode: opt.value }));
                            }}
                            className="rounded-[6px] border p-3 text-left transition"
                            style={{
                              borderColor: active ? 'var(--s-accent-bg)' : 'var(--s-border)',
                              backgroundColor: active ? 'var(--s-elevated)' : 'var(--s-surface)',
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[12px] font-semibold">{opt.label}</span>
                              {active && <Check className="h-3.5 w-3.5" />}
                            </div>
                            <p
                              className="mt-1 text-[11px] leading-relaxed"
                              style={{ color: 'var(--s-text-2)' }}
                            >
                              {opt.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}

              {/* TAB 2: GEOMETRY & OPTICAL GLASS */}
              {activeTab === 'geometry' && (
                <>
                  <header className="border-b pb-3" style={{ borderColor: 'var(--s-border)' }}>
                    <h2 className="text-[15px] font-semibold tracking-tight">
                      Geometry & Optical Glass
                    </h2>
                    <p className="mt-0.5 text-[12px]" style={{ color: 'var(--s-text-2)' }}>
                      Fine-tune radial dimensions, rotation angle, cancel boundaries, and GLSL
                      optics.
                    </p>
                  </header>

                  {/* Geometry Group */}
                  <section className="space-y-4">
                    <div
                      className="text-[10px] font-semibold uppercase tracking-[0.08em]"
                      style={{ color: 'var(--s-text-3)' }}
                    >
                      Radial Geometry & Rotation
                    </div>

                    {/* Rotation Angle (0°–360° + quick presets) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <label htmlFor="s-rotation" className="font-medium">
                          Rotation Angle
                        </label>
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center gap-1">
                            {ROTATION_PRESETS.map((deg) => {
                              const active = Math.round(draft.rotationOffsetDeg) === deg;
                              return (
                                <button
                                  key={deg}
                                  type="button"
                                  onClick={() => {
                                    setConfirmReset(false);
                                    setDraft((p) => ({ ...p, rotationOffsetDeg: deg }));
                                  }}
                                  className="tabular-nums rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] transition"
                                  style={
                                    active
                                      ? {
                                          borderColor: 'var(--s-accent-bg)',
                                          backgroundColor: 'var(--s-accent-bg)',
                                          color: 'var(--s-accent-fg)',
                                        }
                                      : {
                                          borderColor: 'var(--s-border)',
                                          backgroundColor: 'var(--s-surface)',
                                          color: 'var(--s-text-2)',
                                        }
                                  }
                                >
                                  {deg}°
                                </button>
                              );
                            })}
                          </div>
                          <span className="tabular-nums w-9 text-right font-mono text-[11px]">
                            {Math.round(draft.rotationOffsetDeg)}°
                          </span>
                        </div>
                      </div>
                      <input
                        id="s-rotation"
                        type="range"
                        min={0}
                        max={360}
                        step={1}
                        value={draft.rotationOffsetDeg}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({ ...p, rotationOffsetDeg: Number(e.target.value) }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    {/* Radius */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-radius" className="font-medium">
                          Outer Radius
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {Math.round(draft.radius)} px
                        </span>
                      </div>
                      <input
                        id="s-radius"
                        type="range"
                        min={80}
                        max={220}
                        step={2}
                        value={draft.radius}
                        onChange={(e) => {
                          setConfirmReset(false);
                          const nextR = Number(e.target.value);
                          setDraft((p) => ({
                            ...p,
                            radius: nextR,
                            innerDeadzone: clampInnerDeadzone(p.innerDeadzone, nextR),
                          }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    {/* Inner Deadzone */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-deadzone" className="font-medium">
                          Inner Deadzone
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {Math.round(clampedDeadzone)} px
                        </span>
                      </div>
                      <input
                        id="s-deadzone"
                        type="range"
                        min={16}
                        max={Math.min(64, Math.floor(draft.radius * 0.65))}
                        step={1}
                        value={clampedDeadzone}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({ ...p, innerDeadzone: Number(e.target.value) }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    {/* Outer Cancel Enabled + Multiplier */}
                    <div
                      className="space-y-3 rounded-[6px] border p-3"
                      style={{
                        borderColor: 'var(--s-border)',
                        backgroundColor: 'var(--s-surface)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[12px] font-medium">Outer Cancel Radius</div>
                          <div className="text-[11px]" style={{ color: 'var(--s-text-2)' }}>
                            Cancel action automatically if cursor pulls past outer threshold.
                          </div>
                        </div>
                        <MonoSwitch
                          checked={draft.outerCancelEnabled}
                          onChange={(checked) => {
                            setConfirmReset(false);
                            setDraft((p) => ({ ...p, outerCancelEnabled: checked }));
                          }}
                          ariaLabel="Toggle Outer Cancel Radius"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="s-cancel-mult" style={{ color: 'var(--s-text-2)' }}>
                            Boundary Multiplier
                          </label>
                          <span className="tabular-nums font-mono">
                            {draft.outerCancelMultiplier.toFixed(2)}× ({Math.round(outerCancelPx)}{' '}
                            px)
                          </span>
                        </div>
                        <input
                          id="s-cancel-mult"
                          type="range"
                          min={1.15}
                          max={2.0}
                          step={0.05}
                          disabled={!draft.outerCancelEnabled}
                          value={draft.outerCancelMultiplier}
                          onChange={(e) => {
                            setConfirmReset(false);
                            setDraft((p) => ({
                              ...p,
                              outerCancelMultiplier: Number(e.target.value),
                            }));
                          }}
                          className="mono-range w-full"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Optical Glass Group */}
                  <section
                    className="space-y-4 border-t pt-5"
                    style={{ borderColor: 'var(--s-border)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className="text-[10px] font-semibold uppercase tracking-[0.08em]"
                        style={{ color: 'var(--s-text-3)' }}
                      >
                        Optical Liquid Glass
                      </span>
                      <div className="flex items-center gap-1">
                        {GLASS_PRESETS.map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            onClick={() => {
                              setConfirmReset(false);
                              setDraft((p) => ({
                                ...p,
                                glassTint: preset.tint,
                                glassOpacity: preset.opacity,
                                glassBlur: preset.blur,
                                refractionStrength: preset.refraction,
                                rimIntensity: preset.rim,
                              }));
                            }}
                            className="rounded-[4px] border px-2 py-0.5 text-[10px] font-medium transition hover:opacity-80"
                            style={{
                              borderColor: 'var(--s-border)',
                              backgroundColor: 'var(--s-surface)',
                              color: 'var(--s-text-2)',
                            }}
                          >
                            {preset.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-opacity" className="font-medium">
                          Glass Opacity
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {Math.round(draft.glassOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        id="s-opacity"
                        type="range"
                        min={0.15}
                        max={0.95}
                        step={0.01}
                        value={draft.glassOpacity}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({ ...p, glassOpacity: Number(e.target.value) }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-blur" className="font-medium">
                          Backdrop Blur
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {draft.glassBlur.toFixed(1)} px
                        </span>
                      </div>
                      <input
                        id="s-blur"
                        type="range"
                        min={0}
                        max={24}
                        step={0.5}
                        value={draft.glassBlur}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({ ...p, glassBlur: Number(e.target.value) }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-refraction" className="font-medium">
                          Refraction Strength
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {draft.refractionStrength.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        id="s-refraction"
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={draft.refractionStrength}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({
                            ...p,
                            refractionStrength: Number(e.target.value),
                          }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <label htmlFor="s-rim" className="font-medium">
                          Rim Specular Intensity
                        </label>
                        <span className="tabular-nums font-mono text-[11px]">
                          {draft.rimIntensity.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        id="s-rim"
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={draft.rimIntensity}
                        onChange={(e) => {
                          setConfirmReset(false);
                          setDraft((p) => ({ ...p, rimIntensity: Number(e.target.value) }));
                        }}
                        className="mono-range w-full"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div>
                        <label htmlFor="s-tint-hex" className="text-[12px] font-medium">
                          Surface Tint
                        </label>
                        <div className="text-[11px]" style={{ color: 'var(--s-text-2)' }}>
                          Custom hex base blended through the optical lens.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label="Pick glass tint"
                          value={isHexColor(draft.glassTint) ? draft.glassTint : '#111113'}
                          onChange={(e) => {
                            setConfirmReset(false);
                            setDraft((p) => ({ ...p, glassTint: e.target.value }));
                          }}
                          className="h-7 w-7 cursor-pointer rounded-[4px] border bg-transparent p-0.5"
                          style={{ borderColor: 'var(--s-border-strong)' }}
                        />
                        <input
                          id="s-tint-hex"
                          type="text"
                          value={draft.glassTint}
                          maxLength={7}
                          spellCheck={false}
                          onChange={(e) => {
                            setConfirmReset(false);
                            setDraft((p) => ({ ...p, glassTint: e.target.value }));
                          }}
                          className="tabular-nums w-24 rounded-[5px] border px-2 py-1 font-mono text-[11px] outline-none"
                          style={{
                            borderColor: 'var(--s-border-strong)',
                            backgroundColor: 'var(--s-input-bg)',
                            color: 'var(--s-text)',
                          }}
                        />
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* TAB 3: DYNAMIC SLOTS (2–8) & SHORTCUT BUILDER */}
              {activeTab === 'slots' && currentSlot && (
                <>
                  <header
                    className="flex items-end justify-between gap-3 border-b pb-3"
                    style={{ borderColor: 'var(--s-border)' }}
                  >
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-tight">
                        Dynamic Radial Slots ({draft.slots.length} / {MAX_SLOTS})
                      </h2>
                      <p className="mt-0.5 text-[12px]" style={{ color: 'var(--s-text-2)' }}>
                        Add, delete, or reorder clockwise slices ({MIN_SLOTS}–{MAX_SLOTS} slots ·{' '}
                        <span className="tabular-nums font-mono">
                          {sliceAngleDeg.toFixed(0)}°
                        </span>{' '}
                        per slice).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={draft.slots.length >= MAX_SLOTS}
                      onClick={handleAddSlot}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-35"
                      style={{
                        backgroundColor: 'var(--s-accent-bg)',
                        color: 'var(--s-accent-fg)',
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Slot
                    </button>
                  </header>

                  {/* Clockwise Slot List with Move Up / Move Down / Delete */}
                  <section
                    className="divide-y rounded-[6px] border"
                    style={{
                      borderColor: 'var(--s-border)',
                      backgroundColor: 'var(--s-surface)',
                    }}
                  >
                    {draft.slots.map((slot, idx) => {
                      const active = idx === safeSlotIdx;
                      const centerDeg = Math.round(
                        (draft.rotationOffsetDeg + idx * sliceAngleDeg) % 360
                      );
                      const typeLabel =
                        ACTION_TYPES.find((a) => a.value === slot.actionType)?.label ??
                        slot.actionType;
                      return (
                        <div
                          key={slot.id}
                          onClick={() => setActiveSlotIdx(idx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setActiveSlotIdx(idx);
                            }
                          }}
                          className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 transition"
                          style={{
                            borderColor: 'var(--s-border)',
                            backgroundColor: active ? 'var(--s-elevated)' : 'transparent',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] font-mono text-[10px] font-semibold"
                              style={
                                active
                                  ? {
                                      backgroundColor: 'var(--s-accent-bg)',
                                      color: 'var(--s-accent-fg)',
                                    }
                                  : {
                                      backgroundColor: 'var(--s-input-bg)',
                                      color: 'var(--s-text-2)',
                                      border: '1px solid var(--s-border)',
                                    }
                              }
                            >
                              {idx + 1}
                            </span>
                            <QuadrantIcon
                              name={slot.actionType === 'disabled' ? 'ban' : slot.icon}
                              size={14}
                              strokeWidth={1.9}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-[12px] font-medium leading-tight">
                                {slot.label}
                              </div>
                              <div
                                className="truncate text-[10px]"
                                style={{ color: 'var(--s-text-3)' }}
                              >
                                {typeLabel}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span
                              className="tabular-nums mr-1.5 font-mono text-[10px]"
                              style={{ color: 'var(--s-text-3)' }}
                            >
                              {centerDeg}°
                            </span>
                            <button
                              type="button"
                              title="Move Up (Counter-Clockwise)"
                              disabled={idx === 0}
                              onClick={() => handleMoveSlot(idx, -1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border transition disabled:opacity-25"
                              style={{
                                borderColor: 'var(--s-border)',
                                color: 'var(--s-text-2)',
                              }}
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Move Down (Clockwise)"
                              disabled={idx === draft.slots.length - 1}
                              onClick={() => handleMoveSlot(idx, 1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border transition disabled:opacity-25"
                              style={{
                                borderColor: 'var(--s-border)',
                                color: 'var(--s-text-2)',
                              }}
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title={
                                draft.slots.length <= MIN_SLOTS
                                  ? `Minimum ${MIN_SLOTS} slots required`
                                  : 'Delete Slot'
                              }
                              disabled={draft.slots.length <= MIN_SLOTS}
                              onClick={() => handleDeleteSlot(idx)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border transition disabled:opacity-25"
                              style={{
                                borderColor: 'var(--s-border)',
                                color: 'var(--s-danger)',
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </section>

                  {/* Selected Slot Shortcut Builder */}
                  <section
                    className="space-y-4 rounded-[6px] border p-4"
                    style={{
                      borderColor: 'var(--s-border)',
                      backgroundColor: 'var(--s-surface)',
                    }}
                  >
                    <div
                      className="flex items-center justify-between border-b pb-3"
                      style={{ borderColor: 'var(--s-border)' }}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className="flex h-8 w-8 items-center justify-center rounded-[5px] border"
                          style={{
                            borderColor: 'var(--s-border-strong)',
                            backgroundColor: 'var(--s-elevated)',
                          }}
                        >
                          <QuadrantIcon
                            name={currentSlot.actionType === 'disabled' ? 'ban' : currentSlot.icon}
                            size={16}
                          />
                        </div>
                        <div>
                          <div className="text-[12px] font-semibold">
                            Slot #{safeSlotIdx + 1} · {currentSlot.label}
                          </div>
                          <div
                            className="tabular-nums font-mono text-[10px]"
                            style={{ color: 'var(--s-text-3)' }}
                          >
                            Key {safeSlotIdx + 1} · Center{' '}
                            {Math.round(
                              (draft.rotationOffsetDeg + safeSlotIdx * sliceAngleDeg) % 360
                            )}
                            °
                          </div>
                        </div>
                      </div>

                      <select
                        aria-label="Action Type"
                        value={currentSlot.actionType}
                        onChange={(e) => {
                          const nextType = e.target.value as SlotActionType;
                          const suggestedIcon =
                            nextType === 'disabled'
                              ? 'ban'
                              : nextType === 'open_folder'
                                ? 'folder'
                                : nextType === 'open_url'
                                  ? 'globe'
                                  : nextType === 'run_command'
                                    ? 'terminal'
                                    : nextType === 'launch_app'
                                      ? 'rocket'
                                      : nextType === 'quick_note'
                                        ? 'notebook-pen'
                                        : nextType === 'quick_snippet'
                                          ? 'clipboard'
                                          : 'timer';
                          updateSlot(safeSlotIdx, {
                            actionType: nextType,
                            icon: suggestedIcon,
                          });
                        }}
                        className="rounded-[5px] border px-2.5 py-1.5 text-[11px] font-medium outline-none"
                        style={{
                          borderColor: 'var(--s-border-strong)',
                          backgroundColor: 'var(--s-input-bg)',
                          color: 'var(--s-text)',
                        }}
                      >
                        {ACTION_TYPES.map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Label & Subtitle */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          className="block text-[11px] font-medium"
                          style={{ color: 'var(--s-text-2)' }}
                        >
                          Label
                        </label>
                        <input
                          type="text"
                          value={currentSlot.label}
                          onChange={(e) => updateSlot(safeSlotIdx, { label: e.target.value })}
                          className="w-full rounded-[5px] border px-2.5 py-1.5 text-[12px] outline-none"
                          style={{
                            borderColor: 'var(--s-border-strong)',
                            backgroundColor: 'var(--s-input-bg)',
                            color: 'var(--s-text)',
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          className="block text-[11px] font-medium"
                          style={{ color: 'var(--s-text-2)' }}
                        >
                          Subtitle
                        </label>
                        <input
                          type="text"
                          value={currentSlot.subtitle}
                          onChange={(e) => updateSlot(safeSlotIdx, { subtitle: e.target.value })}
                          className="w-full rounded-[5px] border px-2.5 py-1.5 text-[12px] outline-none"
                          style={{
                            borderColor: 'var(--s-border-strong)',
                            backgroundColor: 'var(--s-input-bg)',
                            color: 'var(--s-text)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Action Value + Native Browse Buttons */}
                    {currentSlot.actionType !== 'disabled' && (
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              className="block text-[11px] font-medium"
                              style={{ color: 'var(--s-text-2)' }}
                            >
                              {currentActionMeta.valueLabel}
                            </label>

                            {(currentSlot.actionType === 'launch_app' ||
                              currentSlot.actionType === 'quick_note') && (
                              <button
                                type="button"
                                disabled={browsing}
                                onClick={() => void handleBrowseNative('file', safeSlotIdx)}
                                className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[10px] font-medium transition hover:opacity-80 disabled:opacity-40"
                                style={{
                                  borderColor: 'var(--s-border-strong)',
                                  backgroundColor: 'var(--s-elevated)',
                                  color: 'var(--s-text)',
                                }}
                              >
                                <FileSearch className="h-3 w-3" />
                                Browse App / File...
                              </button>
                            )}

                            {currentSlot.actionType === 'open_folder' && (
                              <button
                                type="button"
                                disabled={browsing}
                                onClick={() => void handleBrowseNative('folder', safeSlotIdx)}
                                className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[10px] font-medium transition hover:opacity-80 disabled:opacity-40"
                                style={{
                                  borderColor: 'var(--s-border-strong)',
                                  backgroundColor: 'var(--s-elevated)',
                                  color: 'var(--s-text)',
                                }}
                              >
                                <FolderSearch className="h-3 w-3" />
                                Browse Folder...
                              </button>
                            )}
                          </div>

                          {currentSlot.actionType === 'quick_snippet' ? (
                            <textarea
                              rows={3}
                              value={currentSlot.actionValue}
                              placeholder={currentActionMeta.placeholder}
                              onChange={(e) =>
                                updateSlot(safeSlotIdx, { actionValue: e.target.value })
                              }
                              className="w-full resize-none rounded-[5px] border px-2.5 py-1.5 text-[12px] leading-relaxed outline-none"
                              style={{
                                borderColor: 'var(--s-border-strong)',
                                backgroundColor: 'var(--s-input-bg)',
                                color: 'var(--s-text)',
                              }}
                            />
                          ) : currentSlot.actionType === 'quick_timer' ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                max={240}
                                value={currentSlot.actionValue}
                                onChange={(e) =>
                                  updateSlot(safeSlotIdx, { actionValue: e.target.value })
                                }
                                className="tabular-nums w-24 rounded-[5px] border px-2.5 py-1.5 font-mono text-[12px] outline-none"
                                style={{
                                  borderColor: 'var(--s-border-strong)',
                                  backgroundColor: 'var(--s-input-bg)',
                                  color: 'var(--s-text)',
                                }}
                              />
                              <div className="flex items-center gap-1">
                                {[5, 15, 25, 45, 60].map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() =>
                                      updateSlot(safeSlotIdx, {
                                        actionValue: String(m),
                                        subtitle: `${m}m focus`,
                                      })
                                    }
                                    className="tabular-nums rounded-[4px] border px-2 py-1 font-mono text-[10px] transition"
                                    style={
                                      currentSlot.actionValue === String(m)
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
                                    {m}m
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <input
                              type="text"
                              spellCheck={false}
                              value={currentSlot.actionValue}
                              placeholder={currentActionMeta.placeholder}
                              onChange={(e) =>
                                updateSlot(safeSlotIdx, { actionValue: e.target.value })
                              }
                              className="w-full rounded-[5px] border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{
                                borderColor: 'var(--s-border-strong)',
                                backgroundColor: 'var(--s-input-bg)',
                                color: 'var(--s-text)',
                              }}
                            />
                          )}
                        </div>

                        {/* Optional Arguments for LaunchApp */}
                        {currentSlot.actionType === 'launch_app' && (
                          <div className="space-y-1">
                            <label
                              className="block text-[11px] font-medium"
                              style={{ color: 'var(--s-text-2)' }}
                            >
                              Optional Arguments
                            </label>
                            <input
                              type="text"
                              spellCheck={false}
                              value={currentSlot.actionArgs}
                              placeholder="e.g. --new-window or -d %USERPROFILE%"
                              onChange={(e) =>
                                updateSlot(safeSlotIdx, { actionArgs: e.target.value })
                              }
                              className="w-full rounded-[5px] border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{
                                borderColor: 'var(--s-border-strong)',
                                backgroundColor: 'var(--s-input-bg)',
                                color: 'var(--s-text)',
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Monochrome Icon Grid */}
                    <div className="space-y-1.5">
                      <label
                        className="block text-[11px] font-medium"
                        style={{ color: 'var(--s-text-2)' }}
                      >
                        Monochrome Icon
                      </label>
                      <div className="grid grid-cols-8 gap-1.5">
                        {QUADRANT_ICON_OPTIONS.map((opt) => {
                          const active = currentSlot.icon === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              title={opt.label}
                              onClick={() => updateSlot(safeSlotIdx, { icon: opt.value })}
                              className="flex h-8 items-center justify-center rounded-[5px] border transition"
                              style={
                                active
                                  ? {
                                      borderColor: 'var(--s-accent-bg)',
                                      backgroundColor: 'var(--s-accent-bg)',
                                      color: 'var(--s-accent-fg)',
                                    }
                                  : {
                                      borderColor: 'var(--s-border)',
                                      backgroundColor: 'var(--s-input-bg)',
                                      color: 'var(--s-text-2)',
                                    }
                              }
                            >
                              <QuadrantIcon name={opt.value} size={14} strokeWidth={1.9} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* TAB 4: SYSTEM & CONFIG */}
              {activeTab === 'system' && (
                <>
                  <header className="border-b pb-3" style={{ borderColor: 'var(--s-border)' }}>
                    <h2 className="text-[15px] font-semibold tracking-tight">
                      System & Configuration
                    </h2>
                    <p className="mt-0.5 text-[12px]" style={{ color: 'var(--s-text-2)' }}>
                      Windows startup integration and portable JSON configuration management.
                    </p>
                  </header>

                  <section
                    className="flex items-center justify-between gap-4 rounded-[6px] border p-4"
                    style={{
                      borderColor: 'var(--s-border)',
                      backgroundColor: 'var(--s-surface)',
                    }}
                  >
                    <div>
                      <div className="text-[12px] font-semibold">Start with Windows</div>
                      <p className="mt-0.5 text-[11px]" style={{ color: 'var(--s-text-2)' }}>
                        Registers Just Shortcut in{' '}
                        <code className="font-mono text-[10px]">
                          HKCU\...\CurrentVersion\Run
                        </code>{' '}
                        without requiring administrator privileges.
                      </p>
                    </div>
                    <MonoSwitch
                      checked={draft.startWithWindows}
                      onChange={(checked) => {
                        setConfirmReset(false);
                        setDraft((p) => ({ ...p, startWithWindows: checked }));
                      }}
                      ariaLabel="Start with Windows"
                    />
                  </section>

                  <section
                    className="space-y-3 rounded-[6px] border p-4"
                    style={{
                      borderColor: 'var(--s-border)',
                      backgroundColor: 'var(--s-surface)',
                    }}
                  >
                    <div>
                      <div className="text-[12px] font-semibold">Configuration File</div>
                      <div
                        className="mt-1 truncate rounded-[4px] border px-2.5 py-1.5 font-mono text-[11px]"
                        style={{
                          borderColor: 'var(--s-border)',
                          backgroundColor: 'var(--s-input-bg)',
                          color: 'var(--s-text-2)',
                        }}
                        title={configPath}
                      >
                        {configPath}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenConfigFolder()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-[11px] font-medium transition hover:opacity-80"
                        style={{
                          borderColor: 'var(--s-border-strong)',
                          backgroundColor: 'var(--s-elevated)',
                        }}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open Folder
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleExportJson()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-[11px] font-medium transition hover:opacity-80"
                        style={{
                          borderColor: 'var(--s-border-strong)',
                          backgroundColor: 'var(--s-elevated)',
                        }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export JSON
                      </button>

                      <button
                        type="button"
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-[11px] font-medium transition hover:opacity-80"
                        style={{
                          borderColor: 'var(--s-border-strong)',
                          backgroundColor: 'var(--s-elevated)',
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Import JSON
                      </button>
                      <input
                        ref={importInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={(e) => void handleImportFileChange(e)}
                        className="hidden"
                      />
                    </div>
                  </section>

                  <section
                    className="flex items-center justify-between gap-4 rounded-[6px] border p-4"
                    style={{
                      borderColor: 'var(--s-border)',
                      backgroundColor: 'var(--s-surface)',
                    }}
                  >
                    <div>
                      <div className="text-[12px] font-semibold">Reset to Factory Defaults</div>
                      <p className="mt-0.5 text-[11px]" style={{ color: 'var(--s-text-2)' }}>
                        Restores default trigger, geometry, rotation, optical glass, and 4 default
                        slots.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleReset()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border px-3 py-1.5 text-[11px] font-medium transition"
                      style={
                        confirmReset
                          ? {
                              borderColor: 'var(--s-danger)',
                              backgroundColor: 'var(--s-danger-bg)',
                              color: 'var(--s-danger)',
                            }
                          : {
                              borderColor: 'var(--s-border-strong)',
                              backgroundColor: 'var(--s-elevated)',
                            }
                      }
                    >
                      <RotateCcw className="h-3 w-3" />
                      {confirmReset ? 'Confirm Reset?' : 'Reset Default'}
                    </button>
                  </section>
                </>
              )}
            </div>
          )}
        </main>

        {/* Minimalist Monochrome Sticky Footer */}
        <footer
          className="flex items-center justify-between gap-3 border-t px-6 py-3"
          style={{
            borderColor: 'var(--s-border)',
            backgroundColor: 'var(--s-surface)',
          }}
        >
          <div className="min-w-0 flex-1">
            {status ? (
              <div
                role="status"
                className="inline-flex max-w-full items-center gap-1.5 text-[11px] font-medium"
                style={{
                  color: status.kind === 'error' ? 'var(--s-danger)' : 'var(--s-text)',
                }}
              >
                {status.kind === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{status.message}</span>
              </div>
            ) : isDirty ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--s-text)' }}
                />
                Unsaved changes
              </span>
            ) : (
              <span className="text-[11px]" style={{ color: 'var(--s-text-3)' }}>
                Synced · Ctrl+S to save
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setConfirmReset(false);
                  setDraft(cloneConfig(savedConfig));
                }}
                className="rounded-[5px] border px-3 py-1.5 text-[11px] font-medium transition hover:opacity-80"
                style={{
                  borderColor: 'var(--s-border-strong)',
                  color: 'var(--s-text-2)',
                }}
              >
                Revert
              </button>
            )}

            <button
              type="button"
              disabled={!isDirty || saving || loading}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-[5px] px-3.5 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-35"
              style={{
                backgroundColor: 'var(--s-accent-bg)',
                color: 'var(--s-accent-fg)',
              }}
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </footer>
      </div>

      {/* Column 3: Sticky Interactive Live Preview Stage */}
      <LivePreviewStage config={draft} onTestLiveOverlay={() => void handleTestLiveOverlay()} />
    </div>
  );
};

export default SettingsWindow;
