// The live demo on site/patterns.html: the real BulletPatternStudio over a
// host that owns one pattern document -- which makes this file the smallest
// complete consumer of the designer, the same role studio-demo.jsx plays for
// the sprite editors. The engine the preview runs is the package's; the only
// thing this host does is keep the document and hand it back and forth.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BulletPatternStudio } from "@ccllc/studio";
import { PATTERN_PRESETS, createPatternPreset, estimateBulletPattern } from "@ccllc/arcade/shmup";
import "@ccllc/studio/styles.css";

function PatternDemo() {
  const [pattern, setPattern] = useState(() => createPatternPreset("Pendulum Sweep"));
  const [open, setOpen] = useState(false);
  const [lastAction, setLastAction] = useState("seeded from the Pendulum Sweep preset");
  const stats = estimateBulletPattern(pattern);

  return (
    <div className="demo-card pattern-demo-host">
      <div className="demo-card-copy">
        <strong>{pattern.name}</strong>
        <small>
          {pattern.spawns.filter((spawn) => spawn.enabled).length} live emitter(s) ·{" "}
          {stats.bulletsPerSecond.toFixed(0)} bullets/sec · est. {stats.maximumConcurrent} concurrent
        </small>
        <small>Document {lastAction}.</small>
        <div className="demo-actions">
          <label>
            Preset{" "}
            <select
              value=""
              onChange={(event) => {
                if (!event.target.value) return;
                setPattern(createPatternPreset(event.target.value));
                setLastAction(`seeded from the ${event.target.value} preset`);
              }}
            >
              <option value="">choose…</option>
              {PATTERN_PRESETS.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <button type="button" className="btn" onClick={() => setOpen(true)}>Open the designer</button>
        </div>
      </div>
      <details>
        <summary>The document it edits</summary>
        <pre>{JSON.stringify(pattern, null, 1)}</pre>
      </details>
      {open && (
        <BulletPatternStudio
          pattern={structuredClone(pattern)}
          onApply={(next) => { setPattern(next); setLastAction("applied from the designer"); setOpen(false); }}
          onSaveComponent={(next) => { setPattern(next); setLastAction("saved as a pattern component (in a game, this would join the level's component list)"); setOpen(false); }}
          onCancel={() => setOpen(false)}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("pattern-demo")).render(<PatternDemo />);
