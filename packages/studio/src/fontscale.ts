// The text-size preference: one number that multiplies every font-size in
// styles.css, through the --studio-font-scale custom property. It exists
// because the editors' 7-to-13px type is authored for one particular pair of
// eyes, and the first person it wasn't right for had to run their whole
// browser at 175% zoom — which scales the canvases and the layout along with
// the text, and follows them back out of the editor to every other page.
//
// The scale is a floor-of-1 multiplier on purpose: the shipped sizes are the
// smallest and the default, so a browser that has never touched the picker —
// every existing install — renders the editors exactly as before. No React in
// this module, so the storage round-trip and the clamp are testable in plain
// node; the hook that makes it live is beside the others in hooks.ts.

/**
 * The sizes the picker offers. Read the shape as zoom stops, not a taste
 * menu: 100% is the original chrome, and each step is coarse enough that the
 * difference is visible in a header select without a slider's false precision.
 */
export const STUDIO_FONT_SCALES: readonly number[] = [1, 1.25, 1.5, 1.75, 2];

// Pinned by a test on purpose: this key is persisted user data, and renaming
// it silently resets every browser's choice back to the smallest size.
const STORAGE_KEY = "ccllc-studio.font-scale";

/**
 * The largest offered size is also the largest honored one: the layouts are
 * verified up to 2x, and a hand-written 10x in storage would be an editor
 * with three visible controls, restorable only by clearing storage.
 */
export function clampStudioFontScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(2, Math.max(1, scale));
}

/**
 * The stored preference, or 1 — which is both "never touched" and "chose the
 * original size", indistinguishable on purpose so the default state writes
 * nothing. Storage that throws (private modes, storage-blocking embeds) reads
 * as the default rather than as an error: the picker still works for the
 * session, it just cannot remember.
 */
export function readStudioFontScale(): number {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw == null || raw === "") return 1;
    return clampStudioFontScale(Number(raw));
  } catch {
    return 1;
  }
}

/**
 * Choosing the original size erases the entry rather than pinning "1": an
 * untouched browser and one reset to the default are the same state, and
 * should look the same in storage too.
 */
export function writeStudioFontScale(scale: number): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const clamped = clampStudioFontScale(scale);
    if (clamped === 1) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, String(clamped));
  } catch {
    // Refused writes lose only persistence; the open editor keeps its size
    // through component state.
  }
}
