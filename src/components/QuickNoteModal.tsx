import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CornerDownLeft, NotebookPen, X } from 'lucide-react';

interface QuickNoteModalProps {
  notesFilePath: string;
  glassOpacity: number;
  glassTint: string;
  onSave: (content: string) => Promise<void>;
  onCancel: () => void;
}

function parseHexToRgb(hex: string): { r: number; g: number; b: number } {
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

function getFileName(fullPath: string): string {
  const parts = fullPath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || 'quick-notes.md';
}

export const QuickNoteModal: React.FC<QuickNoteModalProps> = ({
  notesFilePath,
  glassOpacity,
  glassTint,
  onSave,
  onCancel,
}) => {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    const timer = window.setTimeout(() => inputRef.current?.focus(), 45);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, []);

  const surfaceStyle = useMemo(() => {
    const rgb = parseHexToRgb(glassTint);
    const alpha = Math.min(0.95, Math.max(0.55, glassOpacity + 0.12));
    return {
      background: `linear-gradient(138deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.03) 42%, rgba(56,189,248,0.12) 100%), rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`,
      boxShadow: [
        '0 18px 38px rgba(2, 6, 23, 0.56)',
        '0 4px 12px rgba(2, 6, 23, 0.36)',
        '0 0 0 1px rgba(2, 6, 23, 0.62)',
        'inset 0 1.25px 0 rgba(255, 255, 255, 0.76)',
        'inset 1px 0 0 rgba(255, 255, 255, 0.28)',
        'inset 0 -1px 0 rgba(56, 189, 248, 0.32)',
      ].join(', '),
    };
  }, [glassOpacity, glassTint]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || saving || savedSuccess) {
      if (!trimmed) {
        setErrorMsg('Ketik isi catatan terlebih dahulu');
      }
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(trimmed);
      setSavedSuccess(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onCancel();
    }
  };

  const fileName = getFileName(notesFilePath);

  return (
    <div
      className="flex h-full w-full items-center justify-center"
      onMouseDown={handleBackdropClick}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        style={surfaceStyle}
        className="glass-card-enter relative w-[346px] rounded-2xl p-3.5 text-slate-50"
        role="dialog"
        aria-label="Quick Note Input"
      >
        {/* Header */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-400/20 text-sky-300"
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.45), 0 0 10px rgba(56,189,248,0.28)',
              }}
            >
              <NotebookPen size={14} strokeWidth={2.2} />
            </span>
            <span className="text-xs font-semibold tracking-tight text-slate-50">
              Quick Note
            </span>
            <span
              title={notesFilePath}
              className="max-w-[140px] truncate rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-200/90"
            >
              {fileName}
            </span>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup Quick Note"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-300/80 transition hover:bg-white/15 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>

        {/* Input Well */}
        <div className="relative flex items-center">
          <input
            ref={inputRef}
            type="text"
            value={text}
            disabled={saving || savedSuccess}
            onChange={(e) => {
              setText(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onCancel();
              }
            }}
            placeholder="Tulis ide atau catatan cepat..."
            className="w-full rounded-xl bg-slate-950/55 py-2.5 pr-9 pl-3 text-[12.5px] font-medium text-slate-50 placeholder-slate-400/80 outline-none transition"
            style={{
              boxShadow:
                'inset 0 1px 3px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.16)',
            }}
          />
          <button
            type="submit"
            disabled={saving || savedSuccess || !text.trim()}
            aria-label="Simpan catatan"
            className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/85 text-white transition hover:bg-sky-400 disabled:opacity-40"
          >
            {savedSuccess ? (
              <Check size={14} strokeWidth={2.5} />
            ) : (
              <CornerDownLeft size={13} strokeWidth={2.2} />
            )}
          </button>
        </div>

        {/* Micro-footer */}
        <div className="mt-2 flex items-center justify-between px-0.5 text-[10px]">
          {errorMsg ? (
            <span className="font-medium text-rose-300">{errorMsg}</span>
          ) : savedSuccess ? (
            <span className="flex items-center gap-1 font-semibold text-emerald-300">
              <Check size={12} strokeWidth={2.5} />
              Tersimpan dengan timestamp!
            </span>
          ) : (
            <span className="text-slate-300/80">
              <kbd className="rounded bg-white/12 px-1 py-0.5 font-sans text-[9.5px] text-slate-100">
                Enter
              </kbd>{' '}
              simpan ·{' '}
              <kbd className="rounded bg-white/12 px-1 py-0.5 font-sans text-[9.5px] text-slate-100">
                Esc
              </kbd>{' '}
              batal
            </span>
          )}
          <span className="text-slate-400/80">Markdown</span>
        </div>
      </form>
    </div>
  );
};
