import type { DocumentFormat, FieldSchema, ReportSink } from "../core/index.js";

export declare const HUD_VERSION: 1;

export type HudFieldKind = "number" | "icons" | "time" | "bar" | "text";
export type HudSlot =
  | "top-left" | "top-center" | "top-right"
  | "center"
  | "bottom-left" | "bottom-center" | "bottom-right";
export type HudSize = "small" | "normal" | "large";
export type HudTimeFormat = "m:ss" | "mm:ss" | "m:ss.t" | "h:mm:ss" | "s";
export type HudBarReadout = "none" | "value" | "percent" | "fraction";
export type HudIconOverflow = "count" | "hide";

export declare const HUD_FIELD_KINDS: readonly HudFieldKind[];
export declare const HUD_SLOTS: readonly HudSlot[];
export declare const HUD_SIZES: readonly HudSize[];
export declare const HUD_TIME_FORMATS: readonly HudTimeFormat[];
export declare const HUD_BAR_READOUTS: readonly HudBarReadout[];
export declare const HUD_ICON_OVERFLOWS: readonly HudIconOverflow[];

/** One readout. Every option is carried whatever the kind. */
export interface HudField {
  id: string;
  kind: HudFieldKind;
  label: string;
  showLabel: boolean;
  slot: HudSlot;
  size: HudSize;
  /** number */
  pad: number;
  group: boolean;
  decimals: number;
  prefix: string;
  suffix: string;
  /** icons */
  icon: string;
  max: number;
  showEmpty: boolean;
  overflow: HudIconOverflow;
  /** time */
  format: HudTimeFormat;
  /** bar */
  full: number;
  low: number;
  readout: HudBarReadout;
  /** text */
  maxLength: number;
  placeholder: string;
}

export interface HudStyle {
  font: string;
  labelFont: string;
  size: number;
  labelSize: number;
  color: string;
  labelColor: string;
  accent: string;
  dim: string;
  low: string;
  panel: string;
  panelAlpha: number;
  panelBorder: string;
  borderWidth: number;
  radius: number;
  padding: number;
  gap: number;
  inset: number;
  letterSpacing: number;
  uppercase: boolean;
  glow: number;
  shadow: number;
  iconSize: number;
  barWidth: number;
  barHeight: number;
}

export type HudStyleTokenName = keyof HudStyle;

export interface HudStyleToken {
  type: "font" | "color" | "integer" | "range" | "boolean";
  label: string;
  fallback: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  help?: string;
}

export declare const HUD_STYLE_TOKENS: Readonly<Record<HudStyleTokenName, HudStyleToken>>;
export declare const hudStyleTokenNames: readonly HudStyleTokenName[];

export interface HudDefinition {
  version: number;
  id: string;
  name: string;
  fields: HudField[];
  style: HudStyle;
  /** The author's stylesheet, already checked. Empty when refused. */
  css: string;
}

/** A bar accepts a bare number over the field's `full`, or its own maximum. */
export type HudBarValue = number | { value: number; max?: number } | [number, number];
export type HudValues = Record<string, number | string | HudBarValue | null | undefined>;

// -- contract --

export function hudSlug(value: unknown, fallback: string): string;
export function hudTitle(id: string): string;
export function hudColor(value: unknown, fallback: string): string;
export function hudFont(value: unknown, fallback: string): string;
export function normalizeHudStyle(input?: unknown): HudStyle;
export function normalizeHudField(input?: unknown, index?: number): HudField;
export function emptyHud(name?: string): HudDefinition;
export function newHudField(hud: Pick<HudDefinition, "fields"> | null | undefined, kind?: HudFieldKind, id?: string): HudField;

/** The style tokens as a schema, paths `style.<token>`. */
export declare const HUD_STYLE_FIELDS: FieldSchema;
/** One readout's options as a schema, paths relative to the field. */
export declare const HUD_FIELD_FIELDS: FieldSchema;

// -- format --

export interface HudShown {
  zeros: string;
  text: string;
  on: number;
  overflow: string;
  fill: string;
  low: boolean;
  numeric: number | null;
}

export function hudFormatNumber(value: unknown, field: HudField): { zeros: string; text: string; numeric: number };
export function hudFormatTime(seconds: unknown, format?: HudTimeFormat): string;
export function hudFormatIcons(value: unknown, field: HudField): { on: number; overflow: string; numeric: number };
export function hudFormatBar(value: unknown, field: HudField): { ratio: number; fill: string; low: boolean; text: string; numeric: number };
export function hudFormatText(value: unknown, field: HudField): { text: string };
export function hudPresent(field: HudField, value: unknown): HudShown;
export function hudSameShown(left: HudShown | undefined, right: HudShown | undefined): boolean;
export function hudDelta(before: HudShown | undefined, after: HudShown): "up" | "down" | "same";

// -- css --

export declare const HUD_CSS_MAX_BYTES: number;
export declare const HUD_BASE_CSS: string;
export function hudCssVariable(name: HudStyleTokenName | string): string;
export function sanitizeHudCss(input: unknown): { css: string; rejected: string[] };
export function hudTokensToCss(style: HudStyle, selector?: string): string;
export function hudToCss(hud: HudDefinition, options?: { selector?: string; base?: boolean }): string;

export interface HudHook {
  hook: string;
  is: "selector" | "state" | "variable" | "token" | "attribute";
  what: string;
}
export declare const HUD_HOOKS: readonly HudHook[];

// -- view --

export interface HudNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: HudNode[];
}

export function hudTree(hud: HudDefinition, values?: HudValues): HudNode;
export function hudToHtml(hud: HudDefinition, values?: HudValues, options?: { style?: boolean }): string;

export interface HudView {
  /** The root `.hud` element. Replaced by `apply`, so read it fresh. */
  readonly element: HTMLElement;
  /** The shadow root, or the target when `shadow` was false. */
  readonly host: ShadowRoot | HTMLElement;
  readonly hud: HudDefinition;
  /** Feed values by field id. Only readouts whose display changes are touched. */
  update(values: HudValues): void;
  set(id: string, value: HudValues[string]): void;
  values(): HudValues;
  /** Swap the document; the DOM is rebuilt and the values kept. */
  apply(hud: HudDefinition): void;
  dispose(): void;
}

export function mountHud(target: HTMLElement, hud: HudDefinition, options?: {
  shadow?: boolean;
  changeMs?: number;
  schedule?: (callback: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  document?: Document;
  /** Reports `hud.unknown-field`. */
  report?: ReportSink;
}): HudView;

// -- presets --

export declare const HUD_PRESETS: readonly Partial<HudDefinition>[];
export function hudPresetNames(): string[];
export function createHudPreset(name?: string): HudDefinition;

// -- document --

/** Reports `hud.css-rejected`. */
export function normalizeHud(input?: unknown, options?: { report?: ReportSink }): HudDefinition;

export type HudDocument = HudDefinition & { format: string; savedAt: string };

export function defineHudFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<HudDocument>;

export function newHudDocument(format: DocumentFormat<HudDocument>, name?: string): HudDocument;
