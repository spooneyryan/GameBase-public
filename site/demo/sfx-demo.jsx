// The live demo on site/sfx.html: the real SfxStudio over a host that owns
// one sound document — the smallest complete consumer of the designer, the
// same role pattern-demo.jsx plays for the bullet-pattern designer. The
// synth the preview and the play button run is the package's; this host
// only keeps the document and hands it back and forth.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SfxStudio } from "@ccllc/studio";
import { SFX_PRESETS, createSfxPlayer, createSfxPreset, sfxDuration } from "@ccllc/arcade/sfx";
import "@ccllc/studio/styles.css";

// Created eagerly, opens its AudioContext lazily on first play — which is
// what keeps the browser's autoplay policy happy with no ceremony here.
const player = createSfxPlayer();

function SfxDemo() {
  const [sound, setSound] = useState(() => createSfxPreset("Coin"));
  const [open, setOpen] = useState(false);
  const [lastAction, setLastAction] = useState("seeded from the Coin preset");

  return (
    <div className="demo-card sfx-demo-host">
      <div className="demo-card-copy">
        <strong>{sound.name}</strong>
        <small>
          {sound.wave} wave · {sfxDuration(sound).toFixed(2)}s ·{" "}
          {sound.wave === "noise" ? `${sound.noiseMode} LFSR` : `${Math.round(sound.frequency)}Hz`}
        </small>
        <small>Document {lastAction}.</small>
        <div className="demo-actions">
          <label>
            Preset{" "}
            <select
              value=""
              onChange={(event) => {
                if (!event.target.value) return;
                setSound(createSfxPreset(event.target.value));
                setLastAction(`seeded from the ${event.target.value} preset`);
              }}
            >
              <option value="">choose…</option>
              {SFX_PRESETS.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <button type="button" className="btn" onClick={() => player.play(sound)}>▶ Play it</button>
          <button type="button" className="btn" onClick={() => setOpen(true)}>Open the designer</button>
        </div>
      </div>
      <details>
        <summary>The document it edits</summary>
        <pre>{JSON.stringify(sound, null, 1)}</pre>
      </details>
      {open && (
        <SfxStudio
          sound={structuredClone(sound)}
          onApply={(next) => { setSound(next); setLastAction("applied from the designer"); setOpen(false); }}
          onCancel={() => setOpen(false)}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("sfx-demo")).render(<SfxDemo />);
