export declare const SKIN_CONTRACT_VERSION: 2;

export type SkinTokenType = "color" | "dimension" | "shadow" | "fontFamily" | "duration";

/** Chrome and text. */
export type DomTokenName =
  | "surface.canvas" | "surface.panel" | "surface.raised"
  | "text.primary" | "text.muted"
  | "border.default"
  | "action.primary" | "action.primaryHover" | "action.onPrimary"
  | "status.success" | "status.warning"
  | "radius.control" | "radius.panel"
  | "shadow.panel"
  | "font.display" | "font.body"
  | "motion.fast";

/** The play field. These are read as plain colours, not CSS variables. */
export type CanvasTokenName =
  | "canvas.ground" | "canvas.grid"
  | "canvas.accent" | "canvas.accentBright"
  | "canvas.danger" | "canvas.alt"
  | "canvas.dim" | "canvas.ink";

export type SkinTokenName = DomTokenName | CanvasTokenName;
export type SkinTokens = Record<SkinTokenName, string>;

export interface SkinTokenDefinition {
  type: SkinTokenType;
  label: string;
  group: "dom" | "canvas";
}

export declare const tokenDefinitions: Record<SkinTokenName, SkinTokenDefinition>;
export declare const skinTokenNames: SkinTokenName[];
export declare const domTokenNames: DomTokenName[];
export declare const canvasTokenNames: CanvasTokenName[];

/** `surface.panel` -> `--game-surface-panel`. */
export function tokenToCssVariable(name: SkinTokenName): string;
/** `canvas.accentBright` -> `accentBright`. */
export function canvasTokenKey(name: CanvasTokenName): string;

export interface Skin {
  id: string;
  name: string;
  description: string;
  contractVersion: number;
  tokens: SkinTokens;
}

/** The colours a game assigns to `ctx.fillStyle`, keyed without the prefix. */
export type CanvasColors = Readonly<Record<
  CanvasTokenName extends `canvas.${infer Key}` ? Key : never,
  string
>>;

export function isValidTokenValue(name: SkinTokenName | string, value: string): boolean;
export function applySkin(skin: Pick<Skin, "tokens">, target: HTMLElement): void;
export function skinCanvasColors(skin: Pick<Skin, "tokens">): CanvasColors;
export function skinToCss(skin: Pick<Skin, "tokens">, selector?: string): string;
export function applyThemeColor(skin: Pick<Skin, "tokens">, document?: Document): void;

/** Validates an imported skin file, layering what survives over a fallback. */
export function parseSkinFile(input: unknown, fallback: Skin): Skin;

export function deriveSkinFromHue(hue: number, options?: {
  id?: string;
  name?: string;
  dark?: boolean;
  dangerOffset?: number;
  altOffset?: number;
  base?: Skin;
}): Skin;

/** Applies a skin everywhere it reaches and returns the canvas colours. */
export function useSkin(skin: Skin, options?: {
  target?: HTMLElement;
  document?: Document;
  themeColor?: boolean;
}): CanvasColors;

export declare const builtInSkins: Skin[];
export declare const skinsById: Readonly<Record<string, Skin>>;
export declare const defaultSkin: Skin;
export function findSkin(id: string, fallback?: Skin | null): Skin | null;

// -- document --

import type { DocumentFormat, ReportSink } from "../core/index.js";

/**
 * A skin as the JSON text `parseSkinFile` reads. Unsafe values are dropped on
 * the way out as well as on the way in.
 */
export function serializeSkin(skin: Skin, options?: { pretty?: boolean }): string;

/** Hand the player a `.skin.json`. Returns the filename used. */
export function downloadSkin(skin: Skin, name?: string): string;

/**
 * The full document format. What it produces is still a valid plain skin file,
 * so `parseSkinFile` reads it unchanged.
 */
export function defineSkinFormat(options?: {
  format?: string;
  maxBytes?: number;
  fallback?: Skin;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<Skin & { format: string; savedAt: string }>;
