"use client";

// The construction-set shell, drawn once — docs/SHELL.md.
//
// Every set here has the same shape: a bar across the top with the set's
// name, the document bar and the mode buttons; under it a palette rail, the
// stage and an inspector rail; a status line along the bottom; a sheet of
// shortcuts and a sheet of preferences behind two buttons; and a presenting
// mode that hides all of it but the stage. Pinball, the Platformer, Starline
// and the Racer each drew that frame themselves, with its own class names,
// its own resizer, its own fold-up sections, its own help table and its own
// settings dialog. These components are the frame written once, over the
// headless table and schema in @ccllc/arcade/editor:
//
//   Shell           the bar, the main area, the status line, presenting;
//   Workspace       palette | stage | inspector, resizable, stacking when
//                   narrow, widths remembered in the shell settings;
//   RailSection     one fold-up section of a rail, one or several open;
//   HelpSheet       the shortcut sheet, from the keymap itself;
//   SettingsSheet   the preferences every set shares, and the set's own.
//
// What a set keeps: everything inside the rails and on the stage. The shell
// decides nothing about a document — that is the session's and the bar's.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { SettingsStore } from "@ccllc/arcade/core";
import {
  SHELL_DISPLAY_FIELDS,
  SHELL_FILTER_CHOICES,
  SHELL_RAIL_LIMITS,
  SHELL_TEXT_SCALES,
  describeShortcuts,
  type Binding,
  type Keymap,
  type ShellPreferences,
  type ShellRailLimits,
  type ShortcutRow,
} from "@ccllc/arcade/editor";
import { RangeControl, Toggle } from "./controls.js";
import { writeStudioFontScale } from "./fontscale.js";
import { SHELL_STAGE_MIN, fitRails, railWidth } from "./shell-layout.js";

const classes = (...names: Array<string | false | null | undefined>): string => names.filter(Boolean).join(" ");

// -- the shell --------------------------------------------------------------------

export interface ShellScreens {
  value: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  onChange: (id: string) => void;
}

/** Where "home" is, for a set that lives under a launcher. */
export interface ShellHome {
  href: string;
  /** What home is called. Default "GameBase". */
  label?: string;
}

export interface ShellProps {
  /** The set's name, left of everything. */
  title: ReactNode;
  /** A link back to the launcher, left of the title: every set goes home the same way. */
  home?: ShellHome;
  /** Tabs between what the set makes — the Racer's Tracks | Cups. */
  screens?: ShellScreens;
  /** The document bar, usually `DocumentBar`. */
  bar?: ReactNode;
  /** The right-hand cluster: players, Test, Present, Help, Settings. */
  modes?: ReactNode;
  /** No chrome at all but the stage, and a way back. */
  presenting?: boolean;
  /** Playing rather than editing: the stylesheet trims the bar on a phone. */
  playing?: boolean;
  /** The status line along the bottom; the bar's `notify` is a natural source. */
  status?: ReactNode;
  /** Multiplies every size the stylesheet sets; the preference `textScale`. */
  textScale?: number;
  /** What Esc does while presenting, printed in the corner. */
  presentingHint?: string;
  className?: string;
  children: ReactNode;
}

/** The frame: the bar, the main area, the status line, and presenting. */
export function Shell({ title, home, screens, bar, modes, presenting = false, playing = false, status, textScale, presentingHint = "Esc · Back to the editor", className, children }: ShellProps) {
  const style = textScale !== undefined ? ({ "--studio-font-scale": String(textScale) } as CSSProperties) : undefined;
  return (
    <div className={classes("shell", presenting && "is-presenting", playing && "is-playing", className)} style={style}>
      {presenting ? null : (
        <header className="shell-bar">
          {home ? <a className="shell-home" href={home.href}>{home.label ?? "GameBase"}</a> : null}
          <span className="shell-title">{title}</span>
          {screens ? (
            <div className="shell-screens" role="tablist" aria-label="What to make">
              {screens.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={screens.value === option.id}
                  className={screens.value === option.id ? "is-active" : undefined}
                  onClick={() => screens.onChange(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          {bar}
          {modes ? <div className="shell-modes">{modes}</div> : null}
        </header>
      )}
      <main className="shell-main">{children}</main>
      {presenting ? <span className="shell-presenting-exit">{presentingHint}</span> : (
        <footer className="shell-status" role="status" aria-live="polite">{status}</footer>
      )}
    </div>
  );
}

// -- the preferences as state --------------------------------------------------------

export interface ShellSettingsOptions {
  /**
   * The page was rendered on a server and is being hydrated (Starline's
   * static export). The server could not see this browser's stored values,
   * so the first render is the store's defaults, as the server's HTML was,
   * and the stored values follow straight after. A page rendered only in the
   * browser leaves this off and starts on the stored values.
   */
  prerendered?: boolean;
}

const sameValues = (a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean => {
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => Object.is(a[key], b[key]));
};

/** A settings store's values as React state, re-rendering on every change. */
export function useShellSettings<V extends Record<string, unknown>>(settings: SettingsStore<V>, { prerendered = false }: ShellSettingsOptions = {}): Readonly<V> {
  // A store hands out a fresh object from every all(); the snapshot React
  // compares has to stay the same object until a value really changes.
  const held = useRef<{ store: SettingsStore<V>; values: Readonly<V> } | null>(null);
  const defaults = useRef<{ store: SettingsStore<V>; values: Readonly<V> } | null>(null);
  const subscribe = useCallback((notify: () => void) => settings.subscribe(() => notify()), [settings]);
  const read = useCallback((): Readonly<V> => {
    const next = settings.all();
    if (held.current && held.current.store === settings && sameValues(held.current.values, next)) return held.current.values;
    held.current = { store: settings, values: next };
    return next;
  }, [settings]);
  const readDefaults = useCallback((): Readonly<V> => {
    if (defaults.current?.store !== settings) defaults.current = { store: settings, values: Object.freeze(settings.defaults()) };
    return defaults.current.values;
  }, [settings]);
  return useSyncExternalStore(subscribe, read, prerendered ? readDefaults : read);
}

/**
 * One status line, said and then cleared: the `notify` a `DocumentBar`
 * takes and the `status` a `Shell` shows, so every verb answers in one place.
 */
export function useNotice(holdMs = 4000): [string, (message: string) => void] {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), holdMs);
    return () => clearTimeout(timer);
  }, [notice, holdMs]);
  return [notice, setNotice];
}

/**
 * The app's keys on the window, except while a dialog of any kind — the
 * picker, a sheet, a question, one of the studio's designers — owns them.
 * Every set wrote this guard by hand, each with a different list of what
 * counts as a dialog.
 */
export function useShellKeymap(keymap: Keymap, { enabled = true, passthrough = (event: KeyboardEvent) => event.code === "F1" }: { enabled?: boolean; passthrough?: (event: KeyboardEvent) => boolean } = {}): void {
  const latest = useRef({ keymap, enabled, passthrough });
  latest.current = { keymap, enabled, passthrough };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const current = latest.current;
      if (!current.enabled) return;
      if (document.querySelector("dialog[open], .studio-backdrop, [aria-modal='true']") && !current.passthrough(event)) return;
      current.keymap.handle(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

// -- the workspace -----------------------------------------------------------------

interface RailContext {
  single: boolean;
  last: string | null;
  setLast: (id: string | null) => void;
  register: (id: string, setOpen: (open: boolean) => void) => () => void;
  setAll: (open: boolean) => void;
}

const Rail = createContext<RailContext>({ single: false, last: null, setLast: () => {}, register: () => () => {}, setAll: () => {} });

/**
 * The fold rule for one rail's sections: one open at a time, or several.
 * `Workspace` provides one per rail; a rail drawn outside it can wrap its own.
 */
export function RailSections({ mode, children }: { mode: ShellPreferences["sectionMode"]; children: ReactNode }) {
  const [last, setLast] = useState<string | null>(null);
  const sections = useRef(new Map<string, (open: boolean) => void>());
  const register = useCallback((id: string, setOpen: (open: boolean) => void) => {
    sections.current.set(id, setOpen);
    return () => { sections.current.delete(id); };
  }, []);
  const single = mode === "single";
  const setAll = useCallback((open: boolean) => {
    if (open && single) return;
    for (const setOpen of sections.current.values()) setOpen(open);
    if (!open) setLast(null);
  }, [single]);
  const value = useMemo(() => ({ single, last, setLast, register, setAll }), [single, last, register, setAll]);
  return <Rail.Provider value={value}>{children}</Rail.Provider>;
}

export interface RailSectionProps {
  title: ReactNode;
  children: ReactNode;
  /** Open it, and scroll it into view: the inspector when something is selected. */
  reveal?: boolean;
  defaultOpen?: boolean;
}

/** One fold-up section of a rail. Arrow keys move between section headings. */
export function RailSection({ title, children, reveal = false, defaultOpen = true }: RailSectionProps) {
  const id = useId();
  const rail = useContext(Rail);
  const [expanded, setExpanded] = useState(defaultOpen);
  const element = useRef<HTMLElement>(null);
  useEffect(() => rail.register(id, setExpanded), [rail, id]);
  useEffect(() => {
    if (!reveal) return;
    setExpanded(true);
    rail.setLast(id);
    element.current?.scrollIntoView({ block: "nearest" });
  }, [reveal, id, rail]);
  const open = rail.single ? rail.last === id : expanded;
  return (
    <section ref={element} className="shell-section">
      <h3>
        <button
          type="button"
          className="shell-section-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => { setExpanded(!open); rail.setLast(open ? null : id); }}
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            const toggles = Array.from(event.currentTarget.closest(".shell-rail")?.querySelectorAll<HTMLButtonElement>(".shell-section-toggle") ?? [])
              .filter((toggle) => toggle.getClientRects().length > 0);
            const current = toggles.indexOf(event.currentTarget);
            const next = event.key === "Home" ? 0 : event.key === "End" ? toggles.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + toggles.length) % toggles.length;
            toggles[next]?.focus();
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <span>{title}</span>
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
      </h3>
      <div id={id} className="shell-section-body" hidden={!open}>{children}</div>
    </section>
  );
}

/** Expand all / Collapse all, for the rail it sits in. */
export function RailControls({ label }: { label: string }) {
  const rail = useContext(Rail);
  return (
    <div className="shell-rail-controls" role="group" aria-label={`${label} sections`}>
      <button type="button" disabled={rail.single} onClick={() => rail.setAll(true)} title={rail.single ? "One section at a time; change it in Settings" : `Open every ${label.toLowerCase()} section`}>Expand all</button>
      <button type="button" onClick={() => rail.setAll(false)} title={`Fold every ${label.toLowerCase()} section`}>Collapse all</button>
    </div>
  );
}

type RailSide = "palette" | "inspector";

function RailResizer({ side, width, other, available, limits, stageMin, onResize, onCommit }: {
  side: RailSide; width: number; other: number; available: number; limits: ShellRailLimits; stageMin: number;
  onResize: (width: number) => void; onCommit: (width: number) => void;
}) {
  const drag = useRef<{ x: number; width: number; current: number } | null>(null);
  const [active, setActive] = useState(false);
  const limit = limits[side];
  const bounded = (next: number) => railWidth(limit, next, available, other, stageMin);
  const finish = () => {
    if (drag.current) onCommit(drag.current.current);
    drag.current = null;
    setActive(false);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`${side === "palette" ? "Palette" : "Inspector"} width`}
      aria-valuenow={width}
      aria-valuemin={limit.min}
      aria-valuemax={bounded(limit.max)}
      tabIndex={0}
      className={classes("shell-resizer", `shell-resizer-${side}`, active && "is-dragging")}
      style={{ [side === "palette" ? "left" : "right"]: width }}
      onDoubleClick={() => { const next = bounded(limit.default); onResize(next); onCommit(next); }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 12;
        let next: number;
        if (event.key === "Home") next = limit.min;
        else if (event.key === "End") next = limit.max;
        else if (event.key === "ArrowLeft" || event.key === "ArrowRight") next = width + (event.key === "ArrowRight" ? 1 : -1) * (side === "palette" ? 1 : -1) * step;
        else return;
        event.preventDefault();
        event.stopPropagation();
        next = bounded(next);
        onResize(next);
        onCommit(next);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width, current: width };
        setActive(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const next = bounded(drag.current.width + (event.clientX - drag.current.x) * (side === "palette" ? 1 : -1));
        drag.current.current = next;
        onResize(next);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    />
  );
}

export interface WorkspaceProps {
  /** Where the rail widths and the fold rule live; a `defineShellSettings` store. */
  settings: SettingsStore<ShellPreferences>;
  /** The set's own rail limits, when the standard ones do not fit its rails. */
  limits?: ShellRailLimits;
  /** The narrowest stage before the rails stack. */
  stageMin?: number;
  /** The left rail: tools and things to place. Omit for no rail. */
  palette?: ReactNode;
  /** The right rail: properties of what is selected. Omit for no rail. */
  inspector?: ReactNode;
  /** The stage. */
  children: ReactNode;
  /** The width to lay out for before the element has been measured. */
  initialWidth?: number;
  /** A hydrated page: lay out at the default widths first, as the server did. See `ShellSettingsOptions`. */
  prerendered?: boolean;
}

/**
 * Palette | stage | inspector. Each rail is dragged to a width that is
 * remembered in the settings; when the window shrinks the rails give up
 * their extra width before the stage does, and below the stage's minimum
 * the three stack. A rail's sections fold one at a time or several, from
 * the same settings.
 */
export function Workspace({ settings, limits = SHELL_RAIL_LIMITS, stageMin = SHELL_STAGE_MIN, palette, inspector, children, initialWidth = 1200, prerendered = false }: WorkspaceProps) {
  const element = useRef<HTMLDivElement>(null);
  const preferences = useShellSettings(settings, { prerendered });
  const [available, setAvailable] = useState(initialWidth);
  const [draft, setDraft] = useState<{ side: RailSide; width: number } | null>(null);
  useEffect(() => {
    const root = element.current;
    if (!root || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => setAvailable(root.clientWidth));
    setAvailable(root.clientWidth);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const fit = fitRails(available, {
    palette: palette === undefined ? undefined : draft?.side === "palette" ? draft.width : preferences.paletteWidth,
    inspector: inspector === undefined ? undefined : draft?.side === "inspector" ? draft.width : preferences.inspectorWidth,
  }, limits, stageMin);
  const columns = [
    palette !== undefined ? "var(--shell-palette)" : null,
    `minmax(${fit.stacked ? 0 : stageMin}px, 1fr)`,
    inspector !== undefined ? "var(--shell-inspector)" : null,
  ].filter(Boolean).join(" ");
  const style = {
    "--shell-palette": `${fit.palette}px`,
    "--shell-inspector": `${fit.inspector}px`,
    gridTemplateColumns: fit.stacked ? undefined : columns,
  } as CSSProperties;
  const sides: RailSide[] = [];
  if (palette !== undefined) sides.push("palette");
  if (inspector !== undefined) sides.push("inspector");
  return (
    <div ref={element} className={classes("shell-workspace", fit.stacked && "is-stacked")} style={style}>
      {palette !== undefined ? (
        <aside className="shell-rail shell-palette" aria-label="Palette">
          <RailSections mode={preferences.sectionMode}>{palette}</RailSections>
        </aside>
      ) : null}
      <section className="shell-stage">{children}</section>
      {inspector !== undefined ? (
        <aside className="shell-rail shell-inspector" aria-label="Inspector">
          <RailSections mode={preferences.sectionMode}>{inspector}</RailSections>
        </aside>
      ) : null}
      {fit.stacked ? null : sides.map((side) => (
        <RailResizer
          key={side}
          side={side}
          width={fit[side]}
          other={fit[side === "palette" ? "inspector" : "palette"]}
          available={available}
          limits={limits}
          stageMin={stageMin}
          onResize={(width) => setDraft({ side, width })}
          onCommit={(width) => { settings.set(side === "palette" ? "paletteWidth" : "inspectorWidth", width); setDraft(null); }}
        />
      ))}
    </div>
  );
}

// -- the sheets ------------------------------------------------------------------------

function Sheet({ label, className, onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open && typeof el.showModal === "function") el.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={classes("shell-sheet", className)}
      aria-label={label}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </dialog>
  );
}

export interface ShortcutGroup {
  title: string;
  rows: ReadonlyArray<ShortcutRow>;
}

export interface HelpSheetProps {
  /** The keys, from the same table the handler reads. */
  keymap?: Keymap;
  /** Or the bindings themselves, when the keymap is not to hand. */
  bindings?: ReadonlyArray<Binding>;
  /** Rows listed first in their group: `SHELL_DOCUMENT_SHORTCUTS` for a set whose bar binds them. */
  prepend?: ReadonlyArray<ShortcutRow & { group?: string }>;
  /** Groups the keymap does not know: how a race is driven, what a pad does. */
  groups?: ReadonlyArray<ShortcutGroup>;
  onClose: () => void;
  title?: string;
}

/**
 * The shortcut sheet, rendered from the keymap itself so it cannot drift
 * from the keys that work — the failure two sets shipped before the keymap
 * existed. Standard groups first, the set's own after, the extra groups last.
 */
export function HelpSheet({ keymap, bindings, prepend, groups = [], onClose, title = "Shortcuts" }: HelpSheetProps) {
  const rows = keymap ? keymap.describe() : (bindings ?? []).map((binding) => ({ label: binding.label, description: binding.description, group: binding.group }));
  const listed = [...describeShortcuts(rows, { prepend }), ...groups];
  return (
    <Sheet label={title} className="shell-help" onClose={onClose}>
      <h2>{title}</h2>
      <div className="shell-help-groups">
        {listed.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.rows.map((row) => (
                <div key={`${row.label}:${row.description}`} className="shell-help-row">
                  <dt><kbd>{row.label}</kbd></dt>
                  <dd>{row.description}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <footer><button type="button" className="studio-save" onClick={onClose}>Done</button></footer>
    </Sheet>
  );
}

export interface SettingsSheetProps {
  settings: SettingsStore<ShellPreferences>;
  onClose: () => void;
  title?: string;
  /** The set's own controls, after the standard ones. */
  children?: ReactNode;
  /** Leave out a standard section the set has no use for. */
  textSize?: boolean;
  display?: boolean;
  sound?: boolean;
  rates?: boolean;
  rails?: boolean;
}

/**
 * The preferences every set shares, drawn once: text size, the played
 * picture, sound, the rates, how the rails fold — then the set's own. Each
 * applies as it is changed; there is nothing to save.
 */
export function SettingsSheet({ settings, onClose, title = "Settings", children, textSize = true, display = true, sound = true, rates = true, rails = true }: SettingsSheetProps) {
  const values = useShellSettings(settings);
  const scales = SHELL_TEXT_SCALES.includes(values.textScale) ? SHELL_TEXT_SCALES : [...SHELL_TEXT_SCALES, values.textScale].sort((a, b) => a - b);
  const filterFields = SHELL_DISPLAY_FIELDS.filter((field) => field.filters.includes(values.pixelFilter));
  return (
    <Sheet label={title} className="shell-settings" onClose={onClose}>
      <h2>{title}</h2>
      {textSize ? (
        <section>
          <h3>Text</h3>
          <label className="shell-setting">
            <span>Text size</span>
            <select
              value={String(values.textScale)}
              onChange={(event) => {
                const scale = Number(event.target.value);
                settings.set("textScale", scale);
                // The studio's designers keep their own copy of this choice,
                // read when one opens; written here so the two agree.
                writeStudioFontScale(scale);
              }}
            >
              {scales.map((scale) => <option key={scale} value={String(scale)}>{Math.round(scale * 100)}%</option>)}
            </select>
          </label>
          <p className="shell-setting-note">Only the text grows; the stage and the rails hold still.</p>
        </section>
      ) : null}
      {display ? (
        <section>
          <h3>Played picture</h3>
          <label className="shell-setting">
            <span>Filter</span>
            <select value={values.pixelFilter} onChange={(event) => settings.set("pixelFilter", event.target.value)}>
              {SHELL_FILTER_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </label>
          {filterFields.map((field) => (
            <RangeControl
              key={field.key}
              label={field.label}
              value={values[field.key]}
              min={field.min}
              max={field.max}
              step={field.step}
              onChange={(next) => settings.set(field.key, next)}
            />
          ))}
          <p className="shell-setting-note">Applied while playing and presenting; the editor's picture stays as drawn.</p>
        </section>
      ) : null}
      {sound || rates ? (
        <section>
          <h3>While playing</h3>
          {sound ? <Toggle label="Sound and music" checked={values.soundOn} onChange={(on) => settings.set("soundOn", on)} /> : null}
          {rates ? <Toggle label="Frame and step rates" checked={values.showRates} onChange={(on) => settings.set("showRates", on)} /> : null}
        </section>
      ) : null}
      {rails ? (
        <section>
          <h3>Rails</h3>
          <label className="shell-setting">
            <span>Sections</span>
            <select value={values.sectionMode} onChange={(event) => settings.set("sectionMode", event.target.value)}>
              <option value="multiple">Several open at once</option>
              <option value="single">One at a time</option>
            </select>
          </label>
          <p className="shell-setting-note">Drag a rail's inner edge to resize it, or focus the edge and use the arrow keys; Shift moves faster, Home and End go to the limits, and a double-click resets it.</p>
          <button type="button" onClick={() => settings.patch({ paletteWidth: settings.defaults().paletteWidth, inspectorWidth: settings.defaults().inspectorWidth })}>Reset rail widths</button>
        </section>
      ) : null}
      {children}
      {settings.available ? null : <p className="shell-setting-note" role="status">This browser refuses to remember preferences; these last for this visit only.</p>}
      <footer><button type="button" className="studio-save" onClick={onClose}>Done</button></footer>
    </Sheet>
  );
}
