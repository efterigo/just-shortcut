import type { BackdropMeta } from '../lib/backdrop';

export type AppTheme = 'dark' | 'light';

export type InteractionMode = 'hold_and_release' | 'toggle';

export type TriggerKey = 'alt_right_click' | 'middle_click' | 'mouse4';

export type TriggerModifier = 'none' | 'alt' | 'ctrl' | 'shift' | 'alt_shift';

export type TriggerMouseButton = 'right' | 'middle' | 'mouse4' | 'mouse5';

export type SlotId = string;

export type SlotActionType =
  | 'quick_note'
  | 'quick_snippet'
  | 'quick_timer'
  | 'launch_app'
  | 'open_folder'
  | 'open_url'
  | 'run_command'
  | 'disabled';

export type QuadrantIconName =
  | 'notebook-pen'
  | 'clipboard'
  | 'timer'
  | 'rocket'
  | 'globe'
  | 'terminal'
  | 'folder'
  | 'file-text'
  | 'zap'
  | 'command'
  | 'code'
  | 'link'
  | 'play'
  | 'search'
  | 'bookmark'
  | 'ban';

export type OverlayViewMode = 'radial' | 'quick-note';

export interface RadialSlot {
  id: SlotId;
  label: string;
  subtitle: string;
  icon: QuadrantIconName;
  accentColor: string;
  actionType: SlotActionType;
  actionValue: string;
  actionArgs: string;
}

export interface AppConfig {
  theme: AppTheme;
  triggerKey: TriggerKey;
  triggerModifier: TriggerModifier;
  triggerMouseButton: TriggerMouseButton;
  interactionMode: InteractionMode;
  radius: number;
  innerDeadzone: number;
  outerCancelEnabled: boolean;
  outerCancelMultiplier: number;
  rotationOffsetDeg: number;
  glassOpacity: number;
  glassBlur: number;
  refractionStrength: number;
  rimIntensity: number;
  glassTint: string;
  startWithWindows: boolean;
  notesFilePath: string;
  snippetText: string;
  timerMinutes: number;
  launcherTarget: string;
  slots: RadialSlot[];
}

export interface RadialOpenPayload {
  mode: InteractionMode;
  radius: number;
  innerDeadzone: number;
  outerCancelEnabled: boolean;
  outerCancelMultiplier: number;
  rotationOffsetDeg: number;
  glassOpacity: number;
  glassBlur: number;
  refractionStrength: number;
  rimIntensity: number;
  glassTint: string;
  slots: RadialSlot[];
  scaleFactor: number;
  backdrop: BackdropMeta | null;
}

export interface RadialPointerPayload {
  dx: number;
  dy: number;
  activeQuadrant: SlotId | null;
  outsideCancel?: boolean;
}

export interface RadialCommitPayload {
  quadrantId: SlotId;
}

export interface QuickNoteOpenPayload {
  notesFilePath: string;
  radius: number;
  glassOpacity: number;
  glassTint: string;
}

export interface QuickNoteReceipt {
  savedTo: string;
  timestamp: string;
}

export interface ActionFeedbackPayload {
  quadrantId: SlotId;
  title: string;
  subtitle: string;
  accentColor: string;
  isError: boolean;
}

export interface QuadrantActionResult {
  quadrantId: string;
  status: string;
}
