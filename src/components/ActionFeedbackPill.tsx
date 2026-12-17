import React from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCheck,
  ExternalLink,
  Terminal,
  Timer,
} from 'lucide-react';
import type { ActionFeedbackPayload } from '../types/shortcut';

interface ActionFeedbackPillProps {
  feedback: ActionFeedbackPayload;
  glassOpacity: number;
  glassTint: string;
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

export const ActionFeedbackPill: React.FC<ActionFeedbackPillProps> = ({
  feedback,
  glassOpacity,
  glassTint,
}) => {
  const rgb = parseHexToRgb(glassTint);
  const alpha = Math.min(0.96, Math.max(0.65, glassOpacity + 0.15));

  const renderIcon = () => {
    const props = {
      size: 16,
      strokeWidth: 2.2,
      style: { color: feedback.accentColor },
    };
    if (feedback.isError) return <AlertCircle {...props} />;
    const lower = feedback.title.toLowerCase();
    if (lower.includes('snippet')) return <ClipboardCheck {...props} />;
    if (lower.includes('timer')) return <Timer {...props} />;
    if (lower.includes('command')) return <Terminal {...props} />;
    if (lower.includes('url') || lower.includes('aplikasi') || lower.includes('pintasan')) {
      return <ExternalLink {...props} />;
    }
    return <Check {...props} />;
  };

  return (
    <div
      className="feedback-pill-enter pointer-events-none absolute z-20 flex max-w-[268px] min-w-[196px] items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left"
      style={{
        background: `linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 55%, rgba(255,255,255,0.10) 100%), rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`,
        boxShadow: [
          '0 14px 30px rgba(2, 6, 23, 0.55)',
          '0 0 0 1px rgba(2, 6, 23, 0.62)',
          'inset 0 1.25px 0 rgba(255, 255, 255, 0.80)',
          `0 0 18px ${feedback.accentColor}33`,
        ].join(', '),
      }}
      role="status"
      aria-live="polite"
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
        style={{
          backgroundColor: `${feedback.accentColor}24`,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.38)',
        }}
      >
        {renderIcon()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-semibold tracking-tight text-slate-50">
          {feedback.title}
        </div>
        <div className="truncate text-[10.5px] text-slate-300/90">
          {feedback.subtitle}
        </div>
      </div>
    </div>
  );
};
