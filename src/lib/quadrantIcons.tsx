import React from 'react';
import {
  Ban,
  Bookmark,
  ClipboardCopy,
  Code2,
  Command,
  FileText,
  Folder,
  Globe,
  Link2,
  NotebookPen,
  Play,
  Rocket,
  Search,
  Terminal,
  Timer,
  Zap,
} from 'lucide-react';
import type { QuadrantIconName } from '../types/shortcut';

export const QUADRANT_ICON_OPTIONS: Array<{ value: QuadrantIconName; label: string }> = [
  { value: 'notebook-pen', label: 'Note' },
  { value: 'clipboard', label: 'Clipboard' },
  { value: 'timer', label: 'Timer' },
  { value: 'globe', label: 'Globe' },
  { value: 'rocket', label: 'Launcher' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'folder', label: 'Folder' },
  { value: 'file-text', label: 'Document' },
  { value: 'zap', label: 'Action' },
  { value: 'command', label: 'Command' },
  { value: 'code', label: 'Code' },
  { value: 'link', label: 'Link' },
  { value: 'play', label: 'Run' },
  { value: 'search', label: 'Search' },
  { value: 'bookmark', label: 'Bookmark' },
  { value: 'ban', label: 'Disabled' },
];

export interface RenderIconProps {
  name: QuadrantIconName | string;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const QuadrantIcon: React.FC<RenderIconProps> = ({
  name,
  size = 20,
  strokeWidth = 2,
  className,
  style,
}) => {
  const common = { size, strokeWidth, className, style };
  switch (name) {
    case 'notebook-pen':
      return <NotebookPen {...common} />;
    case 'clipboard':
      return <ClipboardCopy {...common} />;
    case 'timer':
      return <Timer {...common} />;
    case 'rocket':
      return <Rocket {...common} />;
    case 'globe':
      return <Globe {...common} />;
    case 'terminal':
      return <Terminal {...common} />;
    case 'folder':
      return <Folder {...common} />;
    case 'file-text':
      return <FileText {...common} />;
    case 'command':
      return <Command {...common} />;
    case 'code':
      return <Code2 {...common} />;
    case 'link':
      return <Link2 {...common} />;
    case 'play':
      return <Play {...common} />;
    case 'search':
      return <Search {...common} />;
    case 'bookmark':
      return <Bookmark {...common} />;
    case 'ban':
      return <Ban {...common} />;
    case 'zap':
    default:
      return <Zap {...common} />;
  }
};
