// Generated AGENTS.md for projects created by the GameBase Project Builder.
//
// The feature list, prerequisites, caveats, and demo ownership come from the
// catalog. The API names come from the same runnable recipes the builder emits,
// so the agent guide cannot quietly teach a different starting surface than the
// examples beside it.

import { createDemoFiles } from "./demo-recipes.mjs";
// The public copy of the repository, which asks for no account: the one
// address a generated project can give an agent for GameBase's own guide.
import { REPOSITORY, REPOSITORY_BRANCH } from "../site-nav.mjs";

const SUPPLEMENTAL_IMPORTS = {
  "coop.session": [
    { module: "@ccllc/coop-testkit", names: ["Link", "createMatch", "expectHealthy"] },
  ],
};

export const FEATURE_AGENT_NOTES = {
  "arcade.foundation": "Drive gameplay from createLoop's fixed update; draw through createDisplay. Keep wall-clock presentation out of deterministic state.",
  "arcade.input": "Call input.poll() once per fixed tick, then read isDown/pressed/released or axis pairs. Build independent movement and aim vectors from those pairs. Virtual controls use hold or setAxis and therefore share the same actions as keyboard and gamepad. For controls a player can change, make createBindings({ input, namespace }) beside the input and show createControlsScreen({ bindings }); never rebuild the input from saved keys or fix pad buttons in code.",
  "arcade.settings": "defineSettings returns get/all/set/patch/reset/reload/subscribe helpers. Treat available=false as a real persistence failure and offer export rather than claiming the save succeeded.",
  "arcade.scores": "defineScoreboard keeps a top-N table on a storage key the game owns. Ask rankFor/qualifies before prompting for initials, submit at the end of a run — never inside a deterministic step — render from top(), and surface available=false honestly as a single-session board.",
  "arcade.documents": "defineFormat owns validation, migration, serialization, downloads, and share links; defineLibrary owns named saves and drafts. Catch DocumentError at the user boundary.",
  "arcade.skins": "Use one validated Skin for both DOM variables and skinCanvasColors. Never let canvas colours drift into a second theme definition.",
  "arcade.sfx": "Resume audio from a user gesture. createSfxPlayer caches playback; createSfxRenderer can render off-thread; format helpers keep effects portable data rather than audio assets.",
  "arcade.song": "A song is a SongDefinition document: tones, tracks, patterns of notes, clips on a timeline, in ticks of 96 to the beat. For a level's fixed theme, renderSong(song, { sampleRate, loop: true }) returns a seamless buffer and a createMusic track takes it as render instead of src. createSongPlayer streams a song that changes while it plays and takes live keys through noteOn/noteOff. Resume audio from a user gesture; both are presentation and belong outside the deterministic step. songToMidi and midiToSong are the Standard MIDI File edges; defineSongFormat is the .song.json file.",
  "arcade.midi": "createMidiPlayer plays a Standard MIDI File as written, tempo changes and sustain pedal included: await load(url, File or bytes) — it never rejects, check result.ok — then play/pause/stop/seek in seconds, loop and volume as properties. Call resume or play from a user gesture. It is presentation: drive it from outside the deterministic step. A MIDI file carries no sound, so parts play on the built-in tones by General MIDI family; pass tones to choose instruments. For a level's fixed theme hand createMusic a track { render: (rate) => renderMidi(bytes, { sampleRate: rate, loop: true }) } instead. Pass an existing createSongPlayer as player to share one audio context. midiToSong is a different thing: an import for editing that keeps only the first tempo.",
  "arcade.music": "Music is presentation: map level or game state to a track name outside the deterministic step. Call playFor at every level start — a piece already sounding is a no-op — assign null for deliberate silence, resume from a user gesture, and pass real audio files by URL as tracks.",
  "arcade.physics": "Step the world from a fixed-timestep loop and render world.bodies yourself. Restart by rebuilding the world from your own layout data. Drive sounds, effects, and game rules like explosives from drainEvents — contact events carry the hit's impulse — and never mutate physics from inside a render.",
  "arcade.burst": "createBurstPreset or your own document, then createBurstRuntime + advanceBurst per frame and drawBurst to paint it. Fire bursts from drained events, never inside the deterministic step -- they are presentation and may differ between players. Pass pixelGrid and palette for era art, bakeBurstSheet for a texture, burstToSvg to export.",
  "arcade.hud": "createHudPreset or a document the designer saved, then mountHud over the canvas once and hud.update({ score, lives, … }) from the render pass after each step -- never inside it. Values are keyed by field id; an unknown id is reported as hud.unknown-field. Restyle through the --hud-* tokens or the document's css over the HUD_HOOKS contract; defineHudFormat saves and shares it.",
  "arcade.render": "Draw original-engine pixels to a fixed-size source canvas, then call createPixelPresenter.present outside the deterministic step. Choose source-scanlines for source-row bands, display-scanlines for physical display bands, lcd-grid for pixel-cell gaps, or crt for the opt-in tube (beam, halation, curvature, scaled by crtAmount; present every frame so it animates); auto falls back to nearest-neighbour Canvas2D, where crt is a still approximation. Cache only pixels that share a complete key. Layer and tile caches expose invalidate; a SpriteCache key must include every value that changes the baked result.",
  "arcade.patterns": "Advance the authored pattern and its projectiles inside the fixed simulation. The runtime is deterministic and headless; the game still owns collision and drawing.",
  "arcade.telemetry": "Telemetry is opt-in. Set an endpoint and retention policy deliberately, attach a performance monitor when useful, and flush on lifecycle boundaries.",
  "genre.shmup": "createWorld owns deterministic shooter state and step. Feed it normalized input and render world.state separately; use recorder/replay APIs when reproducibility matters.",
  "genre.runnjump": "normalizeGame then createStage/createCampaign. Feed PadInput to step and draw stage state elsewhere; tile, actor, feel, camera, document, and replay helpers share this entry point.",
  "genre.cannon": "createSiege normalizes its level and owns the round: materials, damage, TNT chains, targets, turns, score, outcome. Feed one CannonInput per seat — quantize aim at the edge, its magnitude is the charge — then render siege.physics.bodies via blockInfo/blockHealth and answer drainEvents outside the step.",
  "genre.maze": "createMaze normalizes and repairs its level, then owns the round: lane movement, bombs, same-tick chains, lingering flames, drops, rule-driven enemies, and the outcome (won, lost or draw: co-op clears the enemies, versus is the last seat standing). There is no exit tile. Feed one MazeInput per seat — snap keys through stickFromKeys at the edge — then draw tiles()/state and answer drainEvents outside the step.",
  "genre.patrol": "createRide normalizes and repairs its course, then owns the ride: the ground as a heightfield polyline, a rigid chassis on spring-damper wheels, tyres with a real friction limit, craters and mines, two guns, waves woken by the camera, lives and a clock. Feed one WheelsInput per seat -- snap drive and lean through stickFromKeys at the edge, because the replay recorder quantizes analogue channels -- then draw ride.terrain and state, and answer drainEvents outside the step.",
  "genre.trials": "The same createRide and the same solver as genre.patrol, with a different course document: vector ramps, gaps that need real speed, checkpoints, and a landing-angle tolerance. Air control is not scripted -- spinning a wheel up pushes back on the chassis, so throttle rotates the nose up and brake drops it. Every driver number is an acceleration (px/s^2, rad/s^2), not a torque.",
  "genre.circuit": "createRace normalizes and repairs its track, then owns the race: the route as one closed centreline with a width, a car on two friction-limited axles, walls, ramps, pits, zippers, oil, pickups, missiles and bombs, laps, positions and the finish. The computer field is part of the simulation -- racingDriverInput is asked for every CPU car at the top of each step -- so it rolls back and syncs for free. Feed one RacingInput per seat -- snap steer and drive through stickFromKeys at the edge, because the replay recorder quantizes analogue channels -- then draw race.route and state, and answer drainEvents outside the step.",
  "genre.tabletop": "The same createRace and the same solver as genre.circuit, with a different track document: an open route on a table whose edge is a drop, a leaf gap jumped off ramps, pushable clutter as props, and no weapons. rules.mode \"elimination\" is the shared-screen head-to-head: state.camera is simulation there, and a car outside rules.view is out of the round. Every driver number is an acceleration or a speed (px/s^2, px/s), never a force.",
  "genre.topdown":"createRun normalizes its world and owns the run: movement, the strike arc, spells through patterns, seeded dice in the snapshot, rooms and doors, waves, and both camera models. Rooms are rectangles over the tile grid, so a dungeon and a free field are one document. Feed one TopdownInput per seat, draw tiles()/state, and answer drainEvents outside the step.",
  "coop.determinism": "Put RandomState inside the simulation snapshot. Quantize and pack input before the session, and build fingerprints from every outcome-relevant field.",
  "coop.session": "Supply createCoop with localInput, start, step, and isFinished hooks. Run createMatch/expectHealthy from the dev-only testkit before trusting a relay deployment.",
  "coop.rollback": "Add snapshot, restore, and fingerprint to the same createCoop hooks. Snapshots must be deep and complete; prediction changes responsiveness, never the final answer.",
  "coop.replay": "Enable session recording only when needed, then use replayMatch and firstDivergence to reproduce a run or locate where a desync began. Recordings grow for the whole match.",
  "coop.spectate": "createSpectator runs the same simulation from two received input streams and never sends player input. A watcher must join early because the relay retains no old match history.",
  "studio.sprites": "Keep the sprite document in host state and pass controlled value/onChange/onSave callbacks. Import Studio CSS once; persistence and file ownership remain the host's job. SpriteStudio dispatches on asset.kind across three kinds: raster is a pixel grid of colour strings, image is a full-resolution picture carried as a base64 data URL, vector is shapes. Import png/jpg/gif/webp into either raster kind -- into the grid it is downsampled and quantized, into an image it is kept at full size. An animated GIF decodes to all its frames: pictureToAnimation turns one into image assets plus an AnimationClip.",
  "studio.animations": "An AnimationSet is clips over sprite ids plus `states`, which says which clip a game state plays -- bind one when the clip is named something the simulation never says, and set `fallback` for the states nothing covers. AnimationStudio composes the frames (add, reorder, duplicate, per-frame duration and flips, three loop modes) and binds the states; pass `states` so it offers your game's own vocabulary. At play time keep a state name and how long it has been true, then call `drawAnimationState` from @ccllc/studio/render, or `animationFrameAt` if you draw the frame yourself. Both are pure, so a rollback re-asking gets the same answer.",
  "studio.tilesets": "TilesetStudio edits the same TilesetDef consumed by 2DRunNJump. Tile indices are persistent level references, so append definitions instead of reordering them.",
  "studio.patterns": "BulletPatternStudio edits the same definition advanced by the runtime. Keep preview-only React state out of the saved pattern document.",
  "studio.sfx": "SfxStudio edits a controlled SfxDefinition; createSfxPlayer auditions the same document. Resume audio on a gesture and keep worker deployment visible in production checks.",
  "studio.music": "MusicStudio edits a controlled SongDefinition and returns the edited copy through onApply; the host persists it. It plays through createSongPlayer, so the designer and the game render the same samples. createMidiInput from @ccllc/arcade/platform is how it hears a MIDI keyboard — call connect from a click and show its error value, since Web MIDI is absent in Safari and needs a secure origin. The edits it is made of (putNote, moveNotes, quantizePattern, addClip and the rest) are exported for a host that wants its own sequencer.",
  "studio.fields": "defineFields is the schema and FieldsPanel is its controlled React surface. Apply changes through the schema so coercion and nested-path writes stay consistent.",
  "studio.shell": "Shell is the frame: title, DocumentBar in `bar`, the mode buttons with Help and Settings last, the status line, and `presenting` for a chrome-free stage. Workspace lays palette | stage | inspector out of a defineShellSettings store. Build the keymap from shellBindings with only the actions the set has, add the set's own bindings beside them, and assert keymapConflicts is empty; HelpSheet renders that same keymap. The shared keys mean the same in every GameBase set -- D duplicates, F is full screen, 0 fits, T tests, Shift+T presents, Esc comes back -- so give a set's own action a free key rather than a new meaning for one of those.",
};

function parseImports(source) {
  const imports = new Map();
  const add = (module, names) => {
    const current = imports.get(module) ?? new Set();
    for (const name of names) current.add(name);
    imports.set(module, current);
  };

  for (const match of source.matchAll(/import\s+\{([\s\S]*?)\}\s+from\s+"([^"]+)";/g)) {
    const names = match[1]
      .split(",")
      .map((name) => name.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0])
      .filter(Boolean);
    add(match[2], names);
  }
  for (const match of source.matchAll(/import\s+"([^"]+)";/g)) add(match[1], ["side-effect import"]);
  return imports;
}

function apiMap(catalog) {
  const demos = catalog.features.map((feature) => ({
    featureId: feature.id,
    id: feature.demo.id,
    label: feature.label,
    summary: feature.summary,
  }));
  const files = createDemoFiles({ selection: { shell: { id: "vite-ts" }, caveats: [] }, demos });
  const result = new Map();

  for (const feature of catalog.features) {
    const prefix = `demos/${feature.demo.id}/demo.`;
    const source = files.find((file) => file.path.startsWith(prefix));
    if (!source) throw new Error("No demo source available for agent guidance: " + feature.id);
    const imports = parseImports(source.content);
    for (const extra of SUPPLEMENTAL_IMPORTS[feature.id] ?? []) {
      const current = imports.get(extra.module) ?? new Set();
      for (const name of extra.names) current.add(name);
      imports.set(extra.module, current);
    }
    result.set(feature.id, imports);
  }
  return result;
}

function bulletList(items, empty = "- None.") {
  return items.length > 0 ? items.map((item) => "- " + item).join("\n") : empty;
}

function escapeMarkdown(value) {
  return String(value).replace(/([\\`*_{}\[\]()<>#+.!|])/g, "\\$1");
}

function dependencyLabel(value, catalog) {
  if (value.startsWith("feature:")) {
    const id = value.slice("feature:".length);
    return catalog.features.find((feature) => feature.id === id)?.label ?? id;
  }
  return catalog.requirements.find((requirement) => requirement.id === value)?.label ?? value;
}

function featureStatus(feature, selection, { legacy }) {
  if (selection.requestedFeatures.some((item) => item.id === feature.id)) {
    return legacy ? "SELECTED — implemented in this preset" : "SELECTED — demo generated";
  }
  if (selection.automaticFeatures.some((item) => item.id === feature.id)) return "ADDED AUTOMATICALLY — no surprise demo";
  return "AVAILABLE — not included in this project";
}

function featureSection(feature, imports, catalog, selection, { legacy }) {
  const importLines = [...imports.entries()].map(([module, names]) =>
    `\`${module}\`: ${[...names].map((name) => `\`${name}\``).join(", ")}`,
  );
  const prerequisites = feature.requires.map((value) => dependencyLabel(value, catalog));
  const caveats = feature.caveats
    .map((id) => catalog.caveats.find((item) => item.id === id)?.text)
    .filter(Boolean);
  const selectedDemo = selection.demos.find((demo) => demo.featureId === feature.id);
  const demo = legacy && selectedDemo
    ? "implemented directly by [`src/main.ts`](./src/main.ts) and the generated relay host"
    : selectedDemo
    ? `[\`demos/${selectedDemo.id}/\`](./demos/${selectedDemo.id}/index.html)`
    : `not generated; select \`${feature.id}\` in the builder to add \`demos/${feature.demo.id}/\``;

  return `### ${feature.label} — \`${feature.id}\`

**${featureStatus(feature, selection, { legacy })}**

${feature.summary}

Public starting surface:

${bulletList(importLines)}

How to use it: ${FEATURE_AGENT_NOTES[feature.id]}

- Build profiles: ${feature.supportedShells.map((id) => `\`${id}\``).join(", ")}.
- Prerequisites: ${prerequisites.length > 0 ? prerequisites.join("; ") : "none"}.
- Runnable guide: ${demo}.
${caveats.length > 0 ? `- Keep in mind: ${caveats.join(" ")}\n` : ""}`;
}

function selectedFeatureLines(selection, { legacy }) {
  const requested = selection.requestedFeatures.map((feature) => {
    const demo = selection.demos.find((item) => item.featureId === feature.id);
    return legacy
      ? `**${feature.label}** (\`${feature.id}\`) — implemented directly in [\`src/main.ts\`](./src/main.ts) and [\`host/\`](./host/)`
      : `**${feature.label}** (\`${feature.id}\`) — [open demo](./demos/${demo.id}/index.html)`;
  });
  const automatic = selection.automaticFeatures.map((feature) =>
    `**${feature.label}** (\`${feature.id}\`) — required by ${feature.requiredBy.map((id) => `\`${id}\``).join(", ")}`,
  );
  return { requested, automatic };
}

/** Produce the instruction file an implementation agent reads before editing a generated game. */
export function createAgentGuide({ catalog, selection, project, legacy = false, links = null }) {
  const featureIds = catalog.features.map((feature) => feature.id).sort();
  const noteIds = Object.keys(FEATURE_AGENT_NOTES).sort();
  if (JSON.stringify(featureIds) !== JSON.stringify(noteIds)) {
    throw new Error("Agent guidance must cover every catalog feature exactly once.");
  }

  const apis = apiMap(catalog);
  const selected = selectedFeatureLines(selection, { legacy });
  const hasRelay = selection.packages.some((pkg) => pkg.ecosystem === "nuget");
  const groups = catalog.groups.map((group) => {
    const features = catalog.features.filter((feature) => feature.group === group.id);
    return `## ${group.label}\n\n${group.description}\n\n${features.map((feature) => featureSection(feature, apis.get(feature.id), catalog, selection, { legacy })).join("\n")}`;
  }).join("\n");
  const selectedCaveats = selection.caveats.map((item) => `**${item.level} · ${item.kind}:** ${item.text}`);

  return `# Agent instructions for ${escapeMarkdown(project.name)}

This file was generated by the GameBase Project Builder. It is the fast route
for an agent building the game in this folder. Human instructions still win.
Use public package entry points and ${legacy ? "the complete generated sample" : "the generated demos"};
do not copy private GameBase repository source into this project.

It is a snapshot: it describes GameBase as it was when this folder was
generated, and only the features in the catalog that day. GameBase's own guide
for agents is kept current and holds what this file leaves out — which piece
to reach for when, and the rules behind the architecture section below. Read
it at <${REPOSITORY}/blob/${REPOSITORY_BRANCH}/AGENTS.md>${links ? `, or as \`AGENTS.md\` in the clone at \`${links.root}\`` : ""}
before adding a GameBase feature this project did not start with.

## Start here

1. ${legacy ? "This is the historical co-op preset. Read `src/sim.ts`, `src/input.ts`, `src/main.ts`, and `host/` in that order." : "Read [`builder-selection.json`](./builder-selection.json) for the exact choices and consequences that created this folder."}
2. Read [\`README.md\`](./README.md), [\`package.json\`](./package.json), and ${legacy ? "the simulation and session files named above" : "the directly selected demos below"}.
3. ${links ? `GameBase is linked from the local clone at \`${links.root}\`, by path: no feed and nothing to authenticate. The README says what a link needs. Run each command separately:` : "Authenticate this machine if necessary, then run each command separately:"}

   \`npm install\`

   \`npm test\`

   \`npm run dev\`

4. Before handing work back, run \`npm test\` and \`npm run build\`. ${hasRelay ? "For co-op changes, run `npm run test:sim` before `npm run test:match`, then smoke-test `npm run serve`." : "Do not add a server unless a selected capability actually needs one."}

The ${legacy ? "preset" : "automatic"} build profile is **${selection.shell.label}** (\`${selection.shell.id}\`): ${selection.shell.reason}

## What this project selected

Direct choices — ${legacy ? "these are implemented in the complete preset" : "these own runnable teaching pages"}:

${bulletList(selected.requested)}

Prerequisites added by the resolver:

${bulletList(selected.automatic)}

Consequences that remain true after generation:

${bulletList(selectedCaveats)}

## How to turn the starter into a game

${legacy ? "- Begin with `src/sim.ts`; change and test the deterministic game before changing `src/main.ts` or the relay host." : "- Start from one directly selected demo, understand it, then move only the needed behavior into a small `src/` module. Do not combine every demo into one large entry point."}
- Keep reusable simulation/state code independent of the DOM. Let browser code translate controls into small inputs and render state after fixed updates.
- Import only package roots and documented exported subpaths such as \`@ccllc/arcade/core\`; never reach into \`node_modules\` with relative paths.
${legacy ? "- Treat `src/`, its tests, and the root README as executable documentation for this preset; use the feature map below when adding another capability." : "- Treat the generated demo beside each feature as executable documentation. Its page explains the workflow and its source shows a supported public import."}
- Keep URLs relative, keep credentials out of the repository, and do not make installation or authentication an implicit side effect of a build script.
- Add focused tests under \`tests/\`. Test simulation without a browser whenever possible; use browser checks for focus, gestures, rendering, assets, and audio.
- When the type declarations and this summary differ, the installed package declaration is authoritative. After install, inspect \`node_modules/@ccllc/*/**/*.d.ts\` and the package README for complete signatures.

## Architecture rules

**Simulation decides what happens.** Positions, health, collisions, scoring,
cooldowns, spawns, RNG, and win conditions belong in fixed-timestep state.

**Presentation decides what it looks or sounds like.** Canvas drawing, DOM,
particles, camera smoothing, audio, interpolation, and screen shake stay out of
the deterministic step. A rollback can repeat a simulation tick; it must not
repeat a sound or particle side effect.

**Input is data.** Poll devices at the browser edge, quantize when agreement
matters, and pass a compact input object into the simulation. Do not let game
rules read live keys, the wall clock, network responses, or \`Math.random()\`.

**Documents own their format.** Use the format, normalization, migration, and
library APIs instead of scattering parsing or localStorage access through UI.

**Editors are controlled hosts.** Studio edits copies and returns changes. The
game owns React, current document state, save behavior, file I/O, and the one
global Studio stylesheet import.

**Co-op is proven before it is networked.** Snapshot every outcome-relevant
field, including RNG. A compatibility token changes whenever rules change. The
dev-only testkit must prove two clients agree over latency and jitter.

## Complete feature and public-API map

The list below contains every product-level feature currently offered by the
builder, including features not selected for this project. “Public starting
surface” is the API exercised by the generated runnable recipe—not every
lower-level export. Read the installed \`.d.ts\` files for the complete contract.

${groups}
## Agent completion checklist

- The game starts from \`npm run dev\` and production output builds with \`npm run build\`.
- \`npm test\` passes; simulation behavior has direct tests.
- Every new import is a public package export.
- Browser controls have visible instructions and focus; audio begins from a user gesture.
- Simulation and presentation remain separate.
- Saved documents are normalized/versioned, and failed persistence is visible.
- Co-op snapshots are deep and complete, tokens reflect rules, and bad-link tests pass.
- No credential, generated dependency folder, or machine-specific absolute path is committed.${links ? "\n- GameBase stays a link. Never copy a package's source out of the clone into this project; change it in the clone, where every game sees it." : ""}
`;
}
