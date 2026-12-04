// The live demo on site/shell.html: the launcher with the construction sets
// that exist, and the Stack Construction Set -- the smallest complete set
// wearing the shell. It is deliberately tiny (boxes and balls on a table,
// Test drops them) and deliberately whole: a shelf under a document bar,
// tools in a palette, a stage, properties in an inspector, undo, the
// standard keys with two of its own, the help sheet from the keymap, the
// preferences sheet with one preference of its own, Test, Present, pause,
// the rates, full screen and the played picture's filter. Every piece a
// real set has, on the shared shell, so the shell is proven by a consumer
// before the four real sets adopt it. If writing something here feels
// awkward, the shell is what needs the fix.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createDocumentSession,
  createHistory,
  createLoop,
  defineFields,
  defineFormat,
  defineLibrary,
} from "@ccllc/arcade/core";
import {
  SHELL_DOCUMENT_SHORTCUTS,
  createEditorCommands,
  createKeymap,
  createSelection,
  defineShellSettings,
  keymapConflicts,
  shellBindings,
  shellPresenterOptions,
} from "@ccllc/arcade/editor";
import { createPhysicsWorld } from "@ccllc/arcade/physics";
import { createDisplay, createPresentation } from "@ccllc/arcade/platform";
import { createPixelPresenter } from "@ccllc/arcade/render";
import {
  DocumentBar,
  FieldsPanel,
  HelpSheet,
  Launcher,
  RailControls,
  RailSection,
  SettingsSheet,
  Shell,
  Workspace,
  useDocumentSession,
  useNotice,
  useShellKeymap,
  useShellSettings,
} from "@ccllc/studio";
import "@ccllc/studio/styles.css";

// -- the launcher: the sets that exist ---------------------------------------------

const SETS = [
  { id: "pinball", name: "Pinball Construction Set", tagline: "Flippers, bumpers, ramps and tunnels on a table you draw, then play.", makes: "tables", href: "https://victorious-flower-0b12ecd10.7.azurestaticapps.net/games/pinball/", external: true, icon: "◉" },
  { id: "platformer", name: "Platformer Construction Set", tagline: "Tiles, actors, equipment and a campaign over the 2DRunNJump engine.", makes: "games", href: "https://platformer-construction-set.azurewebsites.net/", external: true, icon: "▲" },
  { id: "starline", name: "STARLINE Foundry", tagline: "Side-scrolling shooter levels: formations, weapons, designed fire.", makes: "levels", href: "https://wonderful-mushroom-0edd54a0f.7.azurestaticapps.net/", external: true, icon: "✦" },
  { id: "racer", name: "Racer Construction Set", tagline: "Draw a track as a route, drop hazards on it, race it alone or online.", makes: "tracks", icon: "◎" },
];

function LauncherDemo() {
  const [note, setNote] = useState("");
  return (
    <>
      <Launcher
        sets={SETS}
        lede="Four so far, each at an address of its own. The direction is one app that opens here."
        onOpen={(entry) => setNote(`${entry.name} runs locally for now; it has no address yet.`)}
      />
      {note ? <p className="demo-note" role="status">{note}</p> : null}
    </>
  );
}

// -- the Stack Construction Set: its document ------------------------------------

const WORLD = { width: 640, height: 400, floor: 380 };
const COLORS = ["#42f5ec", "#ff45df", "#f8f06b", "#66f59a", "#8c6cff"];
let seed = 0;
const nextId = () => `s${Date.now().toString(36)}${(seed += 1).toString(36)}`;

const clamp = (value, low, high, fallback) => (Number.isFinite(Number(value)) ? Math.max(low, Math.min(high, Number(value))) : fallback);
const colorOf = (value, fallback) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback);

function sanitizeShape(raw, index) {
  const kind = raw?.kind === "ball" ? "ball" : "box";
  return {
    id: typeof raw?.id === "string" && raw.id ? raw.id : `shape-${index}`,
    kind,
    x: clamp(raw?.x, 0, WORLD.width, WORLD.width / 2),
    y: clamp(raw?.y, 0, WORLD.floor, WORLD.floor - 20),
    w: clamp(raw?.w, 10, 300, 60),
    h: clamp(raw?.h, 10, 300, 40),
    r: clamp(raw?.r, 5, 150, 20),
    angle: clamp(raw?.angle, -180, 180, 0),
    color: colorOf(raw?.color, COLORS[index % COLORS.length]),
    fixed: Boolean(raw?.fixed),
  };
}

const format = defineFormat({
  format: "gamebase.site.stack",
  version: 1,
  sanitize: (raw) => ({
    name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 60) : "Untitled stack",
    gravity: clamp(raw?.gravity, 0, 2000, 900),
    bounce: clamp(raw?.bounce, 0, 1, 0.2),
    shapes: (Array.isArray(raw?.shapes) ? raw.shapes : []).slice(0, 60).map(sanitizeShape),
  }),
});

const library = defineLibrary({ format, key: "gamebase.site.stacks.v1", draftKey: "gamebase.site.stack-draft.v1", limit: 20 });
const blank = () => format.create({ name: "Untitled stack", gravity: 900, bounce: 0.2, shapes: [] });
const session = createDocumentSession({ format, library, blank });

const box = (x, y, w, h, color, extra = {}) => ({ id: nextId(), kind: "box", x, y, w, h, r: 20, angle: 0, color, fixed: false, ...extra });
const ball = (x, y, r, color) => ({ id: nextId(), kind: "ball", x, y, w: 60, h: 40, r, angle: 0, color, fixed: false });
const SAMPLES = [
  {
    id: "tidy",
    name: "A tidy stack",
    summary: "Four boxes and a ball, squarely placed",
    document: format.create({ name: "A tidy stack", gravity: 900, bounce: 0.2, shapes: [
      box(320, 360, 160, 40, COLORS[0]), box(320, 320, 120, 40, COLORS[1]), box(320, 280, 80, 40, COLORS[2]), box(320, 240, 50, 40, COLORS[3]), ball(320, 200, 18, COLORS[4]),
    ] }),
  },
  {
    id: "leaning",
    name: "A leaning tower",
    summary: "Each box a little further out than the last; it will not stand",
    document: format.create({ name: "A leaning tower", gravity: 900, bounce: 0.05, shapes: [
      box(260, 360, 90, 40, COLORS[0]), box(280, 320, 90, 40, COLORS[1]), box(300, 280, 90, 40, COLORS[2]), box(320, 240, 90, 40, COLORS[3]), box(340, 200, 90, 40, COLORS[4]), ball(120, 100, 28, COLORS[2]),
    ] }),
  },
];

const describe = (document) => {
  const boxes = document.shapes.filter((shape) => shape.kind === "box").length;
  const balls = document.shapes.length - boxes;
  return `${boxes} box${boxes === 1 ? "" : "es"} · ${balls} ball${balls === 1 ? "" : "s"} · gravity ${document.gravity}`;
};

const SHAPE_FIELDS = defineFields([{
  title: "Shape",
  fields: [
    { key: "x", label: "X", type: "range", min: 0, max: WORLD.width, step: 1, unit: " px" },
    { key: "y", label: "Y", type: "range", min: 0, max: WORLD.floor, step: 1, unit: " px" },
    { key: "w", label: "Width", type: "range", min: 10, max: 300, step: 1, unit: " px", when: (shape) => shape.kind === "box" },
    { key: "h", label: "Height", type: "range", min: 10, max: 300, step: 1, unit: " px", when: (shape) => shape.kind === "box" },
    { key: "r", label: "Radius", type: "range", min: 5, max: 150, step: 1, unit: " px", when: (shape) => shape.kind === "ball" },
    { key: "angle", label: "Angle", type: "range", min: -180, max: 180, step: 1, unit: "°", when: (shape) => shape.kind === "box" },
    { key: "color", label: "Colour", type: "color", fallback: COLORS[0] },
    { key: "fixed", label: "Fixed in place", type: "boolean", fallback: false },
  ],
}]);

const STACK_FIELDS = defineFields([{
  title: "Stack",
  fields: [
    { key: "gravity", label: "Gravity", type: "range", min: 0, max: 2000, step: 10, unit: " px/s²" },
    { key: "bounce", label: "Bounce", type: "range", min: 0, max: 1, step: 0.05 },
  ],
}]);

// -- preferences: the standard ones, and one of this set's own ----------------------

const settings = defineShellSettings({
  namespace: "gamebase.site.shell",
  fields: { blast: { type: "integer", default: 600, min: 100, max: 2000 } },
});

// -- drawing ------------------------------------------------------------------------

function drawTable(context, colors) {
  context.fillStyle = colors.ground;
  context.fillRect(0, 0, WORLD.width, WORLD.height);
  context.strokeStyle = colors.grid;
  context.lineWidth = 1;
  for (let x = 0; x <= WORLD.width; x += 40) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, WORLD.floor); context.stroke(); }
  for (let y = 0; y <= WORLD.floor; y += 40) { context.beginPath(); context.moveTo(0, y); context.lineTo(WORLD.width, y); context.stroke(); }
  context.fillStyle = colors.floor;
  context.fillRect(0, WORLD.floor, WORLD.width, WORLD.height - WORLD.floor);
}

function drawShape(context, shape, { selected = false, primary = false } = {}) {
  context.save();
  context.translate(shape.x, shape.y);
  context.rotate((shape.angle * Math.PI) / 180);
  context.fillStyle = shape.color;
  context.globalAlpha = shape.fixed ? 0.55 : 1;
  if (shape.kind === "ball") {
    context.beginPath();
    context.arc(0, 0, shape.r, 0, Math.PI * 2);
    context.fill();
  } else {
    context.fillRect(-shape.w / 2, -shape.h / 2, shape.w, shape.h);
  }
  context.globalAlpha = 1;
  if (selected) {
    context.strokeStyle = primary ? "#ffffff" : "#ffffff99";
    context.lineWidth = primary ? 3 : 2;
    context.setLineDash([6, 4]);
    if (shape.kind === "ball") { context.beginPath(); context.arc(0, 0, shape.r + 4, 0, Math.PI * 2); context.stroke(); }
    else context.strokeRect(-shape.w / 2 - 4, -shape.h / 2 - 4, shape.w + 8, shape.h + 8);
  }
  context.restore();
}

function hitShape(shapes, x, y) {
  for (let index = shapes.length - 1; index >= 0; index -= 1) {
    const shape = shapes[index];
    if (shape.kind === "ball") {
      if (Math.hypot(x - shape.x, y - shape.y) <= shape.r) return shape;
    } else {
      const angle = (-shape.angle * Math.PI) / 180;
      const dx = x - shape.x;
      const dy = y - shape.y;
      const lx = dx * Math.cos(angle) - dy * Math.sin(angle);
      const ly = dx * Math.sin(angle) + dy * Math.cos(angle);
      if (Math.abs(lx) <= shape.w / 2 && Math.abs(ly) <= shape.h / 2) return shape;
    }
  }
  return null;
}

const tableColors = () => {
  const style = getComputedStyle(document.documentElement);
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  return {
    ground: token("--game-canvas-ground", "#07070a"),
    grid: token("--game-canvas-grid", "rgba(122,139,165,.08)"),
    floor: token("--game-canvas-dim", "#575b6d"),
    ink: token("--game-canvas-ink", "#f5f7ff"),
  };
};

// -- the editor's stage -----------------------------------------------------------

function EditStage({ shapes, selection, tool, onAdd, onSelect, onDrag, onDragEnd, selectionEpoch }) {
  const canvas = useRef(null);
  const display = useRef(null);
  const drag = useRef(null);
  const draw = useCallback(() => {
    const d = display.current;
    if (!d) return;
    const { context } = d;
    const colors = tableColors();
    d.clear(colors.ground);
    // The display has already put the letterbox on the context: its scale and
    // its offsets ARE the current transform, so this draws in world units and
    // adds nothing. Applying d.viewport here as well scaled the table twice --
    // right at a scale of one, a third of its size in a narrow stage, and
    // never under the pointer, because toWorld applies it once.
    drawTable(context, colors);
    for (const shape of shapes) drawShape(context, shape, { selected: selection.has(shape.id), primary: selection.primary === shape.id });
  }, [shapes, selection, selectionEpoch]);
  // A resize has to repaint what is on the table NOW. Subscribing the draw
  // from the first render repainted the document this stage mounted with:
  // import a file, let the bar above grow a line, and the old stack came back.
  const latestDraw = useRef(draw);
  latestDraw.current = draw;
  useEffect(() => {
    const d = createDisplay(canvas.current, { designWidth: WORLD.width, designHeight: WORLD.height, mode: "letterbox" });
    display.current = d;
    const unsubscribe = d.subscribe(() => latestDraw.current());
    latestDraw.current();
    return () => { unsubscribe(); d.destroy(); display.current = null; };
  }, []);
  useEffect(draw, [draw]);
  return (
    <canvas
      ref={canvas}
      className="stack-stage"
      tabIndex={0}
      aria-label="The table"
      onPointerDown={(event) => {
        const point = display.current.toWorld(event.clientX, event.clientY);
        if (tool !== "select") { onAdd(tool, point); return; }
        const hit = hitShape(shapes, point.x, point.y);
        onSelect(hit ? hit.id : null, event.shiftKey);
        if (hit) {
          drag.current = { x: point.x, y: point.y, moved: false };
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer has no id to capture */ }
        }
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const point = display.current.toWorld(event.clientX, event.clientY);
        const dx = point.x - drag.current.x;
        const dy = point.y - drag.current.y;
        if (!dx && !dy) return;
        drag.current = { x: point.x, y: point.y, moved: true };
        onDrag(dx, dy);
      }}
      onPointerUp={() => { if (drag.current?.moved) onDragEnd(); drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
    />
  );
}

// -- playing: the stack dropped -----------------------------------------------------

function PlayStage({ document, preferences, paused, epoch, host, onRates, onStatus }) {
  const canvas = useRef(null);
  const overlay = useRef(null);
  useEffect(() => {
    const d = createDisplay(canvas.current, { designWidth: WORLD.width, designHeight: WORLD.height, mode: "letterbox" });
    const world = createPhysicsWorld({ gravity: { y: document.gravity }, bounds: { minX: -200, minY: -600, maxX: WORLD.width + 200, maxY: WORLD.height + 200 } });
    world.addBox({ x: WORLD.width / 2, y: WORLD.floor + 50, width: WORLD.width * 2, height: 100, static: true, friction: 0.8 });
    for (const shape of document.shapes) {
      const common = { x: shape.x, y: shape.y, angle: (shape.angle * Math.PI) / 180, static: shape.fixed, restitution: document.bounce, friction: 0.6, data: shape };
      if (shape.kind === "ball") world.addCircle({ ...common, radius: shape.r });
      else world.addBox({ ...common, width: shape.w, height: shape.h });
    }
    let presenter = null;
    let steps = 0;
    let frames = 0;
    let since = performance.now();
    let left = 0;
    const rates = { fps: 0, sps: 0 };
    const loop = createLoop({
      fixedStep: 1 / 120,
      update: (step) => { world.step(step); steps += 1; for (const event of world.drainEvents()) if (event.type === "left") left += 1; },
      render: () => {
        frames += 1;
        const now = performance.now();
        if (now - since >= 500) {
          rates.fps = Math.round((frames * 1000) / (now - since));
          rates.sps = Math.round((steps * 1000) / (now - since));
          frames = 0; steps = 0; since = now;
          onRates({ ...rates, left });
        }
        const { context } = d;
        const colors = tableColors();
        d.clear(colors.ground);
        // World units, as in the editor's stage: the display owns the transform.
        drawTable(context, colors);
        for (const body of world.bodies) {
          if (body.static && !body.data) continue;
          drawShape(context, { ...body.data, x: body.x, y: body.y, angle: (body.angle * 180) / Math.PI, w: body.width, h: body.height, r: body.radius });
        }
        if (presenter) presenter.present(d.canvas);
      },
    });
    const sync = () => {
      const options = shellPresenterOptions(settings.all());
      if (options.filter === "none") {
        presenter?.destroy();
        presenter = null;
        overlay.current.hidden = true;
        return;
      }
      overlay.current.hidden = false;
      try {
        if (!presenter) presenter = createPixelPresenter(overlay.current, { width: WORLD.width, height: WORLD.height, mode: "stretch", autoResize: false, ...options });
        else presenter.configure(options);
      } catch (error) {
        onStatus("The played picture's filter is unavailable in this browser; showing the plain picture.");
        presenter = null;
        overlay.current.hidden = true;
      }
    };
    const unsubscribe = settings.subscribe(sync);
    sync();
    loop.start();
    host.current = {
      setPaused: (value) => loop.setPaused(value),
      stepOnce: () => { world.step(1 / 120); },
      blast: (clientX, clientY) => {
        const point = d.toWorld(clientX, clientY);
        world.explode({ x: point.x, y: point.y, radius: 140, impulse: settings.get("blast") });
      },
    };
    return () => { unsubscribe(); loop.stop(); presenter?.destroy(); d.destroy(); host.current = null; };
  }, [document, epoch]);
  useEffect(() => { host.current?.setPaused(paused); }, [paused]);
  useEffect(() => { overlay.current.style.filter = ""; }, [preferences.pixelFilter]);
  return (
    <div className="stack-play" onPointerDown={(event) => host.current?.blast(event.clientX, event.clientY)}>
      <canvas ref={canvas} className="stack-stage" aria-label="The stack, falling" />
      <canvas ref={overlay} className="stack-overlay" aria-hidden="true" hidden />
    </div>
  );
}

// -- the set --------------------------------------------------------------------------

function StackConstructionSet() {
  const doc = useDocumentSession(session);
  const preferences = useShellSettings(settings);
  const [status, say] = useNotice();
  const [mode, setMode] = useState("edit");
  const [presenting, setPresenting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [tool, setTool] = useState("select");
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rates, setRates] = useState(null);
  const [active, setActive] = useState(false);
  const [, bump] = useState(0);
  const modeRef = useRef(mode); modeRef.current = mode;
  const toolRef = useRef(tool); toolRef.current = tool;
  const root = useRef(null);
  const playHost = useRef(null);

  const selection = useMemo(() => createSelection({ onChange: () => bump((n) => n + 1) }), []);

  // Undo over the whole document, one step per gesture.
  const history = useMemo(() => {
    const h = createHistory({ limit: 100, coalesceMs: 400 });
    h.reset(session.state.doc);
    h.subscribe(() => bump((n) => n + 1));
    return h;
  }, []);
  const write = useCallback((next, key = "") => { session.update(next); history.commit(next, key); }, [history]);
  // A new document (open, new, import, sample) starts the undo stack afresh.
  const lastId = useRef(doc.id);
  const lastDoc = useRef(doc.doc);
  useEffect(() => {
    const replaced = doc.id !== lastId.current || (doc.doc !== lastDoc.current && history.current() !== doc.doc && !doc.dirty);
    lastId.current = doc.id;
    lastDoc.current = doc.doc;
    if (replaced) { history.reset(doc.doc); selection.clear(); }
  }, [doc.id, doc.doc, doc.dirty]);

  const commands = useMemo(() => createEditorCommands({
    items: () => session.state.doc.shapes,
    replace: (shapes, { coalesceKey }) => write({ ...session.state.doc, shapes }, coalesceKey),
    selection,
    identify: (shape) => shape.id,
    clone: (shape) => ({ ...shape, id: nextId(), x: Math.min(WORLD.width, shape.x + 24), y: Math.max(0, shape.y - 24) }),
  }), [selection, write]);
  useEffect(() => { selection.retain((id) => doc.doc.shapes.some((shape) => shape.id === id)); }, [doc.doc, selection]);

  const presentation = useMemo(() => createPresentation({ element: root.current ?? undefined }), []);
  useEffect(() => () => presentation.destroy(), [presentation]);

  const test = useCallback((present = false) => {
    setPresenting(present);
    setPaused(false);
    setRates(null);
    setEpoch((n) => n + 1);
    setMode("play");
    root.current?.focus();
  }, []);
  const leave = useCallback(() => { setMode("edit"); setPresenting(false); }, []);
  const undo = useCallback(() => { const prev = history.undo(); if (prev) session.update(prev); }, [history]);
  const redo = useCallback(() => { const next = history.redo(); if (next) session.update(next); }, [history]);
  const addShape = useCallback((kind, point) => {
    const shape = kind === "ball" ? ball(point.x, point.y, 20, COLORS[session.state.doc.shapes.length % COLORS.length]) : box(point.x, point.y, 60, 40, COLORS[session.state.doc.shapes.length % COLORS.length]);
    commands.add(sanitizeShape(shape, session.state.doc.shapes.length), { select: true });
    say(`Added a ${kind}`);
  }, [commands, say]);

  const keymap = useMemo(() => {
    const editing = () => modeRef.current === "edit";
    const bindings = [
      ...shellBindings({
        mode: () => modeRef.current,
        undo, redo,
        deleteSelected: () => { const n = commands.remove(); if (n) say(`Deleted ${n} shape${n === 1 ? "" : "s"}`); },
        duplicateSelected: () => { const copies = commands.duplicate(); if (copies.length) say(`Duplicated ${copies.length}`); },
        rotate: (degrees) => commands.update((shape) => ({ ...shape, angle: ((shape.angle + degrees + 540) % 360) - 180 }), { reason: "rotate" }),
        nudge: (dx, dy) => commands.update((shape) => ({ ...shape, x: clamp(shape.x + dx, 0, WORLD.width, shape.x), y: clamp(shape.y + dy, 0, WORLD.floor, shape.y) }), { reason: "nudge" }),
        selectTool: () => setTool("select"),
        deselect: () => { if (toolRef.current !== "select") setTool("select"); else selection.clear(); },
        fullscreen: () => { void presentation.toggle(); },
        test: () => test(false),
        present: () => test(true),
        leave,
        togglePause: () => setPaused((p) => !p),
        stepOnce: () => playHost.current?.stepOnce(),
        restart: () => test(false),
        toggleRates: () => settings.set("showRates", !settings.get("showRates")),
        toggleSound: () => settings.set("soundOn", !settings.get("soundOn")),
        toggleHelp: () => setHelpOpen((open) => !open),
      }),
      { code: "KeyB", label: "B", description: "Box tool: click the table to add a box", group: "Tools", when: editing, run: () => setTool("box") },
      { code: "KeyO", label: "O", description: "Ball tool: click the table to add a ball", group: "Tools", when: editing, run: () => setTool("ball") },
    ];
    const conflicts = keymapConflicts(bindings);
    if (conflicts.length) throw new Error(`A tool key shadows a standard one: ${conflicts.map((c) => c.chord).join(", ")}`);
    return createKeymap(bindings);
  }, [undo, redo, commands, selection, presentation, test, leave, say]);
  // The page is long and the set sits in the middle of it: its keys belong
  // to it only while the pointer or the focus is inside.
  useShellKeymap(keymap, { enabled: active || presenting });

  const primary = commands.primaryItem();
  const selectedCount = selection.size;

  const palette = (
    <>
      <RailSection title="Tools">
        <div className="stack-tools">
          {[["select", "Select", "V"], ["box", "Box", "B"], ["ball", "Ball", "O"]].map(([id, label, key]) => (
            <button key={id} type="button" className={tool === id ? "is-on" : ""} aria-pressed={tool === id} onClick={() => setTool(id)}>{label} <kbd>{key}</kbd></button>
          ))}
        </div>
        <p className="shell-setting-note">{tool === "select" ? "Click a shape to select it, drag to move it; Shift adds to the selection." : `Click the table to add a ${tool}.`}</p>
      </RailSection>
      <RailSection title="Shapes">
        {doc.doc.shapes.length === 0 ? <p className="shell-setting-note">Nothing on the table yet. Pick a tool and click.</p> : (
          <ul className="stack-list">
            {doc.doc.shapes.map((shape) => (
              <li key={shape.id}>
                <button type="button" className={selection.has(shape.id) ? "is-on" : ""} onClick={(event) => (event.shiftKey ? selection.toggle(shape.id) : selection.set([shape.id]))}>
                  <span className="stack-swatch" style={{ background: shape.color }} />{shape.kind} {shape.fixed ? "(fixed)" : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
      </RailSection>
    </>
  );

  const inspector = (
    <>
      <RailControls label="Inspector" />
      <RailSection title={selectedCount > 1 ? `${selectedCount} selected` : "Shape"} reveal={Boolean(primary)}>
        {primary ? (
          <FieldsPanel
            schema={SHAPE_FIELDS}
            document={primary}
            onChange={(key, value) => commands.update((shape) => (shape.id === primary.id ? SHAPE_FIELDS.apply({ ...shape }, key, value) : shape), { coalesceKey: `${key}:${primary.id}`, reason: "field" })}
          />
        ) : <p className="shell-setting-note">Select a shape to edit it.</p>}
      </RailSection>
      <RailSection title="Stack">
        <FieldsPanel schema={STACK_FIELDS} document={doc.doc} onChange={(key, value) => write(STACK_FIELDS.apply({ ...doc.doc }, key, value), key)} />
        <p className="shell-setting-note">{describe(doc.doc)}</p>
      </RailSection>
    </>
  );

  const modes = mode === "edit" ? (
    <>
      <button type="button" disabled={!history.canUndo} onClick={undo} aria-keyshortcuts="Control+Z">Undo</button>
      <button type="button" disabled={!history.canRedo} onClick={redo} aria-keyshortcuts="Control+Shift+Z">Redo</button>
      <button type="button" className="studio-save" onClick={() => test(false)} aria-keyshortcuts="T">Test</button>
      <button type="button" onClick={() => test(true)} aria-keyshortcuts="Shift+T">Present</button>
      <button type="button" onClick={() => setHelpOpen(true)} aria-keyshortcuts="F1">Help</button>
      <button type="button" onClick={() => setSettingsOpen(true)}>Settings</button>
    </>
  ) : (
    <>
      <button type="button" onClick={() => setPaused((p) => !p)} aria-keyshortcuts="P">{paused ? "Carry on" : "Pause"}</button>
      <button type="button" onClick={() => test(false)} aria-keyshortcuts="Enter">Again</button>
      <button type="button" onClick={leave} aria-keyshortcuts="Escape">Back to the editor</button>
    </>
  );

  const hint = mode === "play"
    ? `${paused ? "Paused. " : ""}Click the table to blast · Esc back · P pause · . step · Enter again · F8 rates`
    : status;

  return (
    <div
      ref={root}
      className="stack-set"
      tabIndex={-1}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setActive(false); }}
    >
      <Shell
        title="Stack Construction Set"
        bar={<DocumentBar session={session} describe={describe} samples={SAMPLES} notify={say} />}
        modes={modes}
        presenting={presenting}
        playing={mode === "play"}
        status={hint}
        textScale={preferences.textScale}
      >
        {mode === "edit" ? (
          <Workspace settings={settings} palette={palette} inspector={inspector} stageMin={320}>
            <EditStage
              shapes={doc.doc.shapes}
              selection={selection}
              selectionEpoch={selection.ids.join()}
              tool={tool}
              onAdd={addShape}
              onSelect={(id, extend) => { if (!id) { if (!extend) selection.clear(); return; } if (extend) selection.toggle(id); else if (!selection.has(id)) selection.set([id]); else selection.set(selection.ids, id); }}
              onDrag={(dx, dy) => commands.update((shape) => ({ ...shape, x: clamp(shape.x + dx, 0, WORLD.width, shape.x), y: clamp(shape.y + dy, 0, WORLD.floor, shape.y) }), { coalesceKey: `drag:${selection.ids.join()}`, reason: "drag" })}
              onDragEnd={() => history.breakCoalescing()}
            />
          </Workspace>
        ) : (
          <div className="stack-play-area">
            <PlayStage document={doc.doc} preferences={preferences} paused={paused} epoch={epoch} host={playHost} onRates={setRates} onStatus={say} />
            {preferences.showRates && rates ? <output className="stack-rates">{rates.fps} fps · {rates.sps} steps/s{rates.left ? ` · ${rates.left} off the table` : ""}</output> : null}
          </div>
        )}
      </Shell>
      {helpOpen ? (
        <HelpSheet
          keymap={keymap}
          prepend={SHELL_DOCUMENT_SHORTCUTS}
          groups={[{ title: "On the table", rows: [{ label: "Click", description: "While testing: a blast where you click" }] }]}
          onClose={() => setHelpOpen(false)}
        />
      ) : null}
      {settingsOpen ? (
        <SettingsSheet settings={settings} onClose={() => setSettingsOpen(false)}>
          <section>
            <h3>This set</h3>
            <label className="shell-setting">
              <span>Blast strength</span>
              <input type="range" min={100} max={2000} step={50} value={preferences.blast} aria-label="Blast strength" onChange={(event) => settings.set("blast", Number(event.target.value))} />
            </label>
            <p className="shell-setting-note">How hard a click shoves the stack while it is being tested: {preferences.blast}.</p>
          </section>
        </SettingsSheet>
      ) : null}
    </div>
  );
}

// -- mount ---------------------------------------------------------------------------

const launcherRoot = document.getElementById("shell-launcher");
if (launcherRoot) createRoot(launcherRoot).render(<LauncherDemo />);

const setRoot = document.getElementById("shell-demo");
if (setRoot) {
  // A shared stack in the address opens straight into the editor.
  try {
    const shared = format.readShareFromLocation();
    if (shared.document) session.openDocument(shared.document, { force: true });
    else if (session.hasDraft()) session.restoreDraft();
    else session.openDocument(SAMPLES[0].document, { force: true, dirty: false });
  } catch {
    session.openDocument(SAMPLES[0].document, { force: true, dirty: false });
  }
  createRoot(setRoot).render(<StackConstructionSet />);
}
