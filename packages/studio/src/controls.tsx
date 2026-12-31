"use client";

// The three input primitives every designer in this package shares: a
// labelled slider, a switch, and a labelled wrapper that wires any control
// to its caption. Extracted from BulletPatternStudio when the sound designer
// needed the same three. They keep the pattern-* class names because the
// pattern designer named them first and both the stylesheet and any host
// styling key on those names; renaming them would break skins for no gain.
//
// MenuButton came later, with the music designer's Export menu: a button
// that opens a short list, each line saying what it is for.

import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";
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

export function Toggle({ label, checked, onChange, title }: { label: string; checked: boolean; onChange: (checked: boolean) => void; title?: string }) {
  const id = useId();
  return <label className="pattern-toggle" htmlFor={id} title={title}><span>{label}</span><input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><i /></label>;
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

/**
 * Where a key moves the highlight in a menu of `count` items from `index`
 * (-1 when nothing is highlighted yet): the arrows go down and up, round the
 * ends, and Home and End go to the first and the last. Null for any other
 * key, and for a menu with nothing in it.
 */
export function menuKeyIndex(index: number, count: number, key: string): number | null {
  if (count < 1) return null;
  if (key === "ArrowDown") return index < 0 ? 0 : (index + 1) % count;
  if (key === "ArrowUp") return index < 0 ? count - 1 : (index + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** One line of a `MenuButton`: what it is, a short hint beside that (a file's extension), and under them what it is for. */
export interface MenuItem {
  label: string;
  hint?: string;
  detail?: string;
  disabled?: boolean;
  run: () => void;
}

/**
 * A button that opens a short menu under itself, for a verb with more than
 * one object: Export, with a line for each kind of file. Each line carries
 * its own sentence, which is the point — a row of buttons can only say what
 * each is for in a tooltip.
 *
 * While it is open the menu owns the keyboard: arrows, Home and End move,
 * Enter picks, Escape and Tab close, and no key reaches the editor's own
 * shortcuts behind it — in the music designer the letters are a piano, and
 * Escape everywhere is Cancel. It closes on a pick, on a click anywhere
 * else, and when focus leaves it.
 */
export function MenuButton({ label, title, items }: { label: string; title?: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  const rows = () => [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];

  // Opened, the first line has the focus, so Enter picks it and the arrows start from it.
  useEffect(() => {
    if (!open) return undefined;
    rows()[0]?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  return <span
    className="studio-menu" ref={rootRef}
    onBlur={(event) => { if (open && !(event.relatedTarget instanceof Node && rootRef.current?.contains(event.relatedTarget))) setOpen(false); }}
    onKeyDown={(event) => {
      if (!open) {
        // Closed, the button is an ordinary button, but ArrowDown opens it as it does a select.
        if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); setOpen(true); }
        return;
      }
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); close(true); return; }
      if (event.key === "Tab") { setOpen(false); return; }
      const list = rows();
      const next = menuKeyIndex(list.indexOf(document.activeElement as HTMLButtonElement), list.length, event.key);
      if (next === null) return;
      event.preventDefault();
      list[next]?.focus();
    }}
  >
    <button
      type="button" ref={buttonRef} className={open ? "studio-menu-button open" : "studio-menu-button"}
      title={title} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen((value) => !value)}
    >{label}<i aria-hidden="true">▾</i></button>
    {open && <span className="studio-menu-list" role="menu" id={id} aria-label={label}>
      {items.map((item) => <button
        type="button" role="menuitem" tabIndex={-1} key={item.label} disabled={item.disabled}
        onClick={() => { close(true); item.run(); }}
      ><span><b>{item.label}</b>{item.hint && <em>{item.hint}</em>}</span>{item.detail && <small>{item.detail}</small>}</button>)}
    </span>}
  </span>;
}
