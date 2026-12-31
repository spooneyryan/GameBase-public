# @ccllc/arcade

The shared runtime behind the Chris and Ryan browser games. Each game had
independently solved most of this; the library is mostly promotion of whichever
implementation was already the best, not new invention.

**Plain ES modules, no build step.** Pinball Construction Set has no bundler, and
that constraint is deliberate — it is what makes the library easy to drop into
the next quick game. Types are hand-written `.d.ts` files alongside the runtime.

**If you are an agent,** this README is the reference for one package, and
the guide to read first is GameBase's [AGENTS.md](../../AGENTS.md): what
each package is for, which piece to reach for when, and the rules that
decide most questions. That link resolves in the repository. From an
installed package the same guide is at
<https://github.com/spooneyryan/GameBase-public/blob/main/AGENTS.md>,
and a project GameMaker generated has its own `AGENTS.md` beside its
`package.json`.

## Layout

Layered by dependency. `core` makes no DOM assumptions; each layer may use the
ones below it.

| Layer | Modules | Lifted from |
|---|---|---|
| `core` | `settings` `document` `library` `session` `scores` `storage` `idb-storage` `loop` `perf` `pacing` `history` `fields` `validate` `report` `trig` `stick` | SpeegeBall's settings model, Pinball's document format, frame sampler and saved-table shelf, Starline's undo stack. `trig`, `stick` and the `scores` board are new |
| `platform` | `display` `presentation` `input` `pad-seats` `pad-nav` `controls` `touch` `audio` `music` `midi` `lifecycle` `frame-cap` `camera-gestures` | Starline's gamepad and letterboxing, Pinball's audio and blur handling, SpeegeBall's pause-on-hide. `touch` and `music` are new; `midi` is the Music Trainer's keyboard connection; `frame-cap` is the one Burrow Brawl and Carnage each wrote, `camera-gestures` is Burrow Brawl's, `pad-seats` is Pang's (Carnage copied it), `pad-nav` is Carnage's, and `controls` is the key rebinding Carnage and Burrow Brawl each wrote, with pad controls added |
| `render` | `layers` `sprites` `presenter` `motion` `view-camera` | Shared render caches (the chunked one Carnage's) and the view camera Burrow Brawl and Carnage each wrote, plus Abuse's source/display scanline distinction, generalized into a true-colour final pass with modern overlays and a Canvas2D fallback, and its original tube shader as the opt-in `crt` filter |
| `skin` | `contract` `skin` `skins` `document` | The Game Skin Lab's token contract and validator, extended to reach the canvas |
| `hud` | `contract` `format` `css` `view` `presets` `document` | The HUD designer: readouts in seven slots, style tokens as `--hud-*` variables, the author's own CSS over published hooks, mounted in a shadow root and fed values outside the step. New |
| `editor` | `selection` `commands` `keymap` `tiles` `shell` | The construction-set half of both games, headless. `tiles` is new, for the third construction set; `shell` is the one key table and preferences schema the four sets converged on, for the shell drawn once |
| `sprite` | `assets` `document` `animation` `gif` `quantize` | Promoted out of `shmup` 2026-08-22; `animation` is new, and `gif`/`quantize` arrived 2026-08-31 with the `image` asset kind |
| `patterns` | `patterns` `document` | Promoted out of `shmup` 2026-08-22. Modulated emitters for designed fire |
| `shmup` | `contract` `hitbox` `game` `formation` `movement` `damage` `world` `document` `replay` | Starline’s level model and simulation, a Game that owns its Levels and everything they share, and the shape a sprite is struck within -- circles and polygons in its own frame, or read off its picture. Re-exports `sprite` and `patterns` at their old paths |
| `runnjump` | `tiles` `contract` `equipment` `effects` `motion` `move` `player` `behaviors` `reactions` `camera` `world` `campaign` `document` `replay` | **2DRunNJump**, the platform-game generator. New |
| `physics` | `shapes` `world` | New. Rigid bodies for the cannon-and-crates genre |
| `cannon` | `contract` `world` `document` `replay` | The cannon genre pack over `physics`: materials, damage, targets, turns, score, outcome. New |
| `maze` | `contract` `world` `document` `replay` | The grid genre pack: corridors, bombs, chains, drops, deterministic enemies. New |
| `topdown` | `random` `contract` `move` `combat` `behaviors` `world` `generate` `samples` `document` `replay` | The top-down genre pack: dungeons, crawls and hordes, with dice that snapshot. New |
| `wheels` | `contract` `terrain` `vehicle` `world` `samples` `document` `replay` | The side-scrolling vehicle pack: a rover and a trials bike over ground that is a line, not a grid. New |
| `racing` | `contract` `track` `car` `driver` `world` `authoring` `fields` `samples` `document` `replay` | The top-down racing pack: RC trucks and tabletop micro cars on a track that is a route, not a picture, against a field that is part of the simulation. New |
| `sfx` | `synth` `player` `renderer` `document` | New |
| `song` | `tone` `contract` `stream` `player` `midi` `midi-player` `document` `samples` | Designed music: a gated synth voice, a song document, one stream that renders it, and Standard MIDI Files in and out; and a MIDI file player that plays a `.mid` as written, with no song in between. The tone's patch model and built-in voices began in the Music Trainer |
| `burst` | `contract` `frames` `draw` `document` | The explosion designer: one document, drawn smooth or as pixel art, baked to a sheet or exported as SVG. New |
| `telemetry` | `createTelemetry` | New |
| `net` | `transport` `input-log` | New |
| `view3d` | `rig` `mesh` `tiles` `stage` `cars` `racing` | Carnage's 3D views: chase and cockpit cameras, a tile map stood up into ground, a three.js stage, cars from parts, and a race from `racing` drawn with all of it. three.js is handed in, so it is still no dependency |
| `desktop` | `electron-main.cjs` `electron-preload.cjs` | The Electron half of the native bridge `platform/presentation` prefers. CommonJS, loaded by an Electron app, not imported by a page |

```js
import { defineSettings, createLoop, createPerformanceMonitor } from "@ccllc/arcade/core";
import { createInput, createPresentation } from "@ccllc/arcade/platform";
import { deriveSkinFromHue, useSkin } from "@ccllc/arcade/skin";
import { createWorld, normalizeLevel } from "@ccllc/arcade/shmup";
```

The package root, `@ccllc/arcade`, re-exports `core`, `platform`, `skin`,
`net` and `createTelemetry` in one import; every other layer is a subpath
only. Import the subpath when it matters how much a game pulls in.

In a browser this resolves through an import map — see the one in
`src/Ryan/games/SpeegeBall/index.html`. Browsers do not do Node's
directory-to-index resolution, so each sub-path needs its own entry.

## The library reports on itself

Modules accept an optional `report` sink and tell you what they know. They never
import telemetry — the layering runs one way, and `core` importing upward would
cost it both its zero-dependency property and its ability to be tested without a
DOM. A telemetry instance has an `event` method, which is the entire contract,
so it goes straight in:

```js
const telemetry = createTelemetry({ app: "voidcut", enabled: false });

defineSettings({ /* … */ report: telemetry });   // settings.storage-blocked
defineFormat({ /* … */ report: telemetry });     // document.rejected, document.too-large-to-share
createLoop({ /* … */ report: telemetry });       // loop.overrun
telemetry.attachPerformance(perf);               // quality changes + an FPS summary per payload
```

A plain `(name, data) => void` works too, so you can route it to the console
while developing. Passing nothing costs nothing.

| Event | Says |
|---|---|
| `settings.storage-blocked` | The browser refused to persist. Reported once, not per write — otherwise invisible until a player finds their settings gone. |
| `settings.corrupt` | The stored settings would not parse or migrate, so the defaults were used. Storage still works, and the next write replaces the bad value. |
| `library.storage-blocked` | The browser refused to persist a shelf. Reported once, when the library is made or at the first refused write. |
| `library.full` | A save took the shelf past its `limit`, and the oldest entries were dropped. Never the one just saved. |
| `storage.migrated` | An IndexedDB store's first run carried a localStorage shelf across: the keys copied, and whether the originals were freed. |
| `storage.write-failed` | A write did not commit to IndexedDB. The store keeps serving from memory and `persistent` is now false, so the UI can say that this save will not survive a reload. |
| `storage.load-failed` | IndexedDB could not be opened or read. The session runs from memory and `persistent` says so. |
| `document.rejected` | A save or level was turned away, with the reason. A spike in `future` means players are on stale builds; a spike in `corrupt` means something upstream is truncating saves. |
| `document.too-large-to-share` | Someone's own work hit a cap we chose, which is a reason to reconsider the cap. |
| `loop.overrun` | The simulation fell behind real time and discarded a step budget. Throttled to one event per five seconds carrying a `suppressed` count, because a sustained problem reports every frame by definition. |
| `music.load-failed` | A background track could not be fetched, decoded or rendered, with the src and the reason. The player hears silence; without this nothing says why. |
| `midi.connect-failed` | Web MIDI was there and asking for it did not work, with the reason: `permission-denied` when the user refused, `failed` for anything else. |
| `midi.load-failed` | A MIDI file could not be loaded, with the src and the reason: `fetch-failed`, `invalid` for bytes that are not a MIDI file, `empty` for one with no notes. The call also returns it; this is for the load nobody checked. |
| `music.unknown-track` | A play named a track nobody defined — usually a typo in a per-level assignment. |
| `hud.unknown-field` | A game fed the HUD a value under an id no readout owns — a misspelled `lifes` is otherwise a readout that silently never moves. Once per id per view. |
| `hud.css-rejected` | The author's stylesheet in a HUD document was refused whole, with the reasons. The readouts still mount; the CSS is dropped. |

`createReporter` is exported if you want the same throttling for your own events.

## Two rules

**Nothing here is a singleton.** Every module takes its DOM targets as
arguments and owns no global state. Pinball's `runtime.js` holds element
references, a mutable `state`, settings, frame statistics and audio in one
1,166-line module, and `hooks.js` exists purely to break the import cycles that
creates. Two games can share a page here — which is what lets a game run inside
the skin lab.

**Settings apply live.** `requiresRestart` is the documented exception, declared
per field. SpeegeBall used to throw away the run on every settings change; now
only a playfield resize does.

## What each module is for

### `core/settings`

One namespaced key, one schema, one sanitizer — replacing twelve hand-written
`setX`/`restoreX` pairs in Pinball and three incompatible approaches across the
games. Versioned envelope with migration, and it degrades to memory rather than
throwing when a browser blocks persistence.

```js
const store = defineSettings({
  namespace: "voidcut",
  version: 2,
  fields: {
    ballSpeed: { type: "number", min: 70, max: 250, step: 5, default: 135 },
    fieldSize: { type: "enum", values: ["compact", "standard"], default: "standard", requiresRestart: true },
    soundOn: { type: "boolean", default: true },
  },
  migrate: (values, fromVersion) => values,
});
```

Pass `fromFormData` the **form element**, not a `FormData`. `FormData` cannot
tell an unchecked checkbox from a field the dialog does not carry — both are
simply absent — so a partial form read through `FormData` alone silently sets
every setting the dialog does not show to `false`.

### `core/document`

Envelope, migration and transport for a save or level file. The per-field
clamping stays with the game, because that is the only part that genuinely
differs between a pinball table and a Starline sector. Refuses documents from
another application or a newer version, and carries the base64url share links
with a byte cap.

```js
import { defineFormat, DocumentError } from "@ccllc/arcade/core";

const tableFormat = defineFormat({
  format: "my-game-table",                  // the identity tag written into every file
  version: 3,
  sanitize: (raw) => clampTable(raw),       // yours: the body, clamped
  migrate: (raw, fromVersion) => upgradeTable(raw, fromVersion),   // only for files older than 3
  extension: "table.json",                  // "json" unless you say
  // maxBytes: 256 * 1024                   // the default, and it caps share links only
});

const table = tableFormat.create({ name: "Orbit 82" });   // a new document, envelope and all
tableFormat.download(table);                              // orbit-82.table.json
const opened = await tableFormat.readFile(file);          // throws a DocumentError
const link = tableFormat.shareLink(table);                // https://…#doc=<base64url>
const { document, error } = tableFormat.readShareFromLocation();   // never throws
```

`parse` takes text or an object and hands back the sanitized body under its
envelope — `format`, `version`, `savedAt` — and `serialize` goes through
`parse`, so nothing invalid is ever written. A refusal is a `DocumentError`
whose `reason` is one of `empty`, `invalid`, `corrupt`, `foreign`, `future` or
`too-large`, which is what a host turns into a sentence.
`readShareFromLocation` removes its own parameter from the address once it has
read it, so a reload does not reopen the shared document over newer work, and
it answers `{ document, error }` rather than throwing.

Every document kind in the package arrives already wired this way. Each of
these takes `{ format, maxBytes, migrate, report }`, all optional, and returns
a format with its own tag, cap and file extension; pass your own `format` to
keep one game's files apart from another's, and treat a tag as permanent once
anything has been saved under it.

| Format | From | Tag | Link cap | File |
|---|---|---|---|---|
| `defineLevelFormat` | `shmup` | `arcade-shmup-level` | 256 KB | `.json` |
| `defineShmupGameFormat` | `shmup` | `arcade-shmup-game` | 16 MB | `.json` |
| `defineGameFormat` | `runnjump` | `arcade-runnjump-game` | 1 MB | `.runnjump.json` |
| `defineCannonFormat` | `cannon` | `arcade-cannon-level` | 256 KB | `.cannon.json` |
| `defineMazeFormat` | `maze` | `arcade-maze-level` | 128 KB | `.maze.json` |
| `defineTopdownFormat` | `topdown` | `arcade-topdown-world` | 1 MB | `.topdown.json` |
| `defineWheelsFormat` | `wheels` | `arcade-wheels-course` | 512 KB | `.course.json` |
| `defineRacingFormat` | `racing` | `arcade-racing-track` | 512 KB | `.track.json` |
| `defineSpriteFormat` | `sprite` | `arcade-sprite` | 512 KB | `.sprite.json` |
| `defineSpriteLibraryFormat` | `sprite` | `arcade-sprite-library` | 4 MB | `.sprites.json` |
| `defineAnimationFormat` | `sprite` | `arcade-animation-set` | 128 KB | `.animation.json` |
| `defineBulletPatternFormat` | `patterns` | `arcade-bullet-pattern` | 64 KB | `.pattern.json` |
| `defineSfxFormat` | `sfx` | `arcade-sfx` | 16 KB | `.sfx.json` |
| `defineSongFormat` | `song` | `arcade-song` | 256 KB | `.song.json` |
| `defineBurstFormat` | `burst` | `arcade-burst` | 64 KB | `.burst.json` |
| `defineHudFormat` | `hud` | `arcade-hud` | 64 KB | `.hud.json` |
| `defineSkinFormat` | `skin` | `arcade-skin` | 32 KB | `.skin.json` |

The cap governs share links and nothing else: `download` and `readFile` are
not capped, which is what lets a document too large for a URL still be a file.
Most of these have a `new…Document(format, name)` beside them —
`newLevelDocument`, `newSfxDocument`, `newBurstDocument` — for a blank one in
document form.

### `core/library`

The shelf a construction set saves onto: named documents plus the working
draft, over storage keys **the caller owns**. Pinball's version, which was the
better of the two — a cap, name-collision resolution, and a storage probe that
degrades to memory instead of throwing — with Starline's draft debounce left
where it belongs, in the game.

```js
const library = defineLibrary({
  format: tableDocument,                        // a defineFormat instance
  key: "pinball-construction-lab.tables.v1",     // yours, not derived
  draftKey: "pinball-construction-lab.draft.v1",
  limit: 30,
  migrate: (raw) => Object.entries(raw).map(([name, document]) => ({ name, document })),
});

library.save(table);                        // upsert by name
library.list();                             // metadata only, newest first
library.entries();                          // the same, with documents attached
library.uniqueName("Orbit 82", { suffix: "shared" });   // -> "Orbit 82 (shared 2)"
library.rename(entry.id, "Orbit 83");        // relabels the entry only
library.duplicate(entry.id);                  // a copy named "Orbit 82 (copy)", fresh id
```

The key is never derived from a namespace, and that is the whole design
constraint: both games already have saved work under keys that agree on
nothing — `starline-level-library-v1` against
`pinball-construction-lab.tables.v1` — so a library that invented its own
would silently orphan every table and every sector anyone has ever saved.
`migrate` converts whatever a game stored before, once; the next write is in
this module's shape.

`list` is metadata only and `entries` brings the documents with it, in the
same single read — reach for `entries` when the UI shows something *from* each
document (Pinball puts a part count on every card), and for `list` when it
shows only names. A `read` per id would be n+1 parses of the whole shelf.

Every document is parsed through the format on the way in **and** on the way
out, so an entry that will not parse is dropped with a
`library.entry-rejected` rather than handed to the game — one unreadable save
must not cost the player the other twenty-nine.

The shelf's storage is whatever `Storage`-shaped object the caller passes,
and the one to pass when levels carry image sprites is
`createIndexedDbStorage`, under `core/idb-storage` below. A library over it
exposes `ready`, resolved once the store has loaded what it holds, and
`flush`, resolved once every write so far has committed. A host that restores
a draft at mount waits on `ready` first; localStorage and memory resolve it
at once, IndexedDB a few milliseconds after mount.

### `core/session`

One document model for every editor — the rule behind the chrome, written
once so a renderer over it cannot get the semantics wrong.
[docs/EDITOR-UX.md](../../docs/EDITOR-UX.md) is the review that produced it:
across seven surfaces the button labelled *Save* renamed in one game, forked
in two, and silently overwrote a same-named stranger in a fourth, decided by
nothing but whether the host passed an `id` to `library.save`.

```js
const session = createDocumentSession({
  format: levelFormat,                 // defineFormat
  library: levelLibrary,               // defineLibrary, or null for no shelf
  blank: () => levelFormat.create(),   // what "New" opens
});

session.state;                 // { id, name, doc, dirty, savedAt, canUndoRemove, hasShelf }
session.subscribe(render);     // fires after every change

session.update(nextDoc);       // an edit; the session owns dirty and the draft timer
session.rename("Sector 7");    // renames the OPEN document — never a fork; the shelf follows on save
session.save();                // writes by id; the first save mints one
session.duplicate();           // copies what you see to "Sector 7 (copy)" and switches into it
session.new();                 // false while dirty: ask save / discard / cancel, then force
session.open(id);              // same rule
session.openDocument(parsed);  // a file, a share, a sample — opened as a NEW unsaved document
session.remove(id);            // undoable for six seconds
session.undoRemove();
session.renameEntry(id, name); // the picker: rename any entry, its document too
session.duplicateEntry(id);    // the picker: "(copy)" on the shelf, without switching to it
session.guardUnload(window);   // the browser asks before leaving dirty work
```

The model is the named-document one — Google Docs, Figma, Notion — which is
what a shelf in local storage with live drafts and an inline name field
already implies. The contract, each sentence pinned by a test in
`tests/session.test.mjs`: a document has an identity apart from its name,
and editing the name **renames**; there is one commit verb and it writes by
id, so two documents may share a name without colliding; the fork is
**duplicate**, which copies what is on screen and lands you in the copy;
*new*, *open* and *import* refuse while dirty until the caller decides, and
unsaved work is autosaved as the library's draft behind a debounce; *delete*
is undoable for a window, and deleting the open document leaves it open,
merely unsaved again. A rename is pending until save: `state.renamed` is
true while a saved document carries a changed name, which is the moment a
host asks *rename it, or save a copy?* — the one question the contract
asks, and `duplicate()` is the second answer.

Nothing here touches the DOM. The renderer — React in the studio, plain
elements in the import-map games — reads `state`, calls the verbs and
subscribes; timers are injectable, so the whole thing runs under `node --test`
with a fake clock. The verbs report what they did (`document.saved`,
`document.duplicated`, `document.removed`, …) in words a host can toast.

### `core/scores`

The high-score board: a top-N table over a storage key the caller owns,
with the classic rules written down instead of re-guessed — an equal score
files in **under** the earlier one, a full board is beaten rather than
joined, and `rankFor` answers the "NEW HIGH SCORE #3" question *before*
the initials prompt.

```js
import { defineScoreboard } from "@ccllc/arcade/core";

const scores = defineScoreboard({ key: "my-game.scores.v1" });

// At the end of a run — never inside a deterministic step:
if (scores.qualifies(finalScore)) {
  const initials = await askThePlayer(scores.rankFor(finalScore));
  scores.submit(initials, finalScore);
}
for (const { name, score } of scores.top()) drawRow(name, score);
```

The shelf promises hold here too: reads never throw and never trust — a
tampered blob comes back clamped, resorted and trimmed, or empty — and a
browser that blocks storage gets a working single-session board plus one
honest `scores.storage-blocked` event, with `available` saying so for the
UI. Names clamp to `nameLength` (default 12; purists pass 3) and fall back
to `"???"`, the cabinet tradition.

A **time** is a score where lower is better — a best lap, a fastest clear —
and `order: "lower"` makes the board rank that way round. Nothing else
changes: an equal time still files under the one set first, and a full board
still has to be beaten, not equalled.

```js
const laps = defineScoreboard({ key: "my-racer.stadium.laps.v1", order: "lower" });
laps.submit("RQ", 42.8);   // seconds; 42.8 outranks 43.1
```

### `core/storage`

`localStorage` that never throws at a call site. Touching the API is the only
reliable probe — Safari's private mode and third-party-cookie blocking both
expose the object and then throw on the first write — so `resolveStorage`
does that once and hands back either the real thing or a Map-backed stand-in,
plus whether what you got survives a reload. A store that knows that for
itself — the IndexedDB one below does — has its own word taken for
`persistent`.

`core/settings` keeps its own private copy of this for now; converging them
adds an import edge, and a consumer that concatenates this package into one
flat scope has to be told about a new module first. See `docs/future.md`.

### `core/idb-storage`

The same shape over IndexedDB, for a shelf that has outgrown localStorage. An
origin gets about five megabytes of localStorage for everything, and a level
carrying image sprites as data URLs spends that in a few saves — which is
what Starline's "this browser blocked local saves" turned out to mean.
IndexedDB allows hundreds.

```js
import { createIndexedDbStorage, defineLibrary } from "@ccllc/arcade/core";

const levelStore = createIndexedDbStorage({
  database: "starline",             // one database, one object store of strings by key
  migrateFrom: [key, draftKey],     // the old localStorage keys, carried across on the first run
  report: telemetry,                // storage.migrated, storage.write-failed, storage.load-failed
});
const levelLibrary = defineLibrary({ format, key, draftKey, storage: levelStore });

await levelLibrary.ready;          // once, at mount, before asking for the draft
levelLibrary.save(level);          // synchronous, exactly as over localStorage
await levelLibrary.flush();        // when it matters that the write has committed
```

IndexedDB is asynchronous, and every consumer of `resolveStorage` — the
library, the session reading its draft — is synchronous and stays so. This
is the bridge: a Map is the truth, reads and writes are served from it
synchronously, every write is also queued to IndexedDB in order, and `ready`
is the promise that the Map has been loaded. A write made before the load
finishes wins over the older value the load brings back.

The first run over an old localStorage shelf copies the keys named in
`migrateFrom` that IndexedDB does not already hold, commits them, and only
then lets go of the originals — a full localStorage is the reason anyone is
here, and leaving the shelf in it would keep it full. `removeMigrated: false`
keeps them. A failed load or write flips `persistent` to false and reports
`storage.load-failed` or `storage.write-failed`, so a save that will not
survive a reload can be said so rather than shown as one that will; Starline
turns all three events into on-screen notices.

The backend is injectable. `createIndexedDbMemoryBackend` is the one the
tests use — asynchronous like the real thing, recording the operations it
saw — and a platform without IndexedDB gets a store that still works and says
it will not survive a reload.

### `core/loop`

Fixed timestep by default (`fixedStep: null` for variable delta). Determinism is
the prerequisite for replays and for any input-synchronised multiplayer, so it
is the default rather than the option. Clamps a long frame instead of spiralling,
discards time it cannot simulate inside the step budget, and keeps rendering
while paused.

### `core/perf`

Pinball's frame sampler, generalised. Excludes a warm-up window from its
statistics, reports min and median over a rolling window rather than a jittery
instantaneous number, and drives automatic quality reduction:

> A display cannot report more frames than it can show, so judging the frame
> rate against a fixed number either never trips on a fast panel or never clears
> on an ordinary 60 Hz one, where 60 FPS is already perfect.

The threshold is a ratio of the best rate the display has actually reached — 72%
to degrade, 85% to restore, with separate hysteresis counters so it cannot flap.

### `core/pacing`

The other frame question. `core/perf` averages rates over one-second windows
to decide quality; an average cannot see the one frame in four hundred that
arrives 25 ms late, and that frame is the whole complaint when a game feels
"99% smooth". `createPacingMonitor` records every frame's delta and reports
the distribution — median, p95, p99, worst, an estimate of the display rate —
plus a log of the frames that broke cadence.

```js
const pacing = createPacingMonitor();
// once per frame, with the loop's own timestamp:
pacing.frame(context.timestamp, lastFrameWorkMs);
```

The second argument is optional and is what buys the diagnosis: pass how long
your own update-and-render took on the previous frame, and each logged hiccup
says whether the time went to your work (`"work"` — a heavy draw, a garbage
collection your allocations provoked) or somewhere else (`"external"` — the
compositor, another tab, the OS). The two have different fixes, and a readout
that cannot tell them apart sends people optimizing draw calls when the time
went to a GC pause.

A gap long enough to be a stall or a hidden tab resets the measurement instead
of entering it, and the frames after a restore are a fresh warm-up — the
monitor describes the game, not the interruption. It is an instrument, not a
controller: `core/perf` keeps the quality decision.

`pacing-demo.html` at the repository root drives it live, next to the motion
interpolation it usually diagnoses the need for.

### `core/history`

Snapshot undo and redo, with the part Starline had and Pinball did not: a
**coalescing key**, which is why a drag or a slider sweep is one undo step
instead of forty.

```js
import { createHistory } from "@ccllc/arcade/core";

const history = createHistory({ limit: 80, coalesceMs: 700 });   // the defaults
history.reset(level);                       // after a load or New: nothing older stays reachable
history.commit(nextLevel, "nudge:item-7");  // the same key again inside the window overwrites the top entry
history.commit(nextLevel);                  // no key: always a new entry
const previous = history.undo();            // the state to show, or undefined at the bottom
history.subscribe(({ canUndo, canRedo }) => syncButtons(canUndo, canRedo));
```

The window is `coalesceMs` since the previous commit, so a continuous gesture
keeps folding for as long as it keeps moving. A commit that changes nothing
returns `false` and leaves the redo stack alone — otherwise clicking around
after an undo silently throws the redo away. `undo` and `redo` end the current
gesture, and `breakCoalescing()` ends one by hand, so the next commit always
pushes. `current()` reads the state at the cursor without moving it.

Snapshots are strings: `JSON.stringify` and `JSON.parse` unless `serialize`
and `deserialize` say otherwise, and `now` is injectable so a test owns the
clock. The `coalesceKey` that `editor/commands` hands its `replace` callback
is meant for `commit`, and `@ccllc/studio`'s `useHistory` is this module as a
React hook.

### `core/fields`

A property panel as data: groups of fields, each with a label, a path into
the document, a range, a step and a unit, and a schema that reads, coerces
and formats them. It renders nothing. Two renderers over one schema is the
point — an imperative one in the games with no bundler, and `FieldsPanel` in
`@ccllc/studio` for the ones with React.

```js
import { defineFields } from "@ccllc/arcade/core";

const schema = defineFields([
  { title: "Weapon", fields: [
    { key: "damage", path: "weapon.damage", label: "Damage", type: "integer", min: 1, max: 99 },
    { key: "spread", path: "weapon.spread", label: "Spread", min: 0, max: 90, step: 0.5, unit: "°",
      when: (item) => item.weapon.kind === "fan" },
  ] },
]);

for (const group of schema.visible(item)) {              // only what applies to this document
  for (const field of group.fields) renderRow(field, schema.format(item, field));
}
const draft = structuredClone(item);
schema.apply(draft, "damage", event.target.value);       // coerced, clamped, then written
```

`coerce` is the reason a schema is worth having: an input hands back a
string, and this turns it into what the field's type says — clamped to the
range and snapped to the `step`, so the value stored is one the slider can
return to. `apply` is `coerce` then a write, and it **mutates**, as
`writePath` does: every designer here clones a draft, mutates it and commits,
and a version that returned a new document would make each of them clone
twice. `read`, `field(key)`, `applies`, `all` and `groups` are the rest, and
`readPath` is exported beside `writePath`.

Eight types and deliberately no more: `range` (the default), `integer`,
`enum`, `boolean`, `color`, `text`, `vector2` (an `{x, y}` pair bounded per
component) and `reference`, a string id whose `refKind` tells the renderer
which list of definitions to offer. The schema clamps a reference as a string
and never checks that its target exists, so an id does not vanish because its
target was deleted mid-edit. `when` is a function on a field or a group, for
rows that apply only sometimes. A renderer is free to hand-write whatever
this does not fit.

Pass `{ ranges }` when the bounds live in another table: `[min, max, default]`
per key, which is the shape `SFX_RANGES` already has, so the numbers that
clamp the document are not copied into the schema that presents it. The
`RACING_*_FIELDS` tables, `HUD_STYLE_FIELDS` and `HUD_FIELD_FIELDS` are
schemas built with this; `runnjump`'s `FEEL_FIELD_GROUPS` and
`AIM_FIELD_GROUP` are groups to hand to it.

### `core/validate`

The sanitizers every other module funnels untrusted input through, so one
place decides what "a safe number" means. The rule throughout: never throw on
a bad value that has an obvious safe substitute, and never silently accept
one that does not.

```js
import { boundedNumber, snapped, oneOf, hexColor, safeFilename } from "@ccllc/arcade/core";

boundedNumber(raw.speed, 135, 70, 250);     // value, fallback, min, max — numeric strings count
snapped(raw.volume, 0.5, 0, 1, 0.05);       // to the nearest step, then clamped
oneOf(raw.mode, ["horizontal", "vertical"], "horizontal");
hexColor(raw.tint, "#ffffff");              // #rgb, #rrggbb or #rrggbbaa, else the fallback
safeFilename("Orbit 82!", "table");         // "orbit-82.json"
```

In the clamps the fallback is the **second** argument, ahead of the range,
which reads wrong at a glance and is right; getting it backwards clamps to
the fallback, a plausible-looking value and a silent one. `boundedInteger`,
`boundedString(value, fallback, maxLength)`, `asBoolean` (which reads `"on"`,
`"true"`, `1` and `"1"` as true, so form values work unchanged),
`isFiniteNumber`, `isHexColor` and `wrapHue` (into 0–360) are the rest.

`isSafeCssValue` is the skin lab's guard, generalized for any place a saved
file supplies a value that ends up in a stylesheet: it refuses `;`, braces,
`/*`, `url(`, `var(`, `expression(` and `@import`, and anything over 180
characters. `cssSupports(property, value)` asks the browser, and answers yes
where there is no `CSS.supports` so tests still run — the browser remains the
enforcing side.

`safeFilename(name, fallback, extension)` is the slug a format's `download`
names its file with: lower-cased, everything outside `a-z0-9` collapsed to
hyphens, 52 characters at most, the fallback when nothing is left, and
`json` unless an extension is given. `uniqueId(prefix)` is
the platform UUID where there is one. It reads the clock and `Math.random`
where there is not, so it belongs at authoring time and never inside a
deterministic step.

### `core/trig`

Sine and cosine that return the same bits on every engine.

`Math.sin` is the one part of JavaScript arithmetic the specification declines
to pin down — it is "implementation-approximated", so engines are free to
differ in the last bits and do. That is invisible until two machines have to
agree: a lockstep co-op game, a recorded replay, a seeded daily run. One
differing ulp in an enemy's position compounds into two players watching
different games.

```js
import { sin, cos, atan2, hypot } from "@ccllc/arcade/core";

const dx = target.x - ship.x;
const dy = target.y - ship.y;
const heading = atan2(dy, dx);          // not Math.atan2
ship.vx = cos(heading) * speed;
ship.vy = sin(heading) * speed;
```

`sin` `cos` `tan` `asin` `acos` `atan` `atan2` `hypot` `normalizeAngle`, plus
`PI` `TAU` `HALF_PI`. Everything is built from `+ - * /` and `Math.sqrt`, which
the specification *does* pin down exactly, so two engines cannot disagree about
the result. Accuracy is within 2e-15 of the platform for sin/cos/tan — holding
out to 1e8 radians — and `hypot` agrees exactly.

**Presentation should keep using `Math`.** A screen shake, a flame flicker, a
parallax drift, a rotation handed to `ctx.rotate`: all allowed to differ between
two players, and the native versions are faster. The rule is the one that
decides everything else in a shared game — does it affect what *happens*, or
only what it looks like?

`Math.hypot` is included because it is the one most often reached for by
accident, since it looks like plain arithmetic rather than a transcendental
function. It is approximated too.

The companion is `createSeededRandom` in `net` — the same problem, for
`Math.random`. A simulation that must reproduce needs both.

### `core/stick`

A control vector, and the observation that a game's input is two of them.

`move` and `aim`. Each one is a **source** — an analogue stick, digital keys, a
pointer, or the other vector — crossed with a **resolution**: any angle, eight
ways, or four. Every scheme worth naming is one cell of that table. Geometry
Wars gives each vector its own stick; Contra derives aim from move so the gun
points where the d-pad does; Abuse moves on the keyboard and aims with the
mouse; a 4-way cabinet is one vector at the coarsest resolution. There is no
"twin-stick mode" here because twin-stick is not a mode — it is what you get
when both vectors have their own source.

```js
import { stickAngle, stickIsCentred, stickFromPointer } from "@ccllc/arcade/core";

// A pad: two sticks, read twice.
const move = input.stick({ left: "left", right: "right", up: "up", down: "down" });
const aim  = input.stick({ left: "aimLeft", right: "aimRight", up: "aimUp", down: "aimDown" });

// A mouse: the same aim vector, from where the crosshair is.
const pointerAim = stickFromPointer(player.x, player.y, input.pointer.x, input.pointer.y);
if (!stickIsCentred(aim)) fireAt(stickAngle(aim));
```

**+x is right and +y is down**, which is screen space and what the rest of the
library already uses, so an angle from `stickAngle` runs clockwise from east.

Values are **quantized**, symmetrically, at twelve bits an axis: codes run
-2047..2047 so a resting stick is exactly zero rather than drifting toward the
nearer code forever. That is the INTEGRATION.md rule — quantize at the edge,
before the value enters the simulation, never downstream — enforced by the
type rather than remembered. The deadzone is **radial**, not per-axis, because
deadzoning two axes separately leaves a dead cross rather than a dead circle
and makes every shallow angle unreachable.

The four-way gate takes its tiebreak explicitly, because the two devices that
need one disagree: a rolled stick must hold its direction until the other axis
clearly wins (`dominant`), and a key pressed while another is held must turn
immediately (`recent`). They are opposites, not settings.

### `platform/display`

Canvas sizing for one canvas: device pixel ratio, letterboxing and pointer
mapping. Starline capped the pixel ratio at 2 and letterboxed a fixed design
space; Pinball drew at its own coordinates; `mode` covers both.

```js
import { createDisplay, createInput } from "@ccllc/arcade/platform";

const display = createDisplay(canvas, { designWidth: 1280, designHeight: 720 });   // the defaults: letterboxed

display.clear("#07070a");                        // the whole backing store, bars included
display.context.fillRect(600, 320, 80, 80);      // world units: the middle of the 1280×720 space
const input = createInput({ mapPointer: display.toWorld /* , … */ });
```

**The display sets the context's transform, so you draw in world units.**
Every `resize` — the one at construction, and each one its `ResizeObserver`
fires — sizes the backing store to the CSS box times the pixel ratio (capped
by `dprCap`, 2 by default) and calls `setTransform` with the letterbox scale,
its offsets and the pixel ratio already folded in. A draw at (640, 360) lands
in the middle of the design space at any window size. Code that also
multiplies by `display.viewport.scale` or adds `viewport.offsetX` has applied
them twice, which is invisible at a scale of one and wrong at every other
size; a demo on the site shipped exactly that, with nothing under the pointer
because `toWorld` applies the transform once.

`viewport` — `scale`, `offsetX`, `offsetY`, `cssWidth`, `cssHeight`, `dpr`,
`width`, `height` — is for what is *not* drawn through that context: placing
a DOM element, or the `resolution` a [render cache](#render) wants, which
under a letterbox is `viewport.scale * viewport.dpr`. Code that needs the raw
backing store resets the transform inside `save`/`restore`, as `clear` does.
With a `contextType` other than `"2d"` there is no transform to set, and the
viewport is what the display gives you.

Three modes. `letterbox`, the default, fits the design space inside the
canvas and centres it. `stretch` fills the canvas and lets the two axes scale
differently. `native` has no design space: world units are CSS pixels, and
`display.width` and `height` follow the canvas. `scaleMode: "integer"` snaps
a letterboxed scale to whole backing pixels, and still shrinks to fit a
canvas smaller than the design space.

`toWorld(clientX, clientY)` and `toClient(worldX, worldY)` take pointer
events in and DOM overlays out. `subscribe` fires with the new viewport after
each resize; `autoResize: false` leaves calling `resize()` to you;
`contextAttributes` goes to `getContext`; `destroy` disconnects the observer.
A display owns exactly one canvas and no global state.

### `platform/presentation`

Full screen, and the piece neither game had: a windowed size that survives the
round trip. Prefers a native desktop bridge over the DOM Fullscreen API, so
Electron and Electrobun put the real *window* into full screen. See
`desktop/electron-main.cjs` and `desktop/electron-preload.cjs`.

```js
import { createPresentation } from "@ccllc/arcade/platform";

const presentation = createPresentation({ settings });            // remembers the window under "windowBounds"
presentation.bindButton(document.querySelector("#fullscreen"));   // click, label and aria-pressed
presentation.subscribe((fullscreen) => layout(fullscreen));       // called at once, then on every change
await presentation.toggle();                                      // true when it happened
```

`enter`, `exit` and `toggle` resolve `true` or `false` and do not reject: a
refused request is ordinary. `kind` says which path is live — `"native"` when
a bridge is driving the window, `"dom"` for the Fullscreen API, `"none"` when
there is neither, in which case `supported` is false and `bindButton` hides
the button. `element` is what goes full screen on the DOM path, the document
element unless you say.

The windowed size is remembered only when `settings` is a store that declares
the field named by `boundsField` — `windowBounds: { type: "string", default: "" }`
in a `defineSettings` schema. It is written as `"1280x800"` on the way into
full screen and, under a bridge that has `setBounds`, restored on the way out.

**The desktop bridge** is whatever sits on `globalThis.arcadeDesktop`, or the
`bridge` you pass: `isFullscreen()`, `setFullscreen(value)` and
`onChange(listener)`, with `getBounds()` and `setBounds(bounds)` optional.
`desktop/` is the reference implementation for Electron, two CommonJS files:

```js
// main process
const { registerArcadeDesktop } = require("@ccllc/arcade/desktop/electron-main.cjs");

const window = new BrowserWindow({
  webPreferences: {
    preload: require.resolve("@ccllc/arcade/desktop/electron-preload.cjs"),
    contextIsolation: true, sandbox: true, nodeIntegration: false,
  },
});
registerArcadeDesktop(window);   // once per window, after creating it
```

The preload exposes `arcadeDesktop` to the page through `contextBridge` and
exposes nothing of Node: the bridge is five named IPC channels, exported as
`ARCADE_CHANNELS`, and no general invoke. The main half answers them for
whichever window sent the message and forwards the window's own
enter-full-screen and leave-full-screen events, so the page hears about a
change it did not ask for.

### `platform/input`

Keyboard and gamepad behind one action map. Keyboard and pad holds are tracked
separately and unioned, so letting go of the stick never cancels an action the
keyboard is still holding. Releases everything on blur, which Pinball did and
the others did not.

`pressed`/`released` compare two polled snapshots, so call `poll()` once a frame
before reading them. A press and release that both land between polls is not
seen there — use `onPress` when you need every one.

Two readers, and they are different things rather than one being a pair of the
other. `axis(negative, positive)` is one dimension with a per-axis deadzone: a
flipper, a throttle, a paddle. `stick({left, right, up, down})` is a vector —
radial deadzone, clamped to the unit disc, optionally snapped to eight or four
ways, and quantized so the result goes straight into a simulation. Both prefer
a real stick and fall back to the keys, so one call site serves a pad and a
keyboard, and a virtual stick from `platform/touch` reaches both.

The pointer is tracked here too, mapped through a `mapPointer` you supply —
pass `display.toWorld`. Input cannot know about the canvas or its
letterboxing, and guessing would be wrong in exactly the games that letterbox.
Its position deliberately survives blur: an aim that snaps to the origin on
alt-tab is worse than the stuck flipper `releaseAll` exists to prevent.

The map is the player's to change. `actions` is what a first visit plays
with; `rebind(name, {keys, pad})` replaces either half of one action while
the game runs, and lets the action go first so a key held across the change
does not stay down. `bindings()` is the map as it stands, as a copy.
`capture(listener)` takes the next key, pad button or stick push instead of
acting on it, and calls the listener once with `{key}`, `{button}` or
`{axis: {index, dir}}`; call the `poll` it returns every frame for a pad.
What the pad was already holding is not taken, so the A that pressed "change
this" is not the answer. `padId` is the pad's id (null for none, `""` for a
pad with no name), `padStandard` whether the browser knows its layout, and
`onPadChange` says when a different one is being read. That is the
mechanism; the screen and the saving are [controls](#controls-a-player-sets).

#### Pad seats

`input` reads the first connected pad. With two players, which pad is whose
is `createPadSeats` (`platform/pad-seats`), and each player's input reads
only its own seat:

```js
import { createInput, createPadSeats } from "@ccllc/arcade/platform";

const seats = createPadSeats(2);
const players = [0, 1].map((seat) => createInput({ actions, getGamepads: seats.forSeat(seat) }));
hud.text("pads", seats.names().map((name, seat) => `P${seat + 1} ${name || "keys"}`).join("  "));
```

Never `getGamepads()[seat]`. That array is indexed by connection slot, and
a lone controller commonly sits in slot 1 with nothing in slot 0: player one
reads an empty slot and the only pad drives player two. Counting connected
pads instead promotes player two into player one's seat the moment player
one's controller is unplugged. So a seat **claims** a pad, by its id and its
slot together, and keeps it: through the other pad leaving, and through its
own pad sleeping and coming back in a different slot. Two controllers of the
same model keep their own seats. A pad nobody has claimed goes to the lowest
empty seat. `forSeat(seat)` is a `getGamepads` returning that seat's pad or
nothing, `pads()` every seat's pad and `names()` their ids for a readout.
The second argument is where pads come from, `navigator.getGamepads` by
default, which is how the tests run without a controller. Pang wrote this
(JOURNAL.md, 2026-09-10, has the bug it replaced) and Carnage copied it.

#### Menus by pad

`createPadNav` (`platform/pad-nav`) moves round the game's own DOM screens
with any pad, so the title, the options and the pause menu need no pad code
of their own:

```js
import { createPadNav } from "@ccllc/arcade/platform";

const nav = createPadNav({
  screen: () => document.querySelector(".screen:not([hidden])"),   // null while playing
  ownKeys: (screen) => screen.id === "title",                       // screens that answer arrows themselves
});
nav.start();
```

The d-pad or the left stick moves focus to the nearest control **wholly**
that way, past the near edge and not merely a centre a little further over,
scored by the distance along the direction plus twice the distance aside.
Controls inside one `[data-pad-group]` element count as that element's box,
so a `◀ label ▶` bar is one stop. Left and right on a range input or a select
step its value and fire `input` and `change`. A clicks the focused control, B
sends Escape, and Start sends Escape (pause, back) everywhere except a screen
that `ownKeys`, where it is Enter. A held direction repeats after 380 ms and
then every 130 ms.

Pads are polled for edges every frame, play included, so a button held for
gas when the results screen opens is not a press; and presses in the first
350 ms of a new screen are dropped, so A held through the finish line does not
press Again. A screen that opens while a pad is connected starts with focus on
its first control. A screen that `ownKeys` is sent synthetic `keydown`s for
the arrows and Enter instead, and focus moves only when nothing took the
arrow, because in play the arrows are driving keys and the game's input
claims them.

It is DOM by nature, focus, clicks and synthetic keys, which is why it is in
`platform` and not `core`. Everything it touches is an argument: `document`,
`getGamepads`, `now`, and `requestFrame` with `cancelFrame`, so its tests
run in Node over a fake document. `start()` polls every frame while any pad
is connected and sleeps on `gamepadconnected` while none is; a game with its
own frame loop may call `poll()` from it instead. `stop()` ends both. Carnage
wrote it.

`suspended` is for the moment a screen wants the pad to itself: while it
returns true the pads are still read and nothing is moved, clicked or sent,
and the moment after counts as a new screen. The controls screen below is
the case it was made for.

#### Controls a player sets

`platform/controls` is the settings page Carnage and Burrow Brawl each wrote
for their keys, and the half neither had: what a pad's buttons do. A handheld
is the reason. Its buttons are not always where the standard layout says,
and a game that fixes "fire is button 2" cannot be put right by its player.

```js
import { createInput, createBindings, createControlsScreen, createPadNav } from "@ccllc/arcade/platform";

const input = createInput({ actions });
const bindings = createBindings({ input, namespace: "my-game" });   // saved choices are in force from here

const controls = createControlsScreen({ bindings, labels: { fire: "Fire", jump: "Jump" } });
settingsPage.append(controls.element);
controls.open();                                                    // and close() when it is hidden

createPadNav({ screen: () => openScreen(), suspended: () => controls.capturing }).start();
```

`createBindings` keeps what the player chose and nothing else, under
`<namespace>.bindings`: an action nobody changed follows the game's map,
including a map a later version changes. **Keys are kept once and pad
controls per pad id**, because button 2 on one controller is not button 2 on
another; a pad's choices come back when the pad does, and a pad never seen
plays the defaults. `assign(action, control, slot)` gives a control to an
action and returns `{ok}` or `{ok: false, reason}`; `reserved` is where a
game says F11 is full screen. `reset()` returns the keys and this pad's
controls to the game's. With two players, give each input its own namespace.

**Giving a control to one action takes it from any other, and the other gets
what was replaced.** Choosing B for Jump while B is Fire and A is Jump leaves
A on Fire. `assignControl(bindings, action, control, slot)` is that rule as
arithmetic, for a game with a settings page of its own; `controlsOf` is one
action's controls as the list the slots index, and `controlLabel` names one
for people (`KeyW` is W, button 0 is A, or `Button 0` on a pad the browser
does not recognise).

`createControlsScreen` is a table: a row an action, and `slots` buttons
(two) for each of its keys and pad controls. Pressing one asks for the new
control and takes the next thing pressed. Esc cancels a key; a pad cell is
cancelled by any key or by waiting `timeoutMs` (six seconds), since every
button on the pad has to be choosable. The pad's column wakes when a pad is
first pressed. It is ordinary buttons, so `createPadNav` works it like any
screen. `devices: ["pad"]` or `["keys"]` shows one column, and `actions`
chooses and orders the rows. Its look is `CONTROLS_SCREEN_CSS`, added to the
document once unless `styles: false`; the colours are custom properties
(`--controls-accent`, `--controls-line`, `--controls-fill`) on
`.controls-screen`.

`pad-nav` reads the standard layout whatever the player chose: A still
presses and the d-pad still moves in menus. `controls-demo.html` at the
repository root is this section running, with a readout of what the
connected pad reports.

### `platform/touch`

On-screen controls, for the devices people actually reach for. The design
goal is that **a game needs no changes**: a virtual stick and buttons feed
the same action map through `input.hold` and `input.setAxis`, so every
`isDown`, `pressed`, `onPress`, `axis` and `stick` already written keeps
working, and a finger and a keyboard held at once do not cancel each other.

```js
import { createTouchControls, drawTouchControls } from "@ccllc/arcade/platform";

const touch = createTouchControls({ input, target: canvas });   // on only where the pointer is coarse

// in render, after the game:
drawTouchControls(overlayContext, touch.state());
```

The default layout is `defaultTouchLayout({ fire, jump })`: a stick on
`left`/`right`/`up`/`down` in the lower left, and two staggered buttons in the
lower right, labelled A and B, on the two action names you give. Pass
`layout: { sticks, buttons }` for your own. Positions are fractions of the
target, 0 to 1, and radii are fractions of its smaller side, so a control is
round on any shape; a stick without `yNegative`/`yPositive` is
one-dimensional. A **floating** stick, the default, re-centres on the first
touch anywhere in its half of the surface — a fixed one demands the player
look at their thumb. Buttons are hit-tested first and reach a third past
what is drawn. `pointercancel` releases exactly as `pointerup` does, because
on a phone an incoming call or a pulled-down notification cancels rather
than releases, and a released stick drops its digital holds as well as its
axis.

`enabled` defaults to `isTouchPrimary()`, which asks `(pointer: coarse)`
rather than reading a user agent, so a laptop with a touchscreen keeps its
keyboard; `setEnabled` is the settings toggle, `deadzone` is 0.15 unless
given, and `releaseAll` and `destroy` do what they say.

Drawing is optional and separate. `state()` returns where everything is and
what is pressed, and `drawTouchControls(context, state, colors)` is a plain,
translucent default that consumes exactly that — `ring`, `fill`, `active`
and `label` are arguments so a skinned game passes its own. The state is in
CSS pixels of the target's box. That is what a `native`-mode display's
context draws in; a letterboxed one draws in world units, so give the
controls a context in CSS pixels — an overlay canvas, or the game's own with
its transform set to the pixel ratio inside `save`/`restore`.

### `platform/audio`

A small WebAudio synth for **declared** sounds: a name is a stack of layers,
everything plays through one master gain, and each sound has a cooldown. From
Pinball, and the cooldown is the part worth keeping — without it a burst of
simultaneous collisions stacks a dozen oscillators on one frequency and the
result is a click, not a sound.

```js
import { createAudio } from "@ccllc/arcade/platform";

const audio = createAudio({
  sounds: {
    bumper: [
      { type: "tone", frequency: 880, endFrequency: 440, duration: 0.09, wave: "square" },
      { type: "noise", frequency: 1800, duration: 0.04, volume: 0.04 },
    ],
  },
  cooldownMs: { bumper: 60 },                // a number for all, or per sound; 95 ms otherwise
});

audio.play("bumper", { key: bumper.id });    // one cooldown per bumper, not one for all of them
audio.tone({ frequency: 660, duration: 0.05 });   // a one-shot: no name, no cooldown
```

A layer is a `tone` (`frequency`, `endFrequency`, `duration`, `volume`,
`wave`, `delay`) or a `noise` burst through a band-pass (`frequency`, `q`,
`duration`, `volume`, `delay`). `play` returns whether it sounded: false when
disabled, unknown, or inside its cooldown. The context is created on first
use and resumed on every play, because browsers start it suspended until a
gesture; `resume()` warms it early, and is what `createLifecycle({ audio })`
calls. `enabled = false` suspends it, `setMasterGain` clamps to 0–1 (the
default is 0.24), `define(name, layers)` adds a sound after construction,
`supported` says whether the browser has an audio context at all, and
`AudioContextClass` is swappable so a test needs no audio device.

Sound is presentation: nothing here belongs inside `step()`, and the noise
layer uses `Math.random` because it may.

### `platform/music`

Background music: recorded pieces, assigned per level, one sounding at a time.
The third audio module and the one that plays *files* — anything the browser's
`decodeAudioData` accepts, which is MP3, OGG, WAV, M4A/AAC and FLAC everywhere
that matters — or a buffer it is handed a way to render. `platform/audio` plays
declared tones, `sfx` renders designed documents; none of the three imports
another, and a game may use all three.

```js
import { createMusic } from "@ccllc/arcade/platform";

const music = createMusic({
  tracks: {
    overworld: "music/overworld.ogg",                          // loops forever
    caves: { src: "music/caves.mp3", volume: 0.7 },
    finale: { src: "music/finale.mp3", loop: false },           // plays once
    boss: { src: "music/boss-intro.mp3", next: "boss-loop" },   // intro, then…
    "boss-loop": { src: "music/boss-loop.mp3", loopStart: 0.04 },
  },
  levels: { 1: "overworld", 2: "overworld", 3: "caves", 4: null },  // null = silent
  crossfadeSeconds: 1.5,
});

music.playFor(campaign.state.stageIndex + 1);   // at every level start — that's it
```

`playFor` on a piece already sounding is a **no-op**, which is the whole
integration: call it on every level start and a retried level, or two adjacent
levels sharing a track, will not restart the music. An unmapped level leaves
the music alone; a level mapped to `null` is deliberately silent. `play(name)`
and `stop()` are underneath for moments the level map cannot express — a
game-over sting, a menu theme — and both take `{ fadeSeconds }` when the
configured crossfade is not the right length.

A track is a URL plus intent: `volume` under the shared master gain, `loop`
(the default), or `next` — the piece that starts when this one ends, which is
both "intro hands off to its loop" and "the album plays through". `loopStart`/
`loopEnd` trim the loop seam, because MP3 encoder padding gaps at the joint.

Music is presentation, always. Nothing here goes inside `step()` — the game
maps its own state to a track name out here, and a rollback re-running a tick
never touches the music. `enabled = false` pauses in place and remembers what
was asked for; `preload()` decodes during a load screen; `resume()` warms the
context from a gesture, so `createLifecycle({ audio: music })` works the same
as with the other two. Loading is `fetch` + `decodeAudioData`, both swappable,
so the tests run in node without an audio device — and failures report as
`music.load-failed` rather than as unexplained silence.

A track may be **rendered instead of fetched**: `{ render: (sampleRate) =>
Float32Array }` in place of `src`. It is called once, at the context's own
sample rate, and its samples are cached and played like a decoded file — which
is how a song from `@ccllc/arcade/song` becomes a level's music with no audio
file in the build. A render that throws is a failed load like any other, and
reports `music.load-failed`.

### `platform/midi`

A MIDI keyboard as an input device. Web MIDI is asked for once, every input is
listened to, and a keyboard plugged in afterwards is picked up without asking
again.

```js
import { createMidiInput } from "@ccllc/arcade/platform";

const midi = createMidiInput({
  onNote: ({ type, pitch, velocity }) => (type === "on" ? press(pitch, velocity) : release(pitch)),
  onDevices: (names) => showDevices(names),
});

const result = await midi.connect();   // from a click: the browser asks the user
if (!result.ok) showWhy(result.error); // "unsupported" | "permission-denied" | "no-device" | "failed"
```

`connect` never rejects: the four ways it can fail are four values of
`error`, because each wants a different sentence on screen — this browser has
no MIDI, the user said no, nothing is plugged in, or something else broke.
A refusal and a failure also report `midi.connect-failed`. A note-on with velocity zero is
delivered as an `off`, which is how most keyboards send one. `readMidiNote`
is the decoding by itself, for a host with its own access to the bytes.

Like every input here it is presentation: a note from a keyboard belongs in
the game's input for a tick, not inside `step()`.

### `platform/lifecycle`

Three behaviours each game had one of: pausing when the tab is hidden
(SpeegeBall), releasing held inputs on blur (Pinball), and resuming the audio
context on the first gesture (both, differently). Each is a few lines, and
each is a real bug in whichever game lacks it.

```js
import { createLifecycle } from "@ccllc/arcade/platform";

const lifecycle = createLifecycle({ loop, input, audio, onPause: showPauseCard, onResume: hidePauseCard });

pauseButton.addEventListener("click", () => lifecycle.toggle());   // a pause the player asked for
```

Hiding the tab pauses and showing it resumes (`pauseOnHide`, on by default) —
**unless the player paused on purpose**. `pause()`, `resume()` and `toggle()`
are the player's, and coming back from a hidden tab does not silently resume
a game they stopped. `pauseOnBlur`, off by default, does the same for a
window losing focus; with it off, a blur still calls `input.releaseAll()`, so
a key held through alt-tab does not stay held.

A pause calls `loop.setPaused(true)`, then `input.releaseAll()`, then
`onPause`. Given `audio`, the first `pointerdown`, `keydown` and `touchstart`
each call its `resume()` — `createAudio`, `createMusic` and `createSfxPlayer`
all have one. Every argument is optional and read by shape, `document` and
`window` are injectable, `paused` reads the state, and `destroy` removes the
listeners.

### `platform/frame-cap`

A ceiling on frames a second, for the player who asks for one in the
settings: a hot laptop, a battery, a fan. It has the shape `createLoop`
already takes as its scheduler, so it goes in between the loop and the
browser and nothing else changes.

```js
import { createLoop } from "@ccllc/arcade/core";
import { createFrameCap } from "@ccllc/arcade/platform";

const frames = createFrameCap({ cap: () => settings.get("frameCap") });   // read every frame: applies live
const loop = createLoop({ requestFrame: frames.request, cancelFrame: frames.cancel, update, render });
```

Frames are due on a steady beat `1000 / cap` ms apart rather than "at least
that long since the last", so 90 on a 120 Hz screen draws three refreshes in
four, where a minimum gap would draw every other one and give 60. A beat
fallen far behind (a slow screen, a background tab) starts again from now
instead of racing to catch up, and a refresh within a millisecond of the
beat counts as on it. A cap of 0, `Infinity` or anything not a positive
number passes every frame. `requestFrame` and `cancelFrame` are injectable,
which is how the tests drive it. Burrow Brawl and Carnage had each written
this file, the same one, byte for byte.

### `render`

The game owns the picture; this module owns reusable work around it. Layer,
tile and sprite caches avoid repainting pixels whose complete key did not
change. `createPixelPresenter` is the other end of the frame: it enlarges a
fixed-size original-engine framebuffer with nearest-neighbour sampling, then
optionally adds source scanlines, physical-display scanlines, an LCD cell
grid, or a whole CRT tube.

```js
import { createPixelPresenter } from "@ccllc/arcade/render";

const original = new OffscreenCanvas(320, 200); // emulator/remake output
const modern = new OffscreenCanvas(1280, 800);  // replacement art or HUD
const presenter = createPixelPresenter(document.querySelector("#game"), {
  width: 320,
  height: 200,
  pixelAspect: 1.2,
  scaleMode: "integer",
  filter: "source-scanlines",
});

drawOriginalEngine(original.getContext("2d"));
drawModernHud(modern.getContext("2d"));
presenter.present(original, { overlay: modern });
```

The overlay may have a different resolution. It is stretched smoothly across
the same viewport **after** the base filter, so new high-resolution graphics
stay clean while the original engine keeps its chosen display treatment. Both
inputs may instead be `{ width, height, data }` RGBA buffers, which lets an
emulator hand over memory without teaching the presenter its palette or game
rules.

The three modest effects name their coordinate system explicitly:

- `source-scanlines` follows rows in the original framebuffer, so the result
  stays attached to the art at every window size.
- `display-scanlines` follows backing-store rows, producing stable physical
  bands independent of source resolution.
- `lcd-grid` draws gaps between original pixel cells.

The fourth, `crt`, is the tube shader the Abuse port wrote first and then took
out on visual feedback: beam-profile scanlines whose width follows each row's
brightness, phosphor halation, convergence error, an aperture grille locked to
source pixels, luma-riding speckle, a rolling band, barrel curvature, vignette,
mains flicker and a rounded tube mask, composited in linear light. Three knobs
and no more: `crtAmount` scales every stage, so 1 is the full tube, about 0.45
is subtle, and 0 is the raw picture; `crtGlow` and `crtNoise` trim the halation
and the speckle within that. It is opt-in and never the default. The speckle,
band and flicker animate at the rate you call `present`, so with `crt` present
every display frame even when the source did not change. The Canvas2D fallback
is a still approximation, dimmed source rows and a vignette; halation,
convergence and curvature need WebGL2.

`backend: "auto"` uses WebGL2 and falls back to Canvas2D with nearest-neighbour
scaling and a cached effect mask. It does not silently drop the overlay or the
selected effect. `scaleMode: "integer"` snaps letterboxed enlargement to whole
backing pixels when the display is large enough, but still permits downscaling
on a small window. Use `toSource(clientX, clientY)` for pointer mapping, call
`configure` for live filter changes, and `destroy` with the page that owns the
canvas.

**The caches are the first two modules**, `layers` and `sprites`, and they
are where the frame time is: measured over a 20×14 view of three tile layers,
path-drawn tiles cost 3.35 ms a frame and blitting three cached layers costs
0.011 ms. Nothing here knows what a tile or a sprite looks like. The game
supplies a paint callback, and the cache decides only whether to call it.

```js
import { createLayerCache, createTileLayer, createSpriteCache } from "@ccllc/arcade/render";

const resolution = display.viewport.scale * display.viewport.dpr;   // see below

const backdrop = createLayerCache({ width: 1280, height: 720, resolution });
backdrop.draw(ctx, `${level.id}:${skin.id}`, (own) => paintBackdrop(own));   // repaints when the key changes

const tiles = createTileLayer({
  tileSize: 32, cols: level.cols, rows: level.rows, viewWidth: 1280, viewHeight: 720, resolution,
  paintTile: (own, col, row) => drawTile(own, level.tileAt(col, row), col * 32, row * 32, 32),
});
tiles.draw(ctx, camera.x, camera.y, level.revision);   // do not also translate by the camera

const sprites = createSpriteCache();
const ship = sprites.sprite(`ship@32:${skin.id}`, 32, 32, (own) => paintShip(own));   // baked on a miss
sprites.draw(ctx, ship, player.x - 16, player.y - 16);
```

`createLayerCache` is a picture kept on its own canvas, repainted when its
**key** changes and blitted otherwise. The key is whatever the picture
depends on, folded into a string or a number by the caller, and comparing it
is the whole invalidation policy; `invalidate()` forces the next draw to
repaint. `paint` draws in the layer's own units and never learns the
resolution.

`createTileLayer` is the scrolling-tilemap case built on it. It caches the
visible tile window plus a `margin` of tiles, keyed on that window's origin
and on a `revision` you bump when the picture changes without the camera
moving — a broken tile, an edited level — so between tile-boundary crossings
the whole map is one `drawImage`. `paintTile` draws one tile in level
coordinates, exactly as a game's own loop does. Animated tiles do not belong
in it: bake the still ones and draw the moving few over the top.

`createSpriteCache` serves procedural and raster sprites through one
mechanism, because a procedural sprite is a recipe and a recipe can be baked.
`sprite(key, width, height, paint)` returns a region, baking it on a miss
into shelf-packed pages — 1024 pixels square and four of them unless
`pageSize` and `maxPages` say otherwise — and `image(key, source)` is the
same door for anything `drawImage` accepts. The key must name everything that
changes the pixels: a tile keyed `"wall"` and drawn in two palettes is a bug,
`"wall@16:dusk"` is not. When the pages are full the cache is thrown away
whole rather than evicted from, and `generation` moves so a holder of an old
region can notice; `clear()` does the same on purpose, after a skin change.

**`resolution` is the option to get right on the two layer caches.** A game
drawing through a letterbox or a device-pixel-ratio transform is not at 1:1.
Cache such a layer at the default `resolution: 1` and it is rasterised at
design size and magnified on every blit, which is worse than not caching.
Pass the scale the destination uses — from `createDisplay`, that is
`viewport.scale * viewport.dpr` — and a cache pixel is a device pixel.

`repaints`, `bakes` and `resets` are counters, for a test or a readout: the
number that stops climbing once warm is the win. Each cache takes a
`createCanvas` factory for use off a browser, where there is no canvas to
make and the default throws to say so.

**Motion interpolation** is the fourth module, and the one that decides
whether a fixed-step game looks smooth on a display faster than its
simulation. A 60 Hz simulation drawn directly holds each pose for two frames
of a 120 Hz panel, then three when scheduler jitter walks the step boundary
across a frame — a 2-3-2-3 cadence felt as judder. `createLoop` already hands
`render` the missing fraction as `alpha`; `createMotionInterpolator` is the
remembering half:

```js
import { createMotionInterpolator } from "@ccllc/arcade/render";

const motion = createMotionInterpolator({ snapDistance: 64 });

// after each simulation step:
motion.begin();
for (const thing of world.things) motion.put(thing.id, thing.x, thing.y, thing.angle);

// when drawing, with the alpha the loop provides:
const pose = motion.at(thing.id, alpha, scratch) ?? thing;
```

Interpolating draws up to one tick behind the simulation — 16.7 ms at 1/60,
half that at 1/120 — which is the right trade for these games; extrapolation
has no lag and overshoots at every wall. It is presentation and never writes
the simulation, so determinism and replays are untouched, and it is
rollback-safe by construction: a correction re-steps the ticks, `put` runs
again, and the buffer ends holding the corrected poses. Discontinuities do not
smear — an id that misses a tick snaps (which covers pooled ids being
reissued), a single-tick move past `snapDistance` snaps (teleports, doors),
and `snap()` snaps everything (level loads, camera cuts). Pass a scratch
object to `at` and steady state allocates nothing, which matters: at hundreds
of calls a frame, an interpolator that feeds the garbage collector would cause
the very hiccups `core/pacing` exists to catch.

`pacing-demo.html` at the repository root shows the raw and interpolated
draws of one simulation side by side.

**The chunked layer** is the tile cache for a camera that zooms.
`createTileLayer` keeps one window the size of the view, which a zoom-out
outgrows at once, and repaints the whole window whenever the camera crosses a
tile edge, which is a stall when the art is expensive. `createChunkedLayer`
keeps the world as square chunks instead, each painted the first time the view
reaches it and kept until `maxChunks` makes it the least recently drawn to go:

```js
import { createChunkedLayer } from "@ccllc/arcade/render";

const ground = createChunkedLayer({
  width: cols * TILE, height: rows * TILE, chunkSize: 12 * TILE, maxChunks: 90,
  paintChunk: (ctx, x, y, size) => paintTilesIn(ctx, x, y, size),   // world coordinates
  placeholder: (ctx, x, y, size) => drawMinimapPatch(ctx, x, y, size),
});

const budget = { paints: 3 };   // per frame, shared by every view
ground.draw(ctx, camera.left, camera.top, camera.right, camera.bottom, budget);
```

`paintChunk` draws in world coordinates, the chunk's translation already on
the context, and is told the chunk's rectangle so it can read neighbours
past its edges for shadows and blends. `draw` paints at most `budget` chunks
(a number, or an object whose `paints` it spends, so the two halves of a
split screen share one frame's), draws `placeholder` for a chunk still due,
and returns how many it painted. `warm` paints a rectangle with no budget,
before a match; `invalidate` lets a rectangle go, or everything, after an
edit. A canvas let go is reused by the next chunk painted. Carnage's arenas,
up to 300 tiles of 40 pixels on a side, are where it came from.

**The view camera** decides what a view shows, and is presentation:
`runnjump` and `topdown` have cameras inside their step because an
auto-scroller's edge can kill, and this one may use the wall clock and
`Math.random` and never reaches `step()`. Burrow Brawl and Carnage had each
written one, and it is the two together:

```js
import { createViewCamera } from "@ccllc/arcade/render";
import { attachCameraGestures } from "@ccllc/arcade/platform";

const camera = createViewCamera({ viewWidth: 1600, viewHeight: 900, worldWidth, worldHeight, maxZoom: 4 });
attachCameraGestures(arena, camera, { toView: (x, y, out) => Object.assign(out, display.toWorld(x, y)) });

// every frame, before drawing: what to look at is the game's choice
camera.update(dt, { x: hero.x + hero.vx * 0.3, y: hero.y, rate: 5, deadZone: 0.3 });
ctx.save();
camera.apply(ctx, viewport.scale * viewport.dpr);   // edges on whole device pixels
drawWorld(ctx, camera.left, camera.top, camera.right, camera.bottom);
ctx.restore();
```

- **Inside the world.** The view never shows past the world's edges; a world
  smaller than the view on an axis is centred on it. Leave the world's size
  out for none.
- **Follow.** `update` eases toward its target at `rate` per second and does
  not move at all while the target is inside `deadZone`, a share of the
  half-view, so a character shuffling about does not drag the world with it.
  A lead is the caller's to add. Pass no target to stand still.
- **Zoom.** `zoomTo` and `zoomBy` ease in log space, so doubling and halving
  take the same time, between `minZoom` and `maxZoom`. Given a view point, the
  world under it stays under it for the whole ease; `pinch` does the same at
  once, carrying the world from one point to another.
- **A hand on the view.** `panBy` moves the world 1:1 with a drag, `hold`
  says a pointer is down, and following waits `followPause` seconds (3) after
  either, or after a zoom about a point. `reset` eases back out and follows
  at once; `snapTo` jumps, for a new match or a cut.
- **Shake.** `kick(amount)` shakes by up to that many world units, decaying at
  `shakeDecay` a second; the bigger kick wins. `left`, `top`, `right` and
  `bottom` include it, for culling; `toView` leaves it out, for an arrow on
  the HUD.
- **Units.** The view is in whatever units the context is in when `apply`
  runs: a display's design pixels, or one half of a split screen after the
  caller has translated to it and clipped. `toWorld` and `toView` convert,
  writing into an `out` object when one is passed, so a frame allocates
  nothing.

`attachCameraGestures` (`platform`) is the pointer half, from Burrow Brawl:
the wheel zooms about the pointer (ctrl+wheel, a trackpad pinch, more
sensitively), a drag with any button pans once it passes a few pixels, so a
click stays a click, and two fingers pinch and pan at once. It eats the click
or context menu that ends a drag, keeps the middle button from autoscrolling,
and leaves buttons, links and form fields alone so a HUD over the canvas
still works. By default the view fills the element; pass `toView` (a
display's `toWorld`) and `unitsPerPixel` when it does not. It drives anything
with `zoomBy`, `pinch`, `panBy` and `hold`, and returns a function that
removes its listeners.

### `skin`

The Skin Lab's 17-token contract plus a `canvas.*` group of eight, because
games draw with `ctx.fillStyle` and a skin system that only reaches the DOM
leaves the actual game unskinned.

```js
const skin = deriveSkinFromHue(82);       // SpeegeBall's whole palette, from one number
const colors = useSkin(skin);             // writes --game-* vars, returns canvas colours
ctx.fillStyle = colors.accent;
```

`parseSkinFile` is the only code in the repo that treats user content as
hostile — it rejects values containing `;{}`, `url(`, `var(`, caps lengths, and
checks each against `CSS.supports`. Point it at imported levels too, not just
skins.

Seven skins are built in. The three game palettes (`workshop`, `sector`,
`voidcut`) are what the games already shipped, transcribed onto the token
names, so adopting the contract is a rename rather than a redesign;
`starship`, `ember`, `paper` and `high-contrast` come from the Skin Lab,
extended with the canvas group. `builtInSkins` is the list, `skinsById` the
lookup, `defaultSkin` is `workshop`, and `findSkin(id)` answers the default
for an id it does not know.

`useSkin` is three calls that can be made separately. `applySkin(skin,
element)` writes each token as a `--game-*` custom property;
`applyThemeColor(skin)` sets the page's `theme-color` meta to
`surface.canvas`; `skinCanvasColors(skin)` is the frozen object of canvas
colours, keyed without the prefix — `ground`, `grid`, `accent`,
`accentBright`, `danger`, `alt`, `dim`, `ink`. `useSkin(skin, { target,
document, themeColor })` is for a skin that belongs to one element rather
than the page, and `skinToCss(skin, selector)` is the same variables as
static CSS, for a build step or a `<style>` block.

The contract is data. `tokenDefinitions` gives each token a type (`color`,
`dimension`, `shadow`, `fontFamily` or `duration`), a label and a group;
`skinTokenNames`, `domTokenNames` and `canvasTokenNames` are the lists;
`tokenToCssVariable("surface.panel")` is `--game-surface-panel`;
`isValidTokenValue(name, value)` is the per-type check `parseSkinFile`
applies; and `SKIN_CONTRACT_VERSION` is 2, which a skin file has to declare
as its `contractVersion` or `parseSkinFile` refuses it. What survives
validation is layered over the fallback skin you pass, so the result is
always complete.

`deriveSkinFromHue` takes `{ id, name, dark, dangerOffset, altOffset, base }`:
`dark: false` flips the lightness for a light skin, the two offsets are how
far the hazard and secondary colours rotate from the hue (285 and 175, tuned
by eye in SpeegeBall), and `base` keeps another skin's radii, shadow, fonts
and motion.

The other direction exists too. `serializeSkin(skin)` is the JSON
`parseSkinFile` reads, with unsafe values dropped on the way out as well;
`downloadSkin(skin, name)` hands the player a `.skin.json`; and
`defineSkinFormat` is the whole document format — share links, a size cap,
refusal reasons — whose output is still a valid plain skin file. It takes a
`fallback` skin beside the usual options.

### `hud`

The heads-up display as a document. Every game here drew its score
differently — JSX over a CSS module, a hand-positioned `<div>` per readout,
`fillText` inside the render pass — and none could be restyled without
editing the game. A HUD is instead a list of **readouts** in five kinds
(`number`, `icons`, `time`, `bar`, `text`), each in one of seven **slots**
around the play field, a table of **style tokens**, and the author's own
**CSS** for whatever the tokens do not reach.

```js
import { createHudPreset, mountHud } from "@ccllc/arcade/hud";

const hud = mountHud(overlay, createHudPreset("Arcade"));   // overlay sits over the canvas
// …after each step, from the render pass, never inside it:
hud.update({ score: state.score, lives: state.lives, wave: state.wave });
```

`mountHud` builds the DOM once, inside a **shadow root** by default, so the
author's stylesheet is the HUD's own and the page's cannot reach in. Custom
properties still inherit across that boundary, which is how a skin reaches
the HUD: `.hud { --hud-accent: var(--game-action-primary) }`. `update`
takes values by field id and touches only the readouts whose display
changed — a frame where nothing moved costs nothing — and a changed readout
wears `is-changed` with `data-delta="up|down"` for a moment, which is the
hook the default pop and shake hang off.

The DOM is a **published contract**, `HUD_HOOKS`: `.hud-field[data-field="score"]`,
`.hud-label`, `.hud-value` with `.hud-zeros` and `.hud-text` inside it,
`.hud-icon.is-on`, `.hud-bar-fill` with `--hud-fill`, `.hud-field.is-low`,
and every token as `--hud-*`. The stylesheet is three layers in one sheet —
the base rules, the tokens as `.hud { --hud-size: 26px; … }`, then the
author's CSS — so anything the base decided can be overridden with an
ordinary rule, per readout if wanted, and no `!important`.

The author's CSS is user content inside a `<style>` element, so it is held
to the skin file's standard: `sanitizeHudCss` refuses it whole for `@import`,
an angle bracket, a backslash escape, `expression()`, a script URL, or a
`url()` that is not an inline `data:image/`, and a document that has been
through `normalizeHud` never carries a sheet a mount would refuse. Five
presets (`Arcade`, `Modern`, `LCD`, `Backglass`, `Platformer`) are whole
documents to start from; `defineHudFormat` makes one a save file and a
share link; `hudToHtml` and `hudToCss` are the static way out; and
`HUD_STYLE_FIELDS` / `HUD_FIELD_FIELDS` are the schemas a property panel
renders. The designer on the site is those functions with sliders on.

Presentation, not simulation: a HUD reads what the simulation exposes and
writes nothing back, so it lives with the particles and the sound, outside
`step`, and may differ between two players in a co-op match.

### `sprite`

Three kinds of drawn thing, and the two picture pipelines that connect
them. `raster` is a pixel grid — one CSS colour string per cell, `""` for
transparent, capped at 128×128. `image` is a full-resolution picture
carried as a base64 data URL. `vector` is shapes.

**They are three kinds rather than two with a storage mode**, and the cap
on `raster` is why: 128 square is already 16,384 strings, and 1024 square
would be a million per sprite. A grid of named colours is the right
structure for pixel art — it is what makes palette swaps and indexed
rendering work — and the wrong one for a photograph. So they convert into
each other instead, which is what `quantize` is for.

```js
import { decodeGif, rgbaToPixels, isImageData } from "@ccllc/arcade/sprite";

const { frames } = decodeGif(bytes);                    // every frame, composited
const pixels = rgbaToPixels(frames[0].rgba, w, h, 32, 32, { colors: 16 });
```

`gif` is a GIF87a/89a decoder written by hand — global and local colour
tables, interlace, transparency, all four disposal methods — because the
browser's `ImageDecoder` is browser-only and this has to run under `node
--test`. It is also the only way to see past frame one: `createImageBitmap`
hands back a standing pose where the file held a walk cycle.

`quantize` is the other half: area-average a picture down to a grid (alpha
premultiplied, which is what stops a downsampled sprite growing a dark
halo along every edge), then median-cut a palette that suits that picture.

An `image` asset's `data` is the first thing this package stores that a
browser *interprets* rather than displays, so `isImageData` allows exactly
`png`, `jpeg` and `webp` — SVG is a document format with a script element,
and an asset list arrives inside documents strangers share. The bytes ride
in the document, which means a full-resolution image saves and opens as a
file at any size but cannot become a share *link* past the cap; that cap
governs links only.

**Animation is the third document here, and it is what makes a character.**
A clip is frames — each naming a sprite, holding for a duration, optionally
mirrored — under one of three modes (`loop`, `once`, `pingpong`). A set is
clips plus **state bindings**: which clip plays while the game is in a
state it names.

```js
import { animationFrameAt, clipForState } from "@ccllc/arcade/sprite";

// { walk: "clip-8", idle: "clip-2", hurt: "clip-5" }, and a fallback.
const shown = animationFrameAt(hero, player.anim, player.animAge);
```

`clipForState` answers in one order and it is worth knowing: the binding
the set declares, then a clip **named** for the state, then the set's
`fallback`, then nothing. The second step is why every set authored before
bindings existed keeps working untouched, and the last is `undefined`
rather than clip zero on purpose — a renderer quietly showing the first
clip is how a missing *hurt* animation ships as a character who idles
while being hit.

`clipFrameAt` and everything over it are **pure functions of the clip and
a time**, so a renderer asks fresh every frame and a rolled-back tick
cannot be holding a stale cursor — there is no cursor. Float boundaries
are deterministic rather than pretty: with 0.1/0.2/0.3 durations the edge
between frames two and three sits at 0.30000000000000004 on every machine,
and the tests pin that rather than round it away.

Drawing stays out: `drawAnimationState` in
[`@ccllc/studio/render`](../studio/README.md#render) is the play-time call,
and it is one function over these.

Bindings arrived on 2026-09-07 as **animation document version 2**. A v1
file opens as a set with no bindings; a v2 file is refused by an older
build, which is the point of the number. A set *embedded* in another
document — a runnjump level does this — carries no envelope and so no
version, and there the bindings appear or are dropped by whichever
normalizer runs. Both directions degrade to the name match.

### `patterns`

Bullet patterns: modulated emitters for designed fire — arrays of bullets in
fans and rings, spun, oscillated and automated over time. Promoted out of
`shmup` on 2026-08-22, the day a second genre wanted them: a platformer
turret fires the same three-way spread. `shmup` still re-exports everything
here, so nothing that imported it from there broke, but the subpath is the
one to import:

```js
import {
  createPatternPreset, createBulletPatternRuntime,
  advanceBulletPattern, advancePatternProjectiles,
} from "@ccllc/arcade/patterns";

const pattern = createPatternPreset("Aimed Fan");
const runtime = createBulletPatternRuntime(pattern);   // what accumulates; the pattern stays a document
let bullets = [];

// each simulation step:
bullets.push(...advanceBulletPattern(runtime, pattern, dt, {
  origin: { x: turret.x, y: turret.y },
  target: { x: player.x, y: player.y },     // read by emitters whose aimMode is "aimed"
  rotation: turret.facing,                  // degrees the whole pattern faces
  currentProjectiles: bullets.length,       // counted against the pattern's projectileCap
}));
bullets = advancePatternProjectiles(bullets, dt, { width: 960, height: 540 });
```

The host contract is that one context object — an origin, an optional aim
target, a facing, a scale and a projectile budget — which is what lets the
same module drive enemies, player weapons, satellites, an authoring preview
and a site demo without forking the rules. `advanceBulletPattern` returns
what was fired this step and the caller owns the list;
`advancePatternProjectiles` moves and ages it and returns the survivors,
dropping what has outlived its lifetime or left the bounds by more than
`margin`. A projectile is plain data — position, velocity, radius, power,
colour and a sprite *name* — and what it looks like is the renderer's
business. `runtime.dropped` counts the ones the budget refused.

`PATTERN_PRESETS` names the nine starters. `estimateBulletPattern` gives
bullets per second, the most alive at once and a density warning, before a
pattern reaches a game. `normalizeBulletPattern` is what to run over anything
imported: it clamps, never throws, keeps at most six emitters, and answers
the default pattern for input it does not recognize. `duplicatePattern` is a
deep copy under new ids, and `defineBulletPatternFormat` is the pattern as a
`.pattern.json` file and a share link.

Trigonometry comes from `core/trig`, and nothing on the advance path reads
the clock or `Math.random` — that appears only in the id factories, which
run at authoring time. The designer over these documents is
`BulletPatternStudio` in `@ccllc/studio`.

### `shmup`

A scrolling-shooter generator: what a level is made of, how a placed formation
becomes entities, and the step that turns the two into a run. Lifted from
Starline, which is the only game here that had an authoring model for the genre
at all.

A sibling of `core` rather than part of it. `core` is what every game imports;
a genre belongs beside it, or the thing everything depends on starts carrying
opinions about enemy formations.

It was twin-stick before there was a word for it here — a stick for the ship
and a second one for the satellite, with a pointer as a third way to steer
that. What it lacked was a *quantized* vector, so `normalizeWorldInput` puts
both through `core/stick`: clamped to the unit disc, quantized, response
curves untouched. `step` calls it defensively; call it yourself at the edge if
you record or transmit your input, because quantizing downstream is exactly
what makes a tape disagree with the run it claims to be.

```js
import { createWorld, defineLevelFormat, idleInput, normalizeLevel } from "@ccllc/arcade/shmup";

const level = normalizeLevel(JSON.parse(saved));
const world = createWorld(level);

world.step(1 / 120, { ...idleInput(), dx: 1, fire: true });
world.state.score;              // read whatever you need, as often as suits
world.drainBursts();            // explosions it asked for; you decide what they look like
```

**Data in, state out.** The world never calls back, never touches a canvas and
never reads a clock. Nothing draws — a generator that owned a sprite would be
one game rather than a package — so an explosion is a *request* the renderer
answers, which is also what keeps `Math.random` out of the simulation.

**Bullet patterns** (`patterns`) are the bullet-hell layer: modulated emitters
— arrays of bullets in fans and rings, spun, oscillated and automated over
time — described as a versioned JSON document (`BulletPatternDefinition`) and
advanced by a host that supplies only an origin, an optional aim target, a
facing and a projectile budget. A `Weapon` may carry one, on an enemy, a
player slot or a satellite, and the world fires it in the step; run
`normalizeBulletPattern` over anything imported, the same stance as
`normalizeLevel`. The authoring surface for these documents is React and
lives in `@ccllc/studio` (`BulletPatternStudio`); this module is the whole
simulation of them.

**It is deterministic.** No `Math.random`, no `Date.now`;
weapon cooldowns are in elapsed simulation seconds rather than wall-clock, and a
test fails the build if a step reaches for either. Trigonometry, which is not
bit-identical across engines, comes from `core/trig`, and a second test fails
the build if a step calls `Math.sin` or any of its relatives, so two
*different* machines agree as well as one machine replaying itself. The call
sites it replaced are written up in
[docs/future.md](https://ccllc.visualstudio.com/Games/_git/GameBase?path=/docs/future.md).

`defineLevelFormat` wires `normalizeLevel` into `core/document`, so a level
gets the versioned envelope, refusal of foreign and future documents, downloads
and base64url share links without the game arranging any of it.

**A level has one of three modes** (`LEVEL_MODES`): `horizontal`, `vertical`
and `arena`. An item's `x` is always how far along the level it is and its
`y` where across it; the mode changes only which way that maps onto the
screen, and in the arena — one unscrolled screen — the camera shifts no
positions at all and is purely the wave clock, which keeps `length`, progress
and victory meaning what they always have. `viewSpans(mode)` is the view's
extent along the scroll axis and across it: 1280 by 640 (`VIEW_W`, `VIEW_H`),
except `vertical`, which is the 640 square with the wide screen's flanks left
to the renderer. Modes arrived with level version 4; a version 3 level opens
as `horizontal`.

**A Game owns its Levels**, and everything they share. Until it existed a
level was the whole document, so two levels of one game could not share a
sprite without a copy in each. `normalizeShmupGame` makes a valid game — a
name, the ship, sprite assets, saved components, `rules.lives` and up to
sixty levels — from whatever it is handed, including a bare level, which
becomes a one-level game; that is how every level saved before Games still
opens. The engine never learned the word:

```js
import { createWorld, emptyShmupGame, gameLevel, gameWithLevel } from "@ccllc/arcade/shmup";

let game = emptyShmupGame("Starline");
const level = gameLevel(game, 0);            // a whole Level: the game's ship, sprites and components spliced in
const world = createWorld(level);
game = gameWithLevel(game, 0, editedLevel);  // the other direction: the shared parts stripped back out
```

`gameLevels(game)` is every level self-contained, which is what an export
writes, and `defineShmupGameFormat` is the game as a document, with a cap in
megabytes because a game carries the image sprites its levels share. The
three names carry `Shmup` because `runnjump` has a `normalizeGame`,
`emptyGame` and `defineGameFormat` of its own.

**A hitbox is the shape a sprite is struck within**, for when a circle is not
enough: a circle covers the art and the empty space around it, so a shot that
visibly misses a wing still connects. An item may carry
`hitbox: { shapes }` — circles and polygons in the sprite's own frame, x
right and y down, one unit the item's `size` — and the world tests against
those, turned by the same facing the renderer draws. An item without one is
struck exactly as it always was. `normalizeHitbox` validates one (at most 48
shapes, 64 points to a polygon) and `hitboxHitsCircle` is the test itself, a
disc against the hitbox, because a bullet, the ship's nose and the satellite
are all discs.

`hitboxFromMask(mask, { mode })` reads a hitbox off a picture: `"outline"`
traces the solid pixels as polygons with holes filled, and `"circles"` covers
them with discs that stay inside the art. The mask is `width`, `height` and
alpha values, so this module never touches a canvas and the derivation is
deterministic — the same picture always yields the same hitbox.
`rasterizeHitMask` in `@ccllc/studio` makes the mask from a drawn sprite, and
`HitboxEditor` there is for drawing the shapes by hand.

**Replays are what the determinism is for.** Record the input on every step and
a run can be re-simulated exactly — ghost runs, attract demos, and a bug report
that reproduces, with no server:

```js
const recorder = createRunRecorder({ step: 1 / 120, meta: { level: level.name } });
recorder.capture(input);        // once per step, before world.step
world.step(1 / 120, input);

const same = replayRun(createWorld, level, recorder.toJSON());
```

Entries are stored per *change*, not per step, so ten seconds of one held button
is one entry. A recording is **not self-contained** — it replays against a level,
and nothing in it can detect being played against the wrong one, so store the
two together.

**This is `net/input-log` now**, as of 2026-08-25. It had its own recorder for
as long as that module stored only bits, because this world takes analogue
sticks and a pointer and rounding those to held/not-held would make a replay of
a pad session diverge from the run it claims to be. Analogue channels closed
that gap, and a second recorder with no remaining argument is a copy.

What stayed is the part that was always this module's own: **which channels a
shmup run has.** Two bits — `fire`, and whether the pointer is engaged — and
three sticks: `move`, `satellite`, `pointer`. The pointer is the interesting
one, because a position is not a direction: it is mapped linearly across the
view rather than clamped to the unit disc, and because the world rounds it to
the whole pixel first, that mapping round-trips with **zero** error across the
entire 1280×640 view.

Version 1 recordings still play. `migrateRunRecording` converts them, is a
no-op on a current one, and is lossless in the only sense that matters — a
version 1 tape held raw floats that `world.step` was going to quantize on the
way in anyway. The recorder also gained `rewindTo` from the merge, which it
never had: a host that scrubbed its world backwards used to desynchronise its
recording from its run with nothing to say so.

### `editor`

The construction-set half of a game, with no opinion about how it is drawn.
Nothing here touches the DOM, React, or a canvas — which is what lets Pinball
bind it to imperative DOM and Starline bind it to React state.

```js
import { createSelection, createEditorCommands, createKeymap } from "@ccllc/arcade/editor";

const selection = createSelection();
const commands = createEditorCommands({
  items: () => level.items,
  replace: (next, { coalesceKey }) => updateLevel({ ...level, items: next }, coalesceKey),
  selection,
  identify: (item) => item.id,
  clone: (item) => ({ ...item, id: uniqueId("item") }),
});

commands.update((item) => ({ ...item, x: item.x + 5 }), { reason: "nudge" });
commands.duplicate({ offset: (copy) => ({ ...copy, x: copy.x + 24 }) });
```

**`selection`** holds ids plus a primary — the item an Inspector binds its
fields to. Both games arrived at `setSelection(ids, primary)` independently,
with the same rule that the primary defaults to the last id; this adds the one
both were missing, that a primary which is not a member falls back rather than
going stale. `retain` is the filter both games hand-wrote after every undo and
every delete.

**`commands`** is deliberately small. What the games share is not `nudge` or
`rotate` — those are geometry, and a flipper and an enemy formation share none
— but the plumbing: read the items, apply something to the selected ones, write
them back, keep the selection pointing at something that exists, and hand the
write a coalesce key so a gesture is one undo step. So `update` takes the
transform rather than defining it, and `nudge` stays in the game, four lines,
in its own units.

**`keymap`** makes the shortcut table a value. Both games grew nearly the same
map as a long if-chain and both got the same three things subtly wrong in
places: `ctrl` has to mean Ctrl *or* Cmd, a bare letter must not fire while
Ctrl is held (or Ctrl+D duplicates on its way to Bookmark This Page), and
nothing fires while the user is typing except the save shortcut. `describe()`
renders a help panel from the same table the handler reads, which is the other
half of the point — both games maintain a printed shortcut list by hand today,
and both have drifted from the code at least once. `isTextEntry(target)` is
the keymap's own test for "the user is typing here", exported for a handler
that has to ask the same question.

**`tiles`** is headless grid painting, for the first construction set whose
canvas is a grid: `paintCell`, `paintLine` (Bresenham between two cells,
endpoints included — the drag stroke), `paintRect`, `fillRegion` (a
4-connected flood), `stampCells` and `liftCells` (paste and copy a block; a
negative value in a stamp is transparent, so a copied selection need not be a
rectangle), and `readCell`. The grid is a row-major array with its `cols` and
`rows`, coordinates are cells, and out-of-range coordinates clip rather than
throw — dragging a rectangle past the edge of the map is something an author
does every few seconds, not an error. Every operation is copy-on-write and
returns **the same array when nothing changed**, which is exactly what an
undo stack wants to know:

```js
import { paintLine } from "@ccllc/arcade/editor";

const cells = paintLine(level.cells, level.cols, level.rows, from.x, from.y, to.x, to.y, brush);
if (cells !== level.cells) updateLevel({ ...level, cells }, "paint");
```

**`shell`** is the construction-set shell's headless half: the one key table
and the one preferences schema every set shares, which is what makes a
shell drawable once (`@ccllc/studio`'s `Shell`) and a person's hands
transferable between sets. Four sets each wrote the table over `keymap` and
agreed on nearly everything — Ctrl+S, T and Shift+T, Esc, P, F8, Q and E
with Shift for the fine step, the arrows with Shift for the coarse one — and
each disagreed somewhere small: D duplicates in three sets and drives a car
in the fourth; F is full screen in three and "fit the track" in one.
`shellBindings(actions)` returns the standard bindings for exactly the
actions a set has, under the chords every set uses, with the labels the
help sheet shows; `describeShortcuts` turns `describe()` into the sheet's
groups; `keymapConflicts` is the test a set runs over its whole table so its
own letters cannot shadow a standard one. `defineShellSettings` is the
preferences store with the standard fields — text size, the played
picture's filter and its numbers, sound, the rate readout, how the rails
fold and how wide they are — and the set's own beside them, under one
namespace every set on an origin may share. With `shared: true` and a
namespace of its own, a set keeps the person's half (`SHELL_SHARED_FIELDS`:
everything but the rail widths) under `SHELL_SHARED_NAMESPACE` and its rails
and own fields under its own, so sets that live on one address agree on the
text size and keep their own rails; the first set to share brings its old
values with it. `readShellHome` says where home is when the page is a room
under the GameBase app, which marks its origin with the `gamebase-home`
cookie; at a set's own address it is null, so the same build draws the way
home only where there is one. [docs/SHELL.md](../../docs/SHELL.md) is the standard.

```js
import { createKeymap, shellBindings, keymapConflicts, defineShellSettings } from "@ccllc/arcade/editor";

const bindings = [
  ...shellBindings({ mode: () => mode, undo, redo, deleteSelected, nudge, test, present, leave, togglePause, toggleHelp }),
  { code: "KeyB", label: "B", description: "Brush", group: "Tools", when: () => mode === "edit", run: () => setTool("brush") },
];
if (keymapConflicts(bindings).length) throw new Error("a tool key shadows a standard one");
const keymap = createKeymap(bindings);
const settings = defineShellSettings({ fields: { players: { type: "integer", default: 1, min: 1, max: 4 } } });
// A set that shares an address with others:
const roomSettings = defineShellSettings({ namespace: "my-set", shared: true });
```

The pieces under those calls are exported too, for a set that draws its own
help or settings sheet. `chordLabel(binding)` and `keyName(code)` spell a chord the way the
help sheet does — `"Ctrl+Shift+S"`, `"Q / E"`, `"Del"` — so a set adding keys
need not hand-write the label. `SHELL_KEY_GROUPS` is the sheet's group order,
and `SHELL_DOCUMENT_SHORTCUTS` is the document bar's three chords as help
rows, for a set whose bar binds them itself. `shellSettingsFields({ rails })`
is the standard preference fields as `defineSettings` takes them, with
`SHELL_TEXT_SCALES`, `SHELL_FILTER_CHOICES`, `SHELL_DISPLAY_FIELDS` and
`SHELL_RAIL_LIMITS` the choices and limits a settings sheet offers.
`shellPresenterOptions(values)` turns the stored preferences into the options
`createPixelPresenter` takes, and `SHELL_HOME_COOKIE` is the cookie's name.

Not here: the pointer gesture machine. Both games run the same shape, but
Pinball's gestures carry curve control points and triangle vertices while
Starline's carry a camera offset and group offsets, and the residue after
injecting all of that looked likely to cost more in wiring than the duplication
costs. Recorded in `docs/future.md`, and revisited there on 2026-08-22 with a
third construction set in service: still no, because what the three sets'
gestures carry is still disjoint.

### `runnjump`

**2DRunNJump** — a platform-game generator: side-scrollers and fixed-screen
games both, Super Mario Bros.' shape and Donkey Kong's out of one engine.
The same contract as `shmup` — data in, state out, nothing drawn — with the
two things that genre could not have:

**It is bit-deterministic across machines.** The hot path is `+ - * /` and
comparisons; anything trigonometric goes through `core/trig`; a test bans
twenty-three `Math` functions and the clock from inside a step. That is the
property co-op stands on.

**The world snapshots.** `snapshot()`/`restore()` are plain-data copies,
designed in from the first slice because rollback needs them and they
cannot be retrofitted cheaply.

**It aims.** A `PadInput` carries `move` and `aim` beside its eleven booleans,
and the hero's `weapon.aimSource` decides what points the gun: `facing` is the
body and is the default, so a game written before this behaves identically;
`move` is Contra, where the d-pad steers the legs and the barrel together and
releasing it levels the gun; `stick` is Abuse and Time Soldiers, where a second
source aims independently of the feet and an aim you placed stays placed.
`weapon.aimResolution` gates it to any angle, eight ways or four. A pushed
`aim` also *places* the satellite rather than cranking it, which is Forgotten
Worlds — and the two held keys remain the fallback for anyone without a second
stick. All of it records and replays: `move` and `aim` are channels on the tape.

`AIM_FIELD_GROUP` is those two as `core/fields` rows, bound to
`game.player.weapon` the way `FEEL_FIELD_GROUPS` binds to `game.player.feel`,
so a construction set offers the choice instead of an author having to know the
word `aimSource`. The resolution row hides itself under `facing`, which has one
direction a side and nothing to gate.

```js
import { createStage, emptyGame, normalizeGame } from "@ccllc/arcade/runnjump";

const game = normalizeGame(JSON.parse(saved));
const stage = createStage(game, { players: 2 });

stage.step(1 / 60, [p1input, p2input]);   // a PadInput each
stage.state.score;                        // read whatever suits
stage.drainEvents();                      // sounds and bursts it asked for
```

An actor is a definition — hitbox, behaviours from a registry of
twenty-six, a reaction table (`stomped` → `becomeKind` is a shell, a boss
phase and a breaking block in one mechanism), optionally a
`BulletPatternDefinition` fired through `@ccllc/arcade/patterns`. The
player is entirely settings: abilities as flags, the feel as thirty
tunables with five presets, coyote time and the jump buffer on by default.
`createCampaign` chains levels; `createStageRecorder`/`replayStage` are
replays over `net/input-log`, one channel per `PAD_ACTIONS` boolean and
`PAD_STICKS` vector for each seat.

### `physics`

A small rigid-body world: boxes and circles under gravity, resolved with
sequential impulses — the cannon-and-crates genre in one module. Things stack
and stay stacked, topple, slide, bounce, and get launched; explosions are a
radial impulse applied where the blast actually reaches each body, which is
what tips a crate instead of sliding it out like a puck.

```js
import { createPhysicsWorld } from "@ccllc/arcade/physics";

const world = createPhysicsWorld({ bounds: { minX: 0, minY: 0, maxX: 720, maxY: 360 } });
world.addBox({ x: 360, y: 340, width: 2000, height: 40, static: true });   // the ground
world.addBox({ x: 500, y: 300, width: 40, height: 40, data: { kind: "crate" } });
world.addCircle({ x: 60, y: 200, radius: 12, density: 4, velocity: { x: 700, y: -200 } });

world.step(1 / 120);              // from a fixed-timestep loop
for (const body of world.bodies)  // draw x, y, angle however you like
  render(body);
for (const event of world.drainEvents())
  if (event.type === "contact" && event.impulse > 400) thud(event.x, event.y);

world.explode({ x: 500, y: 320, radius: 150, impulse: 900 });
```

The same contract as `shmup` and `runnjump` — data in, state out, nothing
drawn, deterministic (core/trig, no `Math.random`, no clock), and it
snapshots, warm-start impulses included, so a restored run continues on the
same bits. A test bans the approximated `Math` functions from a step and
another replays 2,000 steps to identical snapshots.

The solver is Box2D-Lite's shape: accumulated impulses with warm starting
across steps, Baumgarte positional bias, friction clamped by the normal
impulse, restitution only on a *fresh* contact — a real impact bounces, a
settling stack never feeds on its own internal speeds — and still bodies
sleep, waking when something moving touches them, when an impulse or blast
reaches them, never merely because a drowsy neighbour is there. Events are
begin-contact only, with the hit's impulse and approach speed; resting
contact stays silent, which is the promise sound effects lean on.

Masses come from `density × area / 1000`, so a 40×40 crate weighs 1.6 and
the impulses a game types stay in the hundreds. Pixels, seconds, +y down,
angles clockwise. Feed `step` a fixed dt (1/120 suits it); at cannonball
speeds nothing tunnels, and a `maxSpeed` clamp guards the blast-launched
extreme.

### `cannon`

The cannon genre — artillery versus arrangement, the game the `physics`
module was built for, as a package. A `CannonLevel` says where the cannons
stand, what the tower is built from, which blocks are the targets, and how
many shots the round allows; `createSiege` plays it — aim as one vector
(angle is the barrel, clamped to the cannon's arc; magnitude is the charge,
spanning `minPower..maxPower`), fire on the rising edge, one ball in flight
at a time, turns alternating when the shot resolves.

```js
import { createSiege, emptyCannonLevel, makeCannonBlock } from "@ccllc/arcade/cannon";

const level = emptyCannonLevel("First Keep");
level.blocks.push(
  makeCannonBlock("wood", 500, 302), makeCannonBlock("wood", 500, 266),
  makeCannonBlock("glass", 500, 230, { target: true }),
  makeCannonBlock("tnt", 540, 302),
);

const siege = createSiege(level);                       // normalizes for itself
siege.step(1 / 120, [{ aim: { x: 0.9, y: -0.3 }, fire: true }]);
for (const body of siege.physics.bodies) render(body);  // data says which block
for (const event of siege.drainEvents())
  if (event.type === "detonated") boom(event.x, event.y);
```

Damage is the engine's event stream read literally: a first-touch contact
carries its impulse, the block accumulates what lands above the `bruise`
floor, and past its material's `strength` it breaks — so a resting tower
takes no damage, ever, because resting contact is never reported. TNT
ignores damage and asks one question — was any single hit harder than its
`threshold`? A blast is a damage event as well as a launch, and a charge
inside one chains **in the same step**, so a chain's shape is the level's.
A target culled off the field counts as destroyed; all targets down wins
(unspent shots score); ammunition spent with targets standing loses; a
level with no targets is a sandbox and ends neither way.

Materials — `wood`, `stone`, `glass`, `metal`, `tnt` — are the module's
vocabulary and the level's tuning: a document re-tunes any field per level
(`materials: { wood: { strength: 999 } }`) but never adds a name.
`defineCannonFormat` is the level as a `core/document` — envelope,
refusals, share links, self-naming download — and
`createCannonRecorder`/`replaySiege` are replays over `net/input-log`, one
`fire` bit and one quantized `aim` channel per seat. Same contract as every
world here: data in, state out, nothing drawn, deterministic across
machines, and `snapshot()`/`restore()` carry the physics snapshot inside
the genre's, so rollback needs nothing retrofitted.

### `maze`

The grid genre — corridors, soft walls, bombs on a fuse, blasts that stop
at masonry, pickups under the rubble, and the last one standing. A
`MazeLevel` is a sealed arena of three tile codes (floor, wall, brick),
spawns, authored drops, and rules; `createMaze` plays the round — lane
movement with the cornering assist, bombs that block the cell they sit in
(except to whoever is still standing there), blasts that chain through
each other **in the tick they start**, flames that stay lethal for
`flameTicks`, and enemies that are fixed rules rather than dice: `walker`
turns clockwise at a block, `lefty` is its mirror, `chaser` walks
axis-greedy toward the nearest player, all deciding only at cell centres.

```js
import { createMaze, emptyMazeLevel } from "@ccllc/arcade/maze";

const level = emptyMazeLevel("Arena One");
level.drops.push({ col: 3, row: 1, kind: "range" });   // grows its own brick
level.enemies.push({ kind: "walker", col: 7, row: 5 });

const round = createMaze(level, { players: 2 });
round.step(1 / 60, [
  { move: { x: 1, y: 0 }, bomb: false },
  { move: { x: 0, y: 0 }, bomb: true },
]);
for (const event of round.drainEvents())
  if (event.type === "exploded") flash(event.cells);
```

**There is no randomness anywhere in the genre** — drops are authored,
enemies are rules, inputs are four directions and a button — which makes
this the most deterministic module in the package and the intended co-op
flagship. It is also the first game consumer of `core/stick`'s four-way
gate: the world snaps each seat's `move` through it, holding the gate's
history as simulation state, so a stick rolled around the gate keeps its
direction and a key pressed over another turns at once when the edge used
`stickFromKeys`. Co-op is versus or clear-the-enemies (`rules.versus`); a
double knockout is an honest `draw`. `defineMazeFormat` and
`createMazeRecorder`/`replayMaze` are the document and replay halves, the
same shapes every genre here ships.

### `topdown`

The genre that plays from above: sword-and-key dungeons, spell-and-loot
crawls, and horde arenas — **one module and three flavours**, because they
differ in data rather than in kind. The design is
[docs/TOPDOWN.md](../../docs/TOPDOWN.md).

**Read this first, because it is the format's centre: a room is a
rectangle over the tile grid, not a different structure.** A Zelda dungeon
is many rooms with doors between them under a `roomFlip` camera; a
free-roaming field is the degenerate case — one room covering everything,
under `followXY`. Both world models are one document with a different room
list, nothing forks, and a map may mix the two.

```js
import { createRun, emptyTopdownWorld, emptyTopdownMap } from "@ccllc/arcade/topdown";

const world = emptyTopdownWorld("Keep of Keys");
world.actors.push({ id: "slime", kind: "enemy", health: 2, speed: 30, behavior: "chase" });
world.maps[0].actors.push({ defId: "slime", x: 120, y: 80 });
world.maps[0].doors.push({ id: "vault", col: 9, row: 4, lock: "key" });

const run = createRun(world, { players: 2 });
run.step(1 / 60, [{ move: { x: 1, y: 0 }, aim: { x: 1, y: 0 }, attack: true, cast: false, use: false }]);
for (const event of run.drainEvents()) if (event.type === "died") thud(event);
```

Combat is two primitives. The new one is the **strike arc** — a swing is an
origin, a facing, a radius and a half-angle, live for a few ticks and
hitting each target at most once; it is here rather than in `patterns`
because a sword is not an emitter. Everything that *travels* stays a
pattern document, which is why a wand, a bow and a boss's radial spray are
authored in the same designer Starline uses. Around them sit the three
numbers that decide whether any of it feels like anything — the arc's
shape, the knockback, and the mercy window — as `feel` data with presets,
never as constants, and a body inside its invulnerability window takes
*nothing*, not reduced damage.

**The dice snapshot.** This is the first genre here that cannot go without
randomness, so the randomness is a plain `{seed}` advanced by integer
arithmetic (`topdown/random`), carried inside `snapshot()` — the same
shape as `@ccllc/coop`'s `RandomState`, deliberately. A rollback rewinds
the loot table with the world, and a procedural floor becomes a shareable
seed rather than a payload. Enemies are a behaviour registry resolved from
strings (`chase`, `patrol`, `wander`, `charge`, `orbit`, `turret`,
`swarm`, …), each a pure function that sets an intent while the world does
the moving, so everything collides and gets shoved through one code path.

**The three flavours are three documents, not three engines** — and
`sampleKeepOfKeys`, `sampleTheDeep` and `sampleLastStand` are them, as
data: a two-screen dungeon with a locked vault, a two-floor crawl whose
floors come from `generateTopdownFloor` (rooms joined to the one before
so a stairway is never walled off) with a `patterns` wand, and a wave
arena with stacking upgrades. They ship because the claim needed
testing rather than asserting; building them is what found that a
pattern weapon must advance while *held* and that a saved world was
losing its spells.

Same contract as every world here: data in, state out, nothing drawn,
deterministic across machines, `snapshot()`/`restore()` from the first
slice because rollback co-op is version one.

### `wheels`

The genre that rolls: Moon Patrol's rover and a Trials/ExciteBike stunt
bike — **one module and two flavours**, because they differ in data rather
than in kind. The design is [docs/WHEELS.md](../../docs/WHEELS.md).

**Read this first, because it is the format's centre: the ground is a
line, not a grid.** `runnjump` is the 2D scroller this sits beside, and its
floor is a tile whose slope is two edge heights — right for a platformer,
and unable to express the continuous surface a wheel rolls along. Here the
ground is a heightfield polyline with a surface code per span, the wheels
are held to the chassis by springs, and everything both games are famous
for falls out of that.

```js
import { createRide, sampleRidgeRun } from "@ccllc/arcade/wheels";

const ride = createRide(sampleRidgeRun(), { players: 2 });
ride.step(1 / 60, [{ drive: { x: 1, y: 0 }, lean: { x: -0.4, y: 0 }, jump: false }]);
for (const event of ride.drainEvents()) if (event.type === "land") thud(event.impact);
```

**The rig is the reason this is not `physics`.** That module solves
contacts between arbitrary bodies with sequential impulses, which is right
for a stack of crates and wrong for a 12-pixel wheel crossing 25 pixels a
frame. Instead: a rigid chassis with mass, inertia and torque, carrying
spring-damper wheels with a brush tyre at the bottom of each, integrated at
a fixed substep. Nothing is scripted. The wheels bounce independently of
the body because they are attached to it by springs; a wheelie is the front
tyre's normal load reaching zero; and **air control is Newton's third law**
— spinning a wheel up has to push back on the body, so the throttle rotates
the nose up in the air and the brake drops it, which is the Trials control
scheme arrived at rather than written.

**Every driver number is an acceleration, not a torque.** `power` and
`braking` are px/s² at the contact patch, `leanRate` and `airRate` are
rad/s². Torques were the first attempt and they are unauthorable: the
engine's figure only means something next to `mu` times the normal load
times the radius, and the first honest comparison said the engine was a
twentieth of it — which read on screen as a bike that would not accelerate.

**The two flavours are two documents, not two engines** — `sampleLunarPatrol`
and `sampleRidgeRun` are them, as data. Done for this module was two
finishable courses, so the suite drives both with a reference rider (a PD
controller on pitch that cannot see the course) and asserts it gets home —
and asserts the complement, that a pinned throttle with no rider does not.

Costs, stated rather than discovered: the heightfield means **no overhangs
and no loops**, and there is no randomness anywhere — Moon Patrol's waves
are authored along the course the way `maze`'s enemies are. The ground does
continue past both ends as a horizontal ray, so backing off the start is a
playable world rather than a fall, and an oversized document is coarsened
into a 250,000-point budget rather than truncated.

Same contract as every world here: data in, state out, nothing drawn,
deterministic across machines, `snapshot()`/`restore()` from the first
slice because rollback co-op is version one. One consumer note:
`net/input-log` quantizes analogue channels, so snap `drive` and `lean`
through `core/stick` at the input edge or a replay will diverge.

### `racing`

The genre that laps: RC Pro-Am's radio-controlled trucks on a walled dirt
circuit and Micro Machines' toy cars on a breakfast table — **one module and
two flavours**, because they differ in data rather than in kind. Nothing in
the world branches on the flavour; it only picks the defaults a track is
normalized with. The design is [docs/RACING.md](../../docs/RACING.md).

**Read this first, because it is the format's centre: a track is a route,
not a picture.** One closed centreline with a width at each node is the only
geometry an author draws, and everything a racing game asks is answered from
it — what a wheel is standing on (road, verge, then a wall, a drop or open
ground per side), how far round the lap a car is (laps, positions, splits,
the grid), where a car goes back to after it falls, and where the computer's
cars drive and how fast. Puddles, oil, zippers, ramps and holes are patches
laid over the route, one mechanism rather than five. The simulation is flat
with a height channel for jumps, so an overhead view and RC Pro-Am's
three-quarter one are the same state drawn twice.

```js
import { createRace, racingDriverInput, sampleBreakfastTable } from "@ccllc/arcade/racing";

const race = createRace(sampleBreakfastTable(), { players: 2, rules: { mode: "elimination" } });
race.step(1 / 60, [{ steer: { x: -1, y: 0 }, drive: { x: 1, y: 0 } }, racingDriverInput(race, 1)]);
for (const event of race.drainEvents()) if (event.type === "lap") ding(event.seat, event.time);
```

**The rig is the bicycle model**: a rigid body on two friction-limited
axles, surfaces read under all four wheels, a friction circle per axle and
weight transfer. Understeer, power oversteer, the handbrake turn and trail
braking fall out of it; nothing is called drift. Every driver number is an
acceleration or a speed — `power` px/s² fading to nothing at `topSpeed`,
`grip` the most sideways acceleration an axle holds — the lesson `wheels`
paid for with torques.

**The computer's cars are simulation.** `racingDriverInput` is one function
from state to the input shape a keyboard makes, and the world asks it for
every computer car at the top of each step, before anything moves — so two
machines race the same field, a rollback re-drives it, and the field needs no
tape in a replay. The same function is an autopilot for any seat and the
suite's reference driver. There is no randomness anywhere: a driver's
character is `skill`, `line` and `aggression`, numbers in the track.

**`mode: "elimination"` is Micro Machines' head-to-head** on any track: a
shared view follows the leader, a car that leaves `rules.view` is out of the
round, the last one in scores, everyone restarts together. Its camera is
simulation for that reason — what it sees decides who is out.

Done for this module was two raceable tracks, as data: `sampleStadiumCircuit`
(walls, a ramp over a pit, a zipper, a puddle, oil, missiles and bombs, a
motor upgrade, three trucks that shoot) and `sampleBreakfastTable` (a figure
of eight crossing itself on a table whose edge is a drop, a leaf gap jumped
twice a lap, spilled milk, cereal to scatter). The suite asserts the
reference driver and the whole field finish both, and the complement: a
driver who never brakes is slower round both.

**Place things past a node when a program writes the track.** Anything on
the route — a patch, a pickup, a prop, a decoration, a checkpoint — can sit
`at` a fraction of the lap, which is easy to hand-write, or `along` pixels
past a node by its `id`, which is what an editor should write: a fraction of
the lap slides along the road whenever an edit changes the lap's length,
and a node anchor moves only when its own stretch does.

```js
{ kind: "turbo", node: "hairpin", along: 60, offset: -12 }
```

**Drive from here.** `createRace(track, { start: { along, offset, speed } })`
is a practice run from any point on the route, which is what an editor's
"try this bend" button wants: the car sits there facing the lap, there are no
lights, and the lap clock starts at the line, so every lap it reports is a
whole one.

**The editor's half is here too, headless** (`racing/authoring`, exported
from `racing`). Route edits that keep everything placed where it is on the
ground — `insertRacingNode`, `addRacingNode`, `moveRacingNode`,
`removeRacingNode`, `setRacingStart`, `reverseRacingRoute` — each taking a
track and returning a new one, so undo is the old document;
`racingAnchorAt` for turning a click into an anchor; the numbers an editor
shows (`racingTrackNumbers`: lap length, a lap estimate within 3% of the
reference driver, the tightest bend, and every jump with the speed it needs
from the rig's own flight); `racingTrackChecks`, what can be seen wrong
without driving; and `checkRacingTrack`, the reference driver as a button —
the field raced headless, every fall, wedge and hard wall hit marked by
place.

```js
const { track: edited } = insertRacingNode(track, 1200);
const { problems } = checkRacingTrack(edited);   // [{ code: "no-ramp", x, y, message, ... }]
```

Its **property panels are data** too, in the `core/fields` shape:
`RACING_TRACK_FIELDS`, `RACING_NODE_FIELDS`, `RACING_PATCH_FIELDS`,
`RACING_PICKUP_FIELDS`, `RACING_PROP_FIELDS`, `RACING_DECOR_FIELDS`,
`RACING_FEEL_FIELDS`, `RACING_CAR_FIELDS`, `RACING_DRIVER_FIELDS`,
`RACING_RULE_FIELDS` and `RACING_LOOK_FIELDS`. Every value a track keeps
has a row, and every value a row can produce survives a save — a test writes
each row's minimum, maximum and options through `normalizeRacingTrack` — so a
panel walked from them never shows a control the normalizer would undo.

A track also carries **how it looks and sounds**, which the race never reads:
`look` (default view, surface colours, walls, kerbs, background, a `music`
name), `decor`, `assets` (sprites, in `arcade/sprite`'s shape) named by a
`sprite` on cars, props and decorations, a `livery` on every car, and
`sounds` — an `arcade/sfx` definition for any event in `RACING_SOUND_EVENTS`.
It rides in the track so a shared track arrives dressed. Resolve a `sprite`
against the track's `assets`, then your own art, then draw the plain shape: a
name the track does not carry is kept, since it may be one of yours.

Costs, stated rather than discovered: the route is **one level** — crossings
are junctions, there are no bridges — and the field drives the racing line
without seeing hazards. Same contract as every world here: data in, state
out, nothing drawn, deterministic across machines, `snapshot()`/`restore()`
from the first slice. Snap `steer` and `drive` through `core/stick` at the
input edge, because the recorder quantizes analogue channels.

### `sfx`

Designed sound effects, Atari-2600-to-NES era. A `SfxDefinition` is a small
JSON document — wave, pitch and its slides, envelope, the period tricks:
duty cycle, LFSR noise with the short-mode buzz, bit depth, sample-rate
grit — and `renderSfx` turns one into a `Float32Array` of samples using
nothing but arithmetic. Same document, same buffer, bit for bit, on every
machine: noise comes from a seeded LFSR and the transcendentals from
`core/trig`, so the render is testable in node and a sound is a shareable
artifact the way a level is.

```js
import { createSfxPlayer, createSfxPreset, mutateSfx, sfxToWav } from "@ccllc/arcade/sfx";

const player = createSfxPlayer();
const coin = createSfxPreset("Coin");
player.play(coin);                        // renders, caches, plays
player.play(mutateSfx(coin, someSeed));   // the sound next door
const wav = sfxToWav(coin);               // sixteen-bit PCM, opens anywhere
```

`sfxToWav(definition, { sampleRate })` returns an `ArrayBuffer`: mono, in a
RIFF container, 44.1 kHz unless told otherwise. `samplesToWav(samples,
sampleRate)` is the same for a buffer already rendered. `SFX_PRESETS` names
the eight presets, `randomSfx(seed)` is a whole sound from a seed beside
`mutateSfx`, and `defineSfxFormat` makes a sound a `.sfx.json` file and a
share link.

A render costs between 0.3 ms and 3.7 ms on the presets. That is fine once at
a load screen and not on every movement of a slider, so `createSfxRenderer`
moves it to a worker:

```js
import { createSfxRenderer } from "@ccllc/arcade/sfx";

const renderer = createSfxRenderer();
renderer.render(sound).then((samples) => { if (samples) drawWaveform(samples); });
```

`render` resolves with the samples, or with **`null`** when a later call
overtook it. Only the newest request waits behind the one in flight, so
`null` is the normal outcome for every intermediate position of a dragged
slider, and a caller treats it as nothing to do. It never rejects: with no
`Worker`, with one that fails, or with `useWorker: false`, the render happens
on the calling thread instead. Results are cached, 32 buffers unless
`cacheSize` says otherwise, and a hit is confirmed field by field rather
than trusted to its hash.

`renderSync` is the same cache without the wait, for a load screen
pre-warming it; `offThread`, `busy` and `stats` say what is happening;
`destroy` terminates the worker. `sfx/worker.js` is that worker's entry point
and is deliberately left out of the index, because importing it on the main
thread would attach a message handler there. A host whose bundler moves the
file passes `workerUrl`.

`SFX_RANGES` says what each parameter may be; `SFX_FIELDS` says what a control
for it looks like — label, step, precision, unit, grouping, and the waveforms it
applies to. Both halves live here because there are two sound designers over
this one instrument, and the second half used to be written out in both:

```js
import { SFX_FIELDS, SFX_RANGES, sfxFieldApplies } from "@ccllc/arcade/sfx";

for (const group of SFX_FIELDS) {              // "Tone", "Pitch", "Envelope", …
  for (const field of group.fields) {
    if (!sfxFieldApplies(field, sound.wave)) continue;   // duty is square-only
    const [min, max] = SFX_RANGES[field.key];
    renderControl(field, min, max);            // your idiom, not this module's
  }
}
```

Layout stays with the designer — which sliders sit side by side is its own
business. What does not is the metadata, because when it did, the two copies
drifted: `minFrequency` stepped by 5 in one and 1 in the other, `vibratoRate`
by .25 against .5, and `flangerSweep` rendered its unit with a leading space on
one side only, with the other twenty-two matching exactly.

This is not `platform/audio`, and neither replaces the other: that module
plays *declared* layered tones with per-effect cooldowns ("the bumper went
bing"), this one renders *designed* documents a person shaped in an editor.
`@ccllc/studio`'s `SfxStudio` is the React designer; Pinball's is imperative
DOM. Both are views over this instrument.

### `song`

Designed music: `sfx`'s counterpart for a tune. A `SongDefinition` is a JSON
document — tones, tracks that play them, patterns of notes, and clips that
place patterns on a timeline — and `createSongStream` turns one into samples
with nothing but arithmetic. Same document, same buffer, on every machine.

```js
import { createMusic } from "@ccllc/arcade/platform";
import { renderSong, sampleSong } from "@ccllc/arcade/song";

const theme = sampleSong();   // or a .song.json the designer exported
const music = createMusic({
  tracks: {
    level1: { render: (sampleRate) => renderSong(theme, { sampleRate, loop: true }) },
  },
});
music.play("level1");
```

That is the whole of using a song in a game: `renderSong` with `loop` returns
a buffer exactly the song's length with the last notes' ring-out folded onto
the opening, so it repeats without a seam, and `platform/music` plays it like
any other track. `songToWav` writes the same samples as a file.

**A tone is a gated voice, not a sound effect.** An `sfx` document has a
length; a note is held for as long as the key is, so a tone has an
attack-decay-sustain-release envelope and a note-off. `createToneVoice(tone,
{ pitch, velocity, sampleRate })` is one sounding note: `render(out, offset,
count)` *mixes* into a buffer, `release()` lets the key go, and `done` says
when it has faded. The oscillator is a square (with a duty cycle), the
32-step triangle, a saw, a sine, or LFSR noise; around it sit an optional
second detuned oscillator, two-operator FM (`fmRatio`, `fmDepth`, `fmDecay`),
a pitch drop for drums and plucks, delayed vibrato, and a resonant low-pass
with the envelope routed to its cutoff. `TONE_PRESETS` names eighteen to start
from — leads, basses, a piano, an organ, strings, a bell, a kick, a snare —
and `createTonePreset(name)` returns one. `TONE_RANGES` and `TONE_FIELDS` are
the schema a designer builds its sliders from, as `SFX_RANGES` and
`SFX_FIELDS` are for effects.

**Time is ticks**, `SONG_TICKS_PER_BEAT` (96) to the beat, so a sixteenth, a
triplet and a thirty-second are whole numbers. A note is `{ at, pitch, length,
velocity }` inside a pattern; a clip is `{ track, pattern, at }`. Two clips of
one pattern are one bar written once. `normalizeSong` clamps and repairs and
never throws — a clip whose track is gone is dropped, a note past its
pattern's end is dropped, two notes on one key at one moment become one — and
`songEvents(song)` flattens the lot into the notes that sound, in order.
`songLength` is the end of the last clip carried up to a bar line.

**One stream renders everything.** `createSongStream(song, { sampleRate,
from, loop, click })` fills buffers a block at a time; `renderSong` runs it to
the end, and `createSongPlayer` runs it against the audio clock:

```js
import { createSongPlayer } from "@ccllc/arcade/song";

const player = createSongPlayer({ onEnd: () => setPlaying(false) });
player.play(song, { from: 0, loop: true });
player.play(song, { from: -songBarTicks(song) }); // a bar of clicks first: a count-in
player.update(edited);                      // a new document under a running song
const key = player.noteOn(tone, 60, 0.8);   // a live key, over the top
player.noteOff(key);
player.position;                            // ticks: what is being heard now
player.time;                                // the same, in seconds
```

The player queues blocks a fifth of a second ahead on the main thread rather
than in an AudioWorklet: a worklet is a second file a deployment has to serve
from the right place, which is the caveat `sfx/worker.js` already carries, and
a song's block is a few hundred microseconds of arithmetic. `update` hands the
sounding voices from the old stream to the new one, so an edit does not cut
the notes that are ringing. A `from` below zero is a count-in: the metronome
on every beat until the song starts, whether or not `click` is on, with
`position` negative until it does, and heard once even when the song loops. It is for a designer, or music that follows the
game; a level's fixed theme wants `renderSong` and `platform/music`.

**MIDI is at the edges.** `songToMidi(song)` returns a Standard MIDI File
(format 1, one MIDI track per song track, drum tones on channel 10) and
`midiToSong(bytes)` reads one *to edit*: General MIDI programmes are matched
to the nearest built-in tone and the drum channel becomes kick, snare and
hi-hat tracks. A song has one tempo, so only the file's first is kept. It
throws a `DocumentError` — `invalid`, `unsupported` or `empty` — for bytes
that cannot become a song. `defineSongFormat` makes a song a `.song.json`
file and a share link like every other document here, and `createDefaultSong`
is the blank one. Live MIDI *input* is not here but in `platform/midi`,
because it is a device and this layer has none.

Like `sfx`, the stream is deterministic and may be rendered anywhere; the
player is presentation and belongs outside `step()`.

#### Playing a MIDI file

A game that has a `.mid` and wants to hear it needs no song, no designer and
no React: `createMidiPlayer` is in this module, which imports nothing outside
the package.

```js
import { createMidiPlayer } from "@ccllc/arcade/song";

const midi = createMidiPlayer({ onEnd: () => showReplayButton() });

const result = await midi.load("music/title.mid");   // a URL, a File, or bytes
if (!result.ok) console.warn(result.error);          // "fetch-failed" | "invalid" | "empty"

midi.play({ loop: true });   // from a click: browsers gate audio on a gesture
midi.pause();                // play() carries on from here
midi.seek(42);               // seconds; a playing file keeps playing
midi.time;                   // seconds: what is being heard now
midi.duration;
midi.volume = 0.5;
midi.sequence;               // name, parts, notes, tempos: what the file says
```

`load` takes a URL to fetch, a `File` from a file picker, a `Response`, an
`ArrayBuffer` or typed array, or a sequence already read. It never rejects: a
file that cannot be loaded is `{ ok: false, error }` and a `midi.load-failed`
report, and the file that was loaded stays loaded and playing. `stop()` goes
back to the top; `loop` and `volume` may be set while the file plays.

**It plays the file, not a song made from it.** `midiToSong` is for the
designer and makes a designer's trade: one tempo, sixteen tracks, three
drums. The player keeps the file's own clock instead. `parseMidi(bytes)` is
the reader under both, and it reads a file the way an instrument would: all
tracks on one clock, so a tempo change in the conductor track moves every
track and a programme change reaches a channel's notes in whichever track
they are; a key let go under the sustain pedal sounds until the pedal comes
up; channel volume and expression are read where each note starts, and heard
as their square. Files timed in SMPTE frames are read. It returns a
`MidiSequence` — `notes` in seconds, `parts`, `tempos`, `duration` — and
throws a `DocumentError`, `invalid` or `empty`.

**A MIDI file says which key and how hard, and nothing about the sound.**
The sound is this package's eighteen tones standing in for General MIDI's
hundred and twenty-eight instruments, by family — every piano is `Piano`,
and the drum channel is kick, snare and hi-hat — so a file sounds like a chip
tune of itself, not like a sound module. `midiProgramTone(program)` and
`midiDrumTone(key)` are that choice. To make another, pass `tones`:

```js
const midi = createMidiPlayer({
  tones: ({ program, drums, key }) => {
    if (drums) return undefined;            // the default drum for this key
    if (program === 0) return myPiano;      // a tone saved from the designer
    if (program >= 24 && program < 32) return "Pluck";   // a built-in, by name
    if (program === 122) return null;       // silence
  },                                        // nothing returned: the default
});
```

Not played: pitch bend, pan (the mix is mono), every controller but volume,
expression and the sustain pedal, and General MIDI's sound-effect programmes
(121–128: seashore, helicopter, gunshot), which nothing here can stand in
for and are left out rather than played as a lead.

**Three ways in.** `createMidiPlayer` is the jukebox. For a level's fixed
theme, `renderMidi(bytes, { sampleRate, loop: true })` is the whole piece as
a buffer that repeats without a seam, which `createMusic` takes as a track's
`render` exactly as it takes `renderSong`; it keeps playing in a background
tab, where the player's queue would run dry. Rendering is about thirty times
faster than real time, so a four-minute file is several seconds of work and
forty megabytes of samples: right for a loop of a few bars, wrong for a
symphony. `createMidiStream(bytes, { sampleRate, from, loop })` is the same
samples a block at a time.

The player sounds through a song player, its own unless handed one:
`createMidiPlayer({ player })` shares a game's `createSongPlayer`, and with
it the audio context. One piece plays at a time on a song player, so
starting a MIDI file stops a song and the other way round. Underneath,
`createNoteStream` is the mixer a song and a MIDI file both render through
— which is why the two are one synth at one level — `renderStream` runs any
stream to its end, and `player.playStream` queues any stream against the
audio clock.

### `burst`

Designed explosions, and `sfx`'s counterpart for the eye. A `BurstDefinition`
is a small JSON document — layers of sparks, smoke, shards, rings and flashes,
each with a speed and a spread and a colour ramp — and the module turns one into
a **frame**: a plain list of shapes with a position, a size, a colour and an
alpha. Nothing is drawn. A frame is data, so the emitters are interchangeable,
and the point of the module is that there is more than one:

```js
import { burstFrameAt, createBurstPreset, drawBurst, burstToSvg } from "@ccllc/arcade/burst";

const boom = createBurstPreset("Blast");
const frame = burstFrameAt(boom, 0.12);

drawBurst(ctx, frame);                                          // smooth vector shapes
drawBurst(ctx, frame, { pixelGrid: 4, palette: boom.palette });  // era pixel art
burstToSvg(boom, 0.12);                                          // a standalone SVG file
```

One document, one frame, three ways out — *bake, not branch*. The pixel look is
not a second explosion authored to match the first; it is the same arithmetic
with positions snapped to a grid, colours snapped to the palette, and alpha
stepped to quarters. That is why a game can ship both looks and know they agree.

For play, `createBurstRuntime`/`advanceBurst` walk a burst live; for shipping,
`bakeBurstSheet` renders the whole thing to one horizontal strip so a game
blits a cell per frame instead of simulating particles. It takes a
`createCanvas` factory rather than reaching for the DOM, which is what lets the
bake be tested in node.

A particle's fixed properties come from hashing `(seed, layer, index)`, never
from walking a generator in order. That is the difference between a designer
and a slot machine: raise a layer's count from 8 to 40 and the first eight
particles are still exactly where they were, so an author nudging a slider
watches their burst *grow* instead of watching it reshuffle.

### `telemetry`

Off unless switched on, and collects nothing identifying. Buffers events and
flushes on a timer and on `visibilitychange: hidden` via `sendBeacon` — the only
moment a closing tab is still allowed to send anything. Attach a
`PerformanceMonitor` and quality changes are recorded automatically.

### `net`

Deliberately small. `input-log` is the part to use first: a replay is a document
plus the inputs pressed on each simulation step, which buys ghost runs, attract
demos and reproducible bug reports with no server at all — and exercises the
same determinism real-time sync will need. `createSeededRandom` is there because
`Math.random` cannot appear in a recorded simulation.

It records **bits and analogue channels**: name the actions and it stores one
bit each, name `sticks` as well and each becomes two quantized integers beside
them, with the same entry-per-change storage. Quantization is what makes that
work — an integer compares exactly, so a stick that never quite stops moving
still writes an entry only when it has actually moved. A recording that
declares no sticks is stamped **version 1 and is byte-identical to what
version 1 wrote**, so a build that predates the channels reads every tape it
could read before.

`createWebSocketTransport` is the seam for later, with backoff and a send queue.
`createLoopbackPair` runs both ends in memory.

### `view3d`

A top-down game seen in 3D, from a car: Carnage's chase and cockpit views,
moved here on 2026-12-19. Presentation only — it reads the game's state and
writes nothing back, so changing view changes nothing two machines agree on.

**three.js is handed in, never imported.** Every part that draws takes the
three namespace as its first argument, so this package still depends on
nothing and a game that never opens a 3D view never loads three:

```js
const THREE = await import("three");            // its own chunk, on first use
const { createStage3d } = await import("@ccllc/arcade/view3d");
const stage = createStage3d(THREE, glCanvas);
```

- **`rig`**, plain numbers: `chaseShot` (behind and above, pulled in and lifted
  over anything a `heightAt` says is in the way), `cockpitShot`,
  `createFollowCamera` (trails the car, a drag that swings back, a knock that
  shakes, a jump that starts again), `projectToView`.
- **`mesh`**, plain numbers: `createMeshBuilder` (flat-shaded triangles as four
  Float32Arrays), `hash`, `rgb`.
- **`tiles`**, plain numbers: `buildTileTerrain` stands a tile grid up — each
  code a `floor`, a `mound` (rock that rises and tapers away from its edges,
  with a rim round the map), a `block` or a `pit` — and gives a height per
  tile for the chase camera. Carnage's arena, generalized; with Carnage's
  numbers it gives Carnage's exact triangles.
- **`stage`**, three.js: `createStage3d` — a sky dome, a sun with one shadow
  map, lamps kept ready for blasts, billboards for particles (and
  `billboards.burst` for a `burst` frame), decals for marks on the ground,
  and `render(views, aim)`, which draws each view into its rectangle of one
  canvas and returns a projector per view for a 2D canvas over the top.
  Also `createPool`, `createGroundPicture`, `gritTexture`, `meshFromData`.
- **`cars`**, three.js: `createCarKit` (boxes, drums, slabs from an outline,
  wheels that steer and roll, lights, a cabin hidden from its own cockpit),
  `buildSimpleCar` (a buggy cut to any length and width), `poseCarModel`.
- **`racing`** (`@ccllc/arcade/view3d/racing`): `racingTrackMesh` (the route as
  road, verges, kerbs, patches, the line, walls and drops — read off the
  same samples the solver uses) and `createRacingView3d`, a whole race drawn
  with the parts above. The Racer Construction Set's 3D views are this.

The guide is [docs/VIEW3D.md](../../docs/VIEW3D.md).

## Consuming it from a game

```bash
npm install @ccllc/arcade
```

Needs an `.npmrc` mapping the `@ccllc` scope to the feed; see
[docs/CONSUMING.md](https://ccllc.visualstudio.com/Games/_git/GameBase?path=/docs/CONSUMING.md)
in GameBase, or run `npm run setup:game -- <path>` there and it writes one.

**A browser cannot resolve from `node_modules`.** A game with a bundler is done
at this point. A game without one — Pinball Construction Set has none, and that
constraint is why this package has no build step — loads the library through an
import map pointing at an absolute served path, so the files have to be copied
somewhere the site serves:

```js
import { ARCADE_PUBLIC_PATH, runtimeOnly } from "@ccllc/arcade/deploy";
```

`deploy.mjs` is shipped for exactly that. `ARCADE_PUBLIC_PATH` is the path every
import map resolves against, and `runtimeOnly` is a `cp` filter that drops the
declarations and this file — bytes no browser reads. Every script that stages
the library imports both, so a game cannot disagree with the deploy about what
"the library" means.

Resolve the package's directory through `./deploy`, as the staging scripts
do. `./package.json` is on the exports map too, so asking for the manifest
works as well; anything off the map throws `ERR_PACKAGE_PATH_NOT_EXPORTED`.

```js
const arcadeRoot = dirname(createRequire(import.meta.url).resolve("@ccllc/arcade/deploy"));
```

Install from inside the game's own directory. `npm --prefix <game> install` run
from a repository root makes npm read the root manifest as context and write a
self-referencing `file:../../../..` entry into the game's dependencies.
`npm --prefix <game> run <script>` is fine — it does not rewrite manifests.

Pinball's standalone HTML export is the one case that needs more: it
concatenates every module into a single flat classic script, so the library is
wrapped in an IIFE that returns only what the game imports. See
`ARCADE_MODULE_ORDER` in that game's `standalone.js` — adding an import from
this package means adding it there too.

## Tests

```bash
npm test
```

No DOM implementation — every module takes its dependencies as
arguments precisely so the fakes in `tests/helpers.mjs` can stay small.


### Platformer authoring templates (document version 2)

`runnjump` preserves optional `PlacedActor.appearance` and player appearance:
rotation, scale, hue tint, opacity, glow (off by default), darkening, softness,
parallax, draw layer and depth. These are presentation data; collision and movement
are unchanged. `normalizeAppearance` bounds all fields and rejects non-finite values.

Optional `GameDef.components` stores flat actor/formation templates and reusable
weapon, armor/health and satellite settings using the existing hero contracts.
`normalizeComponent` drops unresolved formation members and limits template size.
Each placement may name its source `componentId`; app-owned private actor definitions
can carry `local: true`. The editor decides copy/update semantics; the engine never
mutates templates when a placed actor changes. Formats migrate version 1 through
normalization; version 2 makes older readers refuse documents they cannot preserve.
No new gameplay equipment or damage rules are implied by these templates.


### Platformer effects (document version 3)

Optional `sounds` and `explosions` libraries carry normalized SFX and burst
collections (64 each) in the game, including export, share and co-op payloads.
`ActorDef.effects` and `HeroDef.effects` assign `fireSoundId`, `deathSoundId` and
`deathExplosionId`. Absent assignments inherit `GameDef.effectDefaults`; an empty
string explicitly selects no effect. Defaults also support `impactExplosionId`
and `sparkExplosionId`. Explosions include tint contribution (0–1) and pixel-grid
size (0 smooth, 1–8 snapped). Presentation remains outside simulation snapshots.

Stage events now include their simulation `tick` and, when an actor/player is
identified, a captured `source` (kind, id, defId, placedId, x/y/w/h). Resolve effects
from that source, rather than looking up an actor after death removal or morphing.
`shot`, `fire`, `satellite-fire` and `pattern-fire` remain volley events; a pattern
with many projectiles still produces one event per firing tick. Tile-break events
include world coordinates. Versions 1 and 2 migrate without adding effects by
default; old readers refuse v3 instead of discarding authored effects.


### Platformer equipment (runnjump document v4)

`normalizeRunNJumpWeapon`, `normalizeRunNJumpLoadout` and
`normalizeRunNJumpDefense` define optional portable weapons, loadouts and defenses.
`GameDef.weapons` and `defenses` hold up to 64 named entries each. A hero or
satellite `loadout` has 1–4 simultaneous slots (id/name/accepts/weaponId), a unique
inventory of 1–16 weapon IDs, capacity and rate/damage/speed multipliers. Missing
loadouts retain legacy firing; missing references are inert and remain in the
authored document for repair. `weapon.patternId` and `satellite.patternId` also
support patterns without inventory. Friendly and enemy patterns have separate
240/120 projectile budgets, use the shared deterministic emitter, and respect
platformer tile and enemy collisions.

Weapon pickups specify `effect: "weapon" | "satelliteWeapon"` and `weaponId`.
First overlapping seat owns the pickup. Full inventory leaves it on the stage;
duplicates consume without stacking; a new entry auto-fills an empty compatible
slot. Equip replaces the selected slot, accepts matching tags or `any`, disallows
one inventory item in two slots, and preserves per-weapon cooldowns. Equipment
survives respawn and campaign progression; a fresh campaign restores the initial
loadout. `collectRunNJumpWeapon` and `equipRunNJumpWeapon` expose the same rules.

Hero/actor `defenseId` references armor or a force field. Shields absorb first;
armor scales overflow, rounded up to whole platformer health units. Shield-only
hits grant mercy time. Every shield contact resets recharge delay, including hits
on an empty field. Recharge uses only the time remaining after that delay.
Defense pickups reference `defenseId`. Explicit kills and falling remain lethal.
`satellite.durability` optionally gives the companion hp, respawn delay and a
defenseId; absence preserves the existing unbreakable satellite.

`satellite.control` offers orbit/tether modes, shared/independent aim source and
tether speed. `satAim` is a third quantized vector, appended to `PAD_STICKS`.
EquipNext/Prev, slotNext, satEquip and equip1–8 append to `PAD_ACTIONS` (lowercase
initials in the actual pad fields). Tapes keep named channels in input-log v2 and
include `meta.runnjumpInput: 2`; old tapes still replay by name. Co-op hosts must
carry every channel and change their game pairing token. The relay protocol is
unchanged: inputs remain opaque to it. Nested equipment/pattern state is deep
copied by stage snapshots and restore.

New presentation events: `weapon-collected`, `weapon-equipped`, `shield-hit`,
`satellite-death` and `satellite-respawn`. Fire requests include weaponId/slotId
for source-specific volley sounds. No sound or rendering runs in simulation.

### Platformer paths, facing and durability

Optional `ActorDef.motion` adds `straight`, `sine`, `zigzag`, `arc`, `bezier`,
`stationary`, or `behavior` (keep existing locomotion). `angle` rotates the
leftward path; Bezier `points` are two controls and an endpoint relative to
spawn, traversed by measured distance, then continued along the end tangent.
The shared internal `core/curve-motion.js` serves both shmup and runnjump.
`runNJumpMotionPosition` and `runNJumpMotionLength` expose the same geometry
for previews. Controls must be replaced rather than mutated to invalidate the
curve cache. `normalizeRunNJumpMotion` bounds all authored numbers.

Paths replace gravity and locomotion while keeping turret/thrower/spawner/shot
behaviors. Tiles clip ordinary bodies; moving solids carry and push using the
existing collision system, decorations pass through. The preview is the
unobstructed path; collisions may stop a body. `motionAge` advances only while
active, and is included in snapshots. New path actors start outside the view
so they can enter; `weapon.visibleOnly` defaults true for them and requires
intersection with both camera axes. Old actors keep their activation rules.

`faceTravel` (0–1), `spin` (degrees/second), and placed appearance rotation
produce `motionRotation`; `runNJumpFacing` and `runNJumpActorAim` share it with
renderers and firing. Collision bodies remain axis-aligned. Optional
`weapon.direction: "facing"` aims turret/thrower/pattern fire along that front;
absent direction preserves old aiming. Weapon and loadout-slot `mount: {x,y}`
are forward/across pixel offsets; slots override gun mounts. `runNJumpMuzzle`
computes markers and firing origins. Mounts are physical pixel offsets and do
not scale with presentation-only sprite scaling. Unmounted fire is unchanged.

`indestructible: true` spends incoming projectiles and emits `armor-hit` for
presentation without shield/hull damage, death reactions, or destruction score.
It also protects against stomps, invincible touch, flung objects and the
clear-enemies pickup. Scripted timer/touch actions and stage cleanup still work.
Existing documents omit all these settings and retain previous behavior.
