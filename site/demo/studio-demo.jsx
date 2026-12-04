// The live demo on site/studio.html: all three editors, the animation
// designer over a character that actually plays what it authors, a host that
// owns its own documents, and the render subpath drawing the results -- which
// makes this file double as the smallest complete consumer of @ccllc/studio.
// If writing something here feels awkward, the package is what needs the fix.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimationStudio, SpriteStudio, makeId } from "@ccllc/studio";
import { drawAnimationState, drawSpriteAsset, imageAssetElement } from "@ccllc/studio/render";
import { clipForState, normalizeAnimationSet } from "@ccllc/arcade/sprite";
import "@ccllc/studio/styles.css";

// Seeded, not blank: an empty canvas demos nothing, and the whole point of
// the document format is that sprites are data -- so here is the data.
const seedRaster = () => {
  const width = 16;
  const pixels = Array(width * width).fill("");
  const ink = (x, y, colour) => { pixels[y * width + x] = colour; };
  // A little twin-prong ship, drawn symmetrically.
  for (let y = 4; y < 12; y += 1) { ink(7, y, "#42f5ec"); ink(8, y, "#42f5ec"); }
  for (let x = 4; x < 12; x += 1) { ink(x, 9, "#2a9d9a"); }
  ink(6, 3, "#ff45df"); ink(9, 3, "#ff45df");
  ink(5, 11, "#f8f06b"); ink(10, 11, "#f8f06b");
  return { id: makeId(), name: "Demo Raster", kind: "raster", width, height: width, pixels };
};

const seedVector = () => ({
  id: makeId(),
  name: "Demo Vector",
  kind: "vector",
  width: 256,
  height: 256,
  shapes: [
    { id: makeId(), type: "ellipse", x: 48, y: 88, w: 160, h: 80, fill: "#12313a", stroke: "#42f5ec", strokeWidth: 6, rotation: 0 },
    { id: makeId(), type: "rect", x: 96, y: 60, w: 64, h: 64, fill: "#6d2d48", stroke: "#ff45df", strokeWidth: 6, rotation: 45 },
    { id: makeId(), type: "line", x: 48, y: 200, w: 160, h: 0, fill: "transparent", stroke: "#f8f06b", strokeWidth: 6, rotation: 0 },
  ],
});

// The third kind, seeded the only honest way: drawn, then encoded. Embedding
// a base64 blob here would demo a string rather than the pipeline, and the
// pipeline is the thing that is new.
const seedImage = () => {
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const sky = context.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, "#0b1b2b");
  sky.addColorStop(1, "#ff45df");
  context.fillStyle = sky;
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#f8f06b";
  context.beginPath();
  context.arc(size * 0.7, size * 0.3, 26, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#12313a";
  context.beginPath();
  context.moveTo(0, size);
  context.lineTo(size * 0.35, size * 0.55);
  context.lineTo(size * 0.62, size);
  context.closePath();
  context.fill();
  return {
    id: makeId(),
    name: "Demo Image",
    kind: "image",
    width: size,
    height: size,
    data: canvas.toDataURL("image/png"),
  };
};

// -- the animated half ------------------------------------------------------
//
// A walker, drawn rather than embedded, for the reason the image asset above
// is drawn. Each pose is a 16x16 pixel grid -- a real RasterSpriteAsset --
// and the clips below reference those by id, which is all an AnimationFrame
// ever holds.

const WALKER_SIZE = 16;

/**
 * One pose. `legs` swings the feet, `arms` the hands, `crouch` drops the
 * body and `tuck` pulls the knees up: four numbers are enough for a walk, a
 * jump and a breath.
 */
const walkerPose = (name, { legs = 0, arms = 0, crouch = 0, tuck = false } = {}) => {
  const size = WALKER_SIZE;
  const pixels = Array(size * size).fill("");
  const ink = (x, y, colour) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px >= 0 && px < size && py >= 0 && py < size) pixels[py * size + px] = colour;
  };
  const skin = "#f8f06b";
  const suit = "#42f5ec";
  const dark = "#2a9d9a";
  const top = 1 + crouch;
  // head, with one eye so a mirrored frame reads as turned around
  for (let y = top; y < top + 3; y += 1) for (let x = 6; x < 10; x += 1) ink(x, y, skin);
  ink(9, top + 1, "#12313a");
  // body
  for (let y = top + 3; y < top + 8; y += 1) for (let x = 6; x < 10; x += 1) ink(x, y, suit);
  // arms, swinging opposite the legs -- which is what makes a walk read as one
  for (let step = 0; step < 3; step += 1) {
    ink(5 - step * 0.4, top + 4 + step + arms * step, dark);
    ink(10 + step * 0.4, top + 4 + step - arms * step, dark);
  }
  // legs
  for (let step = 0; step < 4; step += 1) {
    const knee = tuck ? Math.min(step, 2) : step;
    ink(7 - legs * step * 0.7, top + 8 + knee, suit);
    ink(8 + legs * step * 0.7, top + 8 + knee, suit);
  }
  if (!tuck) {
    ink(7 - legs * 2.8, top + 12, "#ff45df");
    ink(8 + legs * 2.8, top + 12, "#ff45df");
  }
  return { id: makeId(), name, kind: "raster", width: size, height: size, pixels };
};

/** Four walk poses, two breaths and a tuck: the sprites the clips reference. */
const seedWalker = () => [
  walkerPose("Step out", { legs: 1, arms: 1 }),
  walkerPose("Pass", { legs: 0, arms: 0 }),
  walkerPose("Step in", { legs: -1, arms: -1 }),
  walkerPose("Pass low", { legs: 0, arms: 0, crouch: 1 }),
  walkerPose("Breathe in", {}),
  walkerPose("Breathe out", { crouch: 1 }),
  walkerPose("Tuck", { legs: 0.6, arms: -1, tuck: true }),
];

/**
 * The clips, and the bindings that turn them into a character.
 *
 * The clip NAMES are deliberately title case while the states are the
 * lowercase words a simulation emits, so nothing here resolves by accident:
 * every state below finds its clip through `states`, which is the binding
 * this page is about. `fallback` catches whatever the stage has not thought
 * of -- a character that breathes is better than one that vanishes.
 */
const seedAnimation = (frames) => {
  const clip = (name, mode, indices, duration) => ({
    id: makeId(),
    name,
    mode,
    frames: indices.map((index) => ({ assetId: frames[index].id, duration })),
  });
  const walk = clip("Walk", "loop", [0, 1, 2, 3], 0.12);
  const breathe = clip("Breathe", "pingpong", [4, 5], 0.5);
  const leap = clip("Leap", "once", [6], 0.4);
  return normalizeAnimationSet({
    name: "Walker",
    clips: [walk, breathe, leap],
    states: { walk: walk.id, idle: breathe.id, jump: leap.id, fall: leap.id },
    fallback: breathe.id,
  });
};

/**
 * The stage: a character that walks, turns at the walls, and jumps when the
 * canvas is clicked. It keeps a state name and how long it has been in that
 * state -- exactly what `runnjump` hands a game as `player.anim` and
 * `player.animAge` -- and `drawAnimationState` does the rest. There is no
 * animation arithmetic on this page at all.
 */
function WalkStage({ set, assets }) {
  const canvasRef = useRef(null);
  const hero = useRef({ x: 80, vx: 52, y: 0, vy: 0, state: "walk", age: 0, facing: 1 });
  const [shown, setShown] = useState("walk");
  // Refs rather than deps: the loop starts once and reads whatever the
  // editor last saved, so saving a clip changes the character mid-stride
  // instead of restarting it.
  const sprites = useRef(new Map());
  sprites.current = new Map(assets.map((asset) => [asset.id, asset]));
  const current = useRef(set);
  current.current = set;

  const jump = () => {
    if (hero.current.y === 0) hero.current.vy = -200;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!context) return;
    let raf = 0;
    let previous = performance.now();
    const step = (now) => {
      const dt = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const walker = hero.current;

      // The simulation: a floor, a wall each side, and one impulse.
      walker.x += walker.vx * dt;
      if (walker.x < 40) { walker.x = 40; walker.vx = Math.abs(walker.vx); }
      if (walker.x > canvas.width - 40) { walker.x = canvas.width - 40; walker.vx = -Math.abs(walker.vx); }
      walker.facing = walker.vx < 0 ? -1 : 1;
      walker.vy += 560 * dt;
      walker.y = Math.min(0, walker.y + walker.vy * dt);
      if (walker.y === 0) walker.vy = 0;

      // The state, which is all an animation ever needs from a game: a name,
      // and how long it has been true.
      const next = walker.y < 0 ? (walker.vy < 0 ? "jump" : "fall") : "walk";
      if (next === walker.state) walker.age += dt;
      else { walker.state = next; walker.age = 0; setShown(next); }

      // The drawing.
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      const floor = canvas.height - 30;
      context.strokeStyle = "rgba(148, 163, 184, 0.4)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, floor + 26);
      context.lineTo(canvas.width, floor + 26);
      context.stroke();
      context.save();
      context.translate(walker.x, floor + walker.y);
      context.imageSmoothingEnabled = false;
      drawAnimationState(context, current.current, walker.state, walker.age, sprites.current, {
        extent: 64,
        flipX: walker.facing < 0,
      });
      context.restore();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const playing = clipForState(set, shown);
  return (
    <div className="walk-stage">
      <canvas
        ref={canvasRef}
        width={620}
        height={190}
        onClick={jump}
        aria-label="A character walking. Click to make it jump."
      />
      <p>
        state <strong>{shown}</strong> plays clip <strong>{playing?.name ?? "nothing"}</strong> — click to jump
      </p>
    </div>
  );
}

/** A document to read, with the megabyte of base64 elided. */
const readable = (asset) => (
  asset.kind === "image"
    ? { ...asset, data: `${asset.data.slice(0, 48)}… (${Math.round(asset.data.length / 1024)} KB)` }
    : asset
);

function AssetPreview({ asset }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const draw = () => {
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = 96 * dpr;
      canvas.height = 96 * dpr;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, 96, 96);
      context.save();
      context.translate(48, 48);
      drawSpriteAsset(context, asset, 88);
      context.restore();
    };
    draw();
    // An image asset draws nothing until its data URL has decoded -- the
    // render subpath says so, and a game that redraws every frame never
    // notices. This card draws once, so it has to wait for the decode and
    // draw again, or it stays an empty square for good. That is what it did.
    if (asset.kind !== "image") return undefined;
    const element = imageAssetElement(asset);
    if (element.complete && element.naturalWidth > 0) return undefined;
    let live = true;
    element.decode().then(() => { if (live) draw(); }, () => { /* a picture that will not decode has nothing to show */ });
    return () => { live = false; };
  }, [asset]);
  return <canvas className="demo-preview" ref={ref} width="96" height="96" aria-label={`${asset.name} preview`} />;
}

function DemoCard({ asset, onEdit }) {
  return (
    <div className="demo-card">
      <AssetPreview asset={asset} />
      <div className="demo-card-copy">
        <strong>{asset.name}</strong>
        <small>{asset.kind.toUpperCase()} · {asset.width}×{asset.height}</small>
        <button type="button" className="btn" onClick={onEdit}>Open the {asset.kind} editor</button>
      </div>
      <details>
        <summary>The document it saved</summary>
        <pre>{JSON.stringify(readable(asset), null, 1)}</pre>
      </details>
    </div>
  );
}

function StudioDemo() {
  const [raster, setRaster] = useState(seedRaster);
  const [vector, setVector] = useState(seedVector);
  const [image, setImage] = useState(seedImage);
  const [walker, setWalker] = useState(seedWalker);
  const [animation, setAnimation] = useState(() => seedAnimation(walker));
  const [editing, setEditing] = useState(null);
  const [editingAnimation, setEditingAnimation] = useState(null);

  const save = (asset) => {
    const cards = { [raster.id]: setRaster, [vector.id]: setVector, [image.id]: setImage };
    const setter = cards[asset.id];
    // A pose edited out of the walker's own library goes back there, not
    // over one of the three cards above.
    if (setter) setter(asset);
    else setWalker((current) => current.map((entry) => (entry.id === asset.id ? asset : entry)));
    setEditing(null);
  };

  return (
    <div className="demo-grid">
      <DemoCard asset={raster} onEdit={() => setEditing(structuredClone(raster))} />
      <DemoCard asset={image} onEdit={() => setEditing(structuredClone(image))} />
      <DemoCard asset={vector} onEdit={() => setEditing(structuredClone(vector))} />

      <div className="demo-card demo-card-wide">
        <div className="demo-card-copy">
          <strong>{animation.name}</strong>
          <small>
            {animation.clips.length} clips over {walker.length} poses ·{" "}
            {Object.keys(animation.states).length} states bound
          </small>
          <div className="demo-actions">
            <button type="button" className="btn" onClick={() => setEditingAnimation(structuredClone(animation))}>
              Open the animation editor
            </button>
            <button type="button" className="btn ghost" onClick={() => setEditing(structuredClone(walker[0]))}>
              Edit a pose
            </button>
          </div>
        </div>
        <WalkStage set={animation} assets={walker} />
        <details>
          <summary>The document it saved</summary>
          <pre>{JSON.stringify(animation, null, 1)}</pre>
        </details>
      </div>

      {editing && <SpriteStudio asset={editing} onSave={save} onCancel={() => setEditing(null)} />}
      {editingAnimation && (
        <AnimationStudio
          set={editingAnimation}
          assets={walker}
          states={["idle", "walk", "run", "jump", "fall", "duck", "hurt", "dead"]}
          onSave={(next) => { setAnimation(next); setEditingAnimation(null); }}
          onCancel={() => setEditingAnimation(null)}
          onImportAssets={(frames) => setWalker((current) => [...current, ...frames])}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("studio-demo")).render(<StudioDemo />);
