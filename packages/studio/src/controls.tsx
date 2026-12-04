"use client";

// The three input primitives every designer in this package shares: a
// labelled slider, a switch, and a labelled wrapper that wires any control
// to its caption. Extracted from BulletPatternStudio when the sound designer
// needed the same three. They keep the pattern-* class names because the
// pattern designer named them first and both the stylesheet and any host
// styling key on those names; renaming them would break skins for no gain.

import { cloneElement, useId, type ReactElement } from "react";
import { STUDIO_FONT_SCALES } from "./fontscale.js";

export function RangeControl({ label, value, min, max, step = 1, unit = "", decimals, onChange }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Omit to infer from the step, which is what the pattern designer does. */
  decimals?: number;
  onChange: (value: number) => void;
}) {
  const places = decimals ?? (step < .01 ? 3 : step < 1 ? 2 : 0);
  const id = useId();
  return <div className="pattern-range"><span><b>{label}</b><em>{Number(value).toFixed(places)}{unit}</em></span><input id={id} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></div>;
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return <label className="pattern-toggle" htmlFor={id}><span>{label}</span><input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><i /></label>;
}

export function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <label className="pattern-field" htmlFor={id}><span>{label}</span>{cloneElement(children, { id })}</label>;
}

/**
 * The TEXT picker: discrete stops in a bare select, sized for a header row.
 * Stops rather than a slider because a text size is a choice made once and
 * recognised later — "the 150% I always use" survives in a way a thumb
 * position does not. A stored value between stops (hands in storage) still
 * shows honestly: it is offered as its own option instead of the select
 * silently displaying the wrong row.
 */
export function FontScaleControl({ value, onChange }: { value: number; onChange: (scale: number) => void }) {
  const scales = STUDIO_FONT_SCALES.includes(value)
    ? STUDIO_FONT_SCALES
    : [...STUDIO_FONT_SCALES, value].sort((a, b) => a - b);
  return <select
    aria-label="Text size"
    title="Text size — the smallest is the original, and the layout holds at every step"
    value={String(value)}
    onChange={(event) => onChange(Number(event.target.value))}
  >
    {scales.map((scale) => <option value={String(scale)} key={scale}>TEXT {Math.round(scale * 100)}%</option>)}
  </select>;
}
