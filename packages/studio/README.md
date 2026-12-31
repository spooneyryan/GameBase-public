# @ccllc/studio

React authoring surfaces for the browser games: the sprite editors — pixel
grid, full-resolution image and vector shapes — and the modal that picks
between them, a hitbox editor, the animation, tileset, bullet-hell pattern,
sound-effect, music and explosion designers, and the frame a whole construction set
wears: the document bar and its picker, the shell, property panels drawn from
a schema, and the launcher. They edit document formats that
[`@ccllc/arcade`](../arcade/README.md) defines and validates (`SpriteAsset`,
`Hitbox` and `BulletPatternDefinition` from `/shmup`, `AnimationSet` from
`/sprite`, `TilesetDef` from `/runnjump`, `SfxDefinition` from `/sfx`,
`SongDefinition` from `/song`, `BurstDefinition` from `/burst`) — this package owns the authoring UI, arcade
owns the data.

The sprite editors and pattern designer were extracted from Starline, where
they ran for months as `app/SpriteEditors.tsx` and
`app/BulletPatternStudio.tsx`; the APIs are unchanged from those files. The
sound designer was born here, and the music designer's keyboard, MIDI
connection and built-in voices began in the Music Trainer.

**If you are an agent,** this README is the reference for one package, and
the guide to read first is GameBase's [AGENTS.md](../../AGENTS.md): what
each package is for, which piece to reach for when, and the rules that
decide most questions. That link resolves in the repository. From an
installed package the same guide is at
<https://github.com/spooneyryan/GameBase-public/blob/main/AGENTS.md>,
and a project GameMaker generated has its own `AGENTS.md` beside its
`package.json`.

## Three sprite kinds

`SpriteStudio` dispatches on `asset.kind`, and there are three:

| Kind | What it is | Editor |
|---|---|---|
| `raster` | a pixel grid — one colour string per cell, capped at 128×128 | `RasterEditor` |
| `image` | a full-resolution picture, carried as a base64 data URL | `ImageEditor` |
| `vector` | shapes | `VectorEditor` |

The shape a sprite is struck within is not a fourth kind of asset. It is a
`Hitbox` beside the sprite, and [the hitbox editor](#the-hitbox-editor) is a
component the host opens itself.

**`raster` and `image` are two kinds rather than one with a mode.** A grid
of named colours is the right structure for pixel art — it is what makes
palette swaps and indexed rendering work — and the wrong one for a
photograph: 1024 square would be a million strings per sprite. They convert
into each other on purpose instead, which is what the import path is.

Both raster editors import `png`, `jpg`, `gif` and `webp`. Into the pixel
grid a picture is area-averaged down and quantized to a palette that suits
it; into the image editor it is kept at full size, scaled only to fit the
2048-pixel ceiling. An animated GIF decodes to **all** of its frames —
`pictureToAnimation` turns one into image assets plus an `AnimationClip`,
which is what `AnimationStudio`'s optional `onImportAssets` hook is for.

A host offering "+ image" wants `blankImageAsset(id, name, width, height)`:
an image asset is defined by carrying real bytes, so a blank one carries a
fully transparent PNG rather than an empty string that `normalizeAssets`
would drop on the way into a document.

The conversions are exported apart from the editors, for a host that only
wants to turn a dropped file into a sprite. `decodePicture(file)` resolves to
a `Picture`: a width, a height and RGBA frames, one for a still and every
frame of a GIF. `pictureToPixels(picture, gridWidth, gridHeight)` is the pixel
grid, in 16 colours unless `{ colors }` says otherwise;
`pictureToRaster(asset, picture)` is a raster asset repainted at its own grid
size; `imageAsset(id, name, rgba, width, height)` is the full-resolution
asset.

The bytes live in the document. That saves and opens as a file at any size;
what it cannot do is become a share *link* over `defineSpriteFormat`'s cap,
because that cap governs links and not files.

## The pattern designer

```tsx
import { BulletPatternStudio } from "@ccllc/studio";

{editingPattern && (
  <BulletPatternStudio
    pattern={editingPattern}
    onApply={(pattern) => applyToWeapon(pattern)}
    onSaveComponent={(pattern) => saveAsComponent(pattern)}
    onCancel={() => setEditingPattern(null)}
  />
)}
```

Same contract as the sprite editors: a document in, the edited copy out, the
host owns persistence. Its live preview runs the exact engine the games run
(`@ccllc/arcade/shmup` `advanceBulletPattern`), so a pattern plays as it
previewed. Two extra theme hooks: `--studio-display` for its two prose lines,
and everything else follows the table below.

## The sound-effect designer

```tsx
import { SfxStudio } from "@ccllc/studio";

{editingSound && (
  <SfxStudio
    sound={editingSound}
    onApply={(sound) => saveSound(sound)}
    onCancel={() => setEditingSound(null)}
  />
)}
```

Sliders over a `SfxDefinition` — the Atari-2600-to-NES synth in
`@ccllc/arcade/sfx` — with presets, randomize and mutate, a waveform drawn
from the exact samples the engine renders in a game, auto-audition on
change, and WAV / JSON export. Same contract again: document in, edited copy
out, the host persists. It wears the pattern designer's chrome and theme
hooks; the floor for the `/sfx` types is `@ccllc/arcade` 1.3.3.

## The music designer

```tsx
import { MusicStudio } from "@ccllc/studio";

{editingSong && (
  <MusicStudio
    song={editingSong}
    onApply={(song) => saveSong(song)}
    onCancel={() => setEditingSong(null)}
  />
)}
```

A sequencer over a `SongDefinition` — the song engine in
`@ccllc/arcade/song`. Same contract as every designer here: document in,
edited copy out, the host persists. Four parts share the window:

- **The timeline** — a row per track, clips on bar lines. **+ Track** lists
  the built-in instruments, and the track it makes arrives with two empty
  bars selected. Double-click a row to add a clip, drag one to move it (Alt
  places it on a beat) or onto another track, and drag its right edge for
  its length: whole bars, or beats with Alt, never over the next clip, and
  one step to undo. Clips that play one pattern are linked, so they
  change length together, and the ones linked to the selected clip are
  drawn with a dashed edge. Click the ruler to set where the song plays
  from. Each row has Mute and Solo.
- **The piano roll** — the selected clip's pattern. Click the grid to write a
  note; drag over the grid to select every note the rectangle touches, with
  Shift to add. Drag a note to move it and its right edge to stretch it —
  the cursor shows which. The arrow keys nudge the selection, double-click,
  right-click or Delete removes it, and Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+D
  copy, cut, paste and repeat it. A paste lands at the marker on the roll's
  ruler, which a click there moves.
- **The drum grid** — what a drum track opens as instead of the piano roll:
  a row for every drum track in the song and a box for every grid step,
  over the bars of the selected clip. Click a box to switch a hit on or
  off, and drag along a row to paint several, which is one undo step. A
  drum's name plays it and selects its track; **+ Drum** adds another row.
  A hit on a row with no clip there makes the clip. **Steps** in the
  toolbar switches any track between the two views. It is a second view of
  the same patterns, so a beat written here is notes in the roll.
- **Built-in beats** — twenty-two ready-made drum parts on the Song tab,
  under headings (rock and pop, dance, hip hop and funk, swung, from
  elsewhere, and two for bars of three and six). Each shows its three
  lines, kick, snare and hi-hat. **▶** plays one by itself at the song's
  tempo, and follows the tempo slider above it. **Add** lays it on the
  song's Kick, Snare and Hi-Hat tracks, making any that are missing, in
  the first bars all three have free, repeated as linked clips to the end
  of the song. It only adds: nothing already there is changed, and one
  Undo takes it out. After that it is ordinary notes. The swung ones are
  triplets, and adding one moves the grid to 1/8T so the boxes show it.
- **The key** — **KEY** in the toolbar takes a root and a scale, or finds
  them from the song's notes. The roll then lights the scale's rows and
  darkens the rest; a note written or dragged lands on the scale's nearest
  note, and the up and down arrows move by its notes, so a chord moved up
  one is the next chord of the key. Alt writes or drags outside it, a note
  outside is drawn with a dashed edge, and **Fit to key** pulls every one
  of them in. The home row of the typing keys plays the scale from its
  root. None of it is saved with the song, and a drum track is left alone.
- **The left panel** — three tabs, so each is about a screen where it was
  one long scroll. **Song** has the tempo, the bar and the volume.
  **Track**, which is the one open first, has the selected track's name,
  volume and what it plays, and under them the selected clip. **Instrument**
  has the sound.
- **Doubling a part** — **Duplicate** on the Track tab makes a second
  track directly under the selected one that plays the same part: the
  same volume, a tone of its own, and a clip wherever the original has
  one. Pick another instrument for it in the picker just below. Its clips
  are linked to the original's, so the part stays one part and a note
  changed in either track changes in both; **Unlink** on a clip is how
  one comes to differ, as when the copy should play an octave up.
- **The instrument** — what the selected track plays: one picker of the
  eighteen built-ins, which changes that track alone and is on the Track
  tab too, then controls generated from `TONE_FIELDS`, two to a row, so
  one that means nothing for the current waveform is not shown.
- **The keyboard** — on screen, on the typing keys (`A` to `;` from C, the
  row above for the black keys, `Z` and `X` for the octave), and from a
  MIDI keyboard through `createMidiInput`. All three play the selected
  track's tone through one path.

**Song** plays the whole song (Space); **Clip** loops the bars of the
selected clip with every track that plays there (Shift+Space), and follows
the selection. Solo is how to hear one track of it alone. Neither Solo nor
the loop is in the document: the player is handed a second song made by
`soloSong` and `songSection`. The footer's first line says what can be done
next with whatever is selected.

**Rec** is one press: a bar of clicks, then the bars of the selected clip
play and what the keys play is written into it, pulled to the grid — round
and round with Loop on, so a part can be built up a pass at a time, and once
through with it off. A track with no clip gets one. A key a hair before the
downbeat is the downbeat, and one still held when the take stops is written
to where it stopped. Pressed while the song is already playing, Rec only
starts and stops the writing. The count-in is the engine's: `play` with a
`from` below zero. **Step** is the other way to write a part: with the song
stopped, each key writes one grid step at the marker and moves it on, a
chord landing on one step. Two clips of one pattern are one thing to edit —
**Linked copy** places the pattern again and **Unlink** gives a clip its own
copy. Import reads a `.song.json` or a Standard MIDI File. **Export** is one
menu of three lines, each saying what the file is for: the song file, the
sound as a WAV, which loops without a seam when Loop is on, and the notes
as MIDI.

Nothing here makes a sound of its own: the designer hands the document to
`createSongPlayer`, which renders it with the stream a game renders, so what
is heard is what ships. Every edit is a plain function, exported beside the
component for a host that wants its own sequencer:

```ts
import { addClip, moveNotes, putNote, quantizePattern, recordedNote } from "@ccllc/studio";

const next = structuredClone(song);
putNote(next.patterns[0], { at: 0, pitch: 60, length: 24, velocity: 0.8 });
quantizePattern(next.patterns[0], 24);
```

Each mutates the draft it is given; hand it a copy and pass the result through
`normalizeSong`. The rest: `removeNotes`, `resizeNotes`,
`setNoteVelocity`, `setPatternBeats`, `noteAt`, `noteKey`, `notesInRect`
(a dragged rectangle's selection), and `notesSpan`, `copyNotes` and
`pasteNotes` for a pattern; `appendClip`, `duplicateClip`, `unlinkClip`,
`moveClip`, `removeClip`, `clipFits`, `clipSpan`, `clipBars`,
`firstFreeBar`, `patternUses` and `prunePatterns` for clips;
`maxPatternBeats`, `dragPatternBeats` and `formatBeats` for a clip's edge
dragged to a length; `MUSIC_BEATS`, `findBeat`, `beatGroups`, `beatFits`,
`beatSteps`, `addBeat`, `beatSong` and `drumKind` (from `beats.ts`) for the
built-in beats; `addTrack`, `duplicateTrack`,
`removeTrack`, `setTrackInstrument`, `trackName`, `unlinkTone`, `toneUses`,
`MUSIC_INSTRUMENTS` (the built-ins in the picker's groups) and
`isInstrument` for tracks; `stepRow`, `setStep`, `stepPitch`, `clipAtTick`,
`isDrumTone` and `DRUM_INSTRUMENTS` for a drum grid over the same patterns;
`musicScale`, `scaleName`, `inScale`, `snapToScale`, `scaleStep`,
`scaleDegrees`, `moveNotesInScale`, `fitToScale`, `scaleKeyPitch`,
`guessKey`, `MUSIC_SCALES`, `MUSIC_KEY_NAMES` and `MUSIC_SCALE_KEYS` for a
key and a scale;
`soloSong` and `songSection` for what is heard rather than saved; `MUSIC_GRIDS`, `floorToGrid`, `roundToGrid`,
`formatPosition` and `countInBeats` for the grid; `MUSIC_PANELS` and
`panelForKey` for the left panel's tabs; `rollPitchAt`, `rollTickAt`,
`rollNoteRect`, `rollNotePart`, `rollScrollFor`, `followScroll`,
`patternCentrePitch` and `ROLL_ROWS` for a piano roll's geometry;
`MUSIC_KEY_SEMITONES` and `keyPitch` for the typing keys.

It wears the pattern designer's chrome and theme hooks. The `/song` subpath
arrived with it, so an arcade pin from before then will not resolve.

## The animation designer

```tsx
import { AnimationStudio } from "@ccllc/studio";

{editingSet && (
  <AnimationStudio
    set={editingSet}
    assets={game.assets}
    states={["idle", "walk", "jump", "fall"]}
    onImportAssets={(frames) => addAssets(frames)}
    onSave={(set) => saveAnimations(set)}
    onCancel={() => setEditingSet(null)}
  />
)}
```

It edits an `AnimationSet` from `@ccllc/arcade/sprite`: clips, each a list of
frames that name a sprite by id and carry their own seconds and flips, played
`loop`, `once` or `pingpong`; the states a character can be in, each bound to
a clip; and a fallback clip for a state with no binding. `assets` is the
game's sprite library, handed in — the designer references sprites and never
edits them. The preview runs `clipFrameAt`, the arithmetic the game runs, and
`onSave` receives the set through `normalizeAnimationSet`.

Two props are optional. `states` is the host's own vocabulary, offered as
suggestions when binding a state; any name can still be typed, and without
the prop the suggestions are idle, walk, run, jump, fall, duck, climb, swim,
dash, wall, hurt, attack and dead. `onImportAssets` is what lets the designer
take an animated GIF: its frames arrive as new image assets that have to live
somewhere, so **Import GIF…** is offered only when the host passes it.

## The tileset designer

```tsx
import { TilesetStudio } from "@ccllc/studio";

{editingTiles && (
  <TilesetStudio
    tileset={game.tilesets[0]}
    tileSize={game.tileSize}
    assets={game.assets}
    onSave={(tileset) => saveTileset(tileset)}
    onCancel={() => setEditingTiles(false)}
  />
)}
```

It edits a `TilesetDef` from `@ccllc/arcade/runnjump`, one tile at a time: its
name, its collision shape (every entry of `TILE_SHAPES`), its surface
(normal, ice or mud), and the numbers that shape has — a slope's floor height
at its left and right edges, a conveyor's belt speed, a bounce tile's power, a
hazard's damage — plus the sprite it is drawn with. `assets` is optional, and
is only the list that sprite is chosen from; the shapes preview without it.
The preview draws what the collision core will honour: a slope's surface line
is `tileSurfaceAt`'s own answer. `onSave` receives the tileset through
`normalizeTileset(draft, tileSize)`.

Grids reference tiles by index, so the designer appends (**+ Tile**) and never
reorders or removes, and index 0 is always air and cannot be selected.

## The hitbox editor

```tsx
import { HitboxEditor } from "@ccllc/studio";
import { drawSpriteAsset } from "@ccllc/studio/render";

{editingHitbox && (
  <HitboxEditor
    name={item.name}
    value={item.hitbox}
    paint={(context, extent) => drawSpriteAsset(context, asset, extent * 2)}
    onSave={(hitbox) => { saveHitbox(hitbox); setEditingHitbox(false); }}
    onCancel={() => setEditingHitbox(false)}
  />
)}
```

It edits a `Hitbox` from `@ccllc/arcade/shmup`: the shape a sprite is struck
within, as circles and polygons in the sprite's own frame, drawn over the art
or read off it. `paint` is how the host shows the editor its sprite — draw it
centred on (0, 0) at rotation 0, with `extent` pixels as the half-extent,
which is the frame a hitbox is authored in. The editor has a select tool, a
polygon tool and a circle tool, and **Auto outline** and **Auto circles**,
which read the shapes off the picture's alpha through arcade's
`hitboxFromMask`. `reference` is the radius of the circle the sprite is struck
within today, in sprite units, drawn as a dashed ring.

`onSave` receives the shapes through `normalizeHitbox` — or `undefined` when
there are none, which means the circle, as before. `value`, `name` and
`reference` are optional.

Two functions are exported for a host's own canvas. `rasterizeHitMask(paint,
extent = 96)` is the alpha mask `hitboxFromMask` reads, or `null` where there
is no 2D canvas. `drawHitbox(context, hitbox, x, y, extent, facingDegrees,
style)` draws a hitbox over a sprite at (`x`, `y`), with `extent` world units
to one sprite unit, turned clockwise by `facingDegrees`.

## What a host needs

- **React 19+ and a bundler.** This is the one package in the repository that
  ships compiled output and peer-depends on React. It is **not consumable by
  the import-map games** — that is a accepted consequence of it being React,
  not an oversight. A game without a bundler wants the document format (in
  arcade, no React required) and possibly [`./render`](#render), not the UI.
- `@ccllc/arcade` installed, for the `SpriteAsset` types.
- The stylesheet imported once, wherever the host loads CSS.

## Use

```tsx
import { SpriteStudio, type SpriteAsset } from "@ccllc/studio";
import "@ccllc/studio/styles.css";

{editing && (
  <SpriteStudio
    asset={editing}
    onSave={(asset) => { saveIntoDocument(asset); setEditing(null); }}
    onCancel={() => setEditing(null)}
  />
)}
```

The host owns persistence entirely. `SpriteStudio` takes an asset, lets the
user edit a **copy**, and hands the copy back through `onSave` — it never
mutates the input, never touches storage, and holds no global state. Pass a
`kind: "raster"` asset and the pixel editor opens; `kind: "image"`, the image
editor; `kind: "vector"`, the shape editor. `RasterEditor`, `ImageEditor` and
`VectorEditor` are exported individually for hosts that want one without the
modal backdrop.

New assets are seeded by the host too. Starline's shapes, as a starting point:

```ts
{ id: makeId(), name: "New Raster", kind: "raster", width: 16, height: 16, pixels: Array(256).fill("") }
{ id: makeId(), name: "New Vector", kind: "vector", width: 256, height: 256, shapes: [] }
```

Run edited assets through `normalizeAssets` (`@ccllc/arcade/shmup`) before
trusting them, the same as any other part of the document.

One sprite goes to a file and back through two calls. They are what the
editors' own **Export** and **Import…** buttons use, exported for a host that
wants the same file outside an editor:

```ts
import { openSprite, saveSprite } from "@ccllc/studio";

const filename = saveSprite(asset);              // downloads a .sprite.json, named after the asset

const { asset: opened, error } = await openSprite(file);   // a File, from <input type="file">
if (opened) setEditing(opened); else say(error);
```

`openSprite` never throws. A file that is not a sprite, one that belongs to
another application, one written by a newer build and one that is not valid
JSON each come back as `asset: null` and a different sentence in `error`.
Both go through one `defineSpriteFormat()` instance, exported as
`spriteFormat` for a host that wants share links or its own transport.

## Theming

`styles.css` reproduces Starline's look unthemed. Three custom properties,
set anywhere above the modal, restyle it:

| Property | Governs | Default |
|---|---|---|
| `--studio-font` | all editor text | a `ui-monospace` stack |
| `--studio-accent` | titles, active tool | `#64e3ff` |
| `--studio-confirm` | save button, active layer | `#eaff62` |

### Text size

The sound, pattern and explosion designers carry a **TEXT** picker in their
headers:
100% (the original sizes, and the default) up to 200%, remembered per
browser. Only text scales — layout, heights and canvases hold still — which
is what separates it from running the whole browser zoomed. A host page that
wants its own chrome to follow the same choice reads it back and multiplies
its own sizes:

```ts
import { readStudioFontScale } from "@ccllc/studio"; // 1 unless the picker was used
```

`--studio-font-scale` is the property the stylesheet consumes; the designers
set it on their own backdrop, so the picker wins inside the modal regardless
of what the page sets outside it.

A host designer that wants the same preference as state uses the hook the
three designers use:

```tsx
import { useStudioFontScale } from "@ccllc/studio";

const [scale, setScale] = useStudioFontScale();   // read once on mount; setScale clamps to 1–2 and stores it
<div style={{ "--studio-font-scale": scale } as CSSProperties}>…</div>
```

Choosing 100% removes the stored entry rather than storing a 1, and a browser
that refuses the write keeps the chosen size for as long as the editor is
open.

## `./render`

`@ccllc/studio/render` is the drawing half with **no React in it**: the shape
rasteriser both editors preview with, and the same routines a game needs to
draw saved assets at play time.

```ts
import { drawSpriteAsset, drawVectorShape, rasterAssetCanvas } from "@ccllc/studio/render";

// In a game's draw loop: position/rotate/tint the context, then
context.save();
context.translate(x, y);
drawSpriteAsset(context, asset, size * 2); // centred, fitted to extent
context.restore();
```

It is a separate subpath so that importing it pulls in nothing from React —
the editor and the game render one shape one way because they call one
function, which is the reason this module exists: Starline kept two hand-kept
copies of the vector routine in sync by luck.

An `image` asset draws nothing until its data URL has decoded, and decoding
is asynchronous. `drawSpriteAsset` returns whether it drew, and that picture
is the one case where it answers false. A game loop draws it on the first
frame after that. Code that draws **once** — a preview card, a thumbnail —
draws nothing and stays that way, so it draws again when the decode resolves:

```ts
import { drawSpriteAsset, imageAssetElement } from "@ccllc/studio/render";

const paint = () => {
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  drawSpriteAsset(context, asset, 96);
  context.restore();
};
paint();
if (asset.kind === "image") imageAssetElement(asset).decode().then(paint, () => {});
```

`imageAssetElement(asset)` is the `<img>` behind the asset, cached per asset
object. A game that cannot afford a blank first frame calls it while loading
and awaits the same `decode()`. `drawChecker(context, width, height)` is the
transparency checkerboard the editors draw behind a sprite.

It draws animated sprites too, which is the one call a game with a walk
cycle needs:

```js
import { drawAnimationState } from "@ccllc/studio/render";

context.translate(player.x, player.y);
drawAnimationState(context, hero, player.anim, player.animAge, sprites, {
  extent: 32, flipX: player.facing < 0,
});
```

`hero` is an `AnimationSet`, `player.anim` a state name and `player.animAge`
how long it has been true — which is exactly what `runnjump` hands out.
Which clip that state plays, and which frame of it, is
[the arcade package's arithmetic](../arcade/README.md#sprite); what is here
is the drawing. `sprites` is a `Map` (build it per document, not per frame)
or a lookup function. The game's own `flipX` is XORed with the frame's, so a
left-facing character playing a clip whose turnaround frame is already
mirrored comes out right rather than twice flipped. It returns whether
anything was drawn — false for a deleted sprite or an `image` asset that has
not decoded — which is a caller's cue to draw its own placeholder rather than
to wonder where the character went. `drawClipFrame` is the same thing when
you already hold the clip.

## Tests

`npm test` builds first and runs `node --test` against `dist/`, so a pass is
a statement about the published artifact, not the source. The pure logic —
flood fill, flips, undo history, hit-testing, shape drawing against a stub
context — is covered; the React shells are thin by design and are exercised
by the consuming games. The document bar and the picker are also rendered to
markup with `react-dom/server` against a real session and an in-memory
shelf, which runs every render path without a DOM.


## The chrome

Every editor here wears the same frame, from `Chrome.tsx`, because for a
while each drew its own and the same intent was spelled five ways
(`SAVE SPRITE`, `APPLY SOUND`, `Save`, `APPLY TO WEAPON`, `Done`) in two
different corners. The rules are the ones in
[docs/EDITOR-UX.md](../../docs/EDITOR-UX.md):

- one **name field**, labelled *Name*, with a dot after the label while the
  document has unsaved changes — editing it names the document, never forks one;
- one commit verb, **Save**, bottom-right and primary, on `Ctrl+S` (inside
  the name field too); one dismiss verb, **Cancel**, on `Escape`, which asks
  before discarding unsaved work;
- **Export** downloads the document's own format through `core/document`,
  and **Import…** reads a file — the same words in every editor. A modal
  designer with more than one way out puts them in one **Export** menu,
  the document's own format first, each line with its extension and a
  sentence saying what the file is for (`MenuButton` in `controls.tsx`;
  the sound and music designers do). In the document bar, where there is
  no menu, a format-specific export says the format (*Export player*);
- sentence-case labels. A host that wants shouting chrome sets
  `text-transform` in its own skin.

The editors keep their document-in / callback-out contract: `onSave` /
`onApply` still receive the edited copy, `onCancel` still means nothing was
kept. A host with a shelf builds its bar over `createDocumentSession` from
`@ccllc/arcade/core`; `NameField`, `CommitFooter`, `useDirty`,
`useDirtyGuard` and `useUnloadGuard` are exported for a host designer that
wants to wear the same frame.

### Undo, keys and property rows

The plumbing under the designers is exported with the frame.

```tsx
import { editorBindings, useHistory, useKeymap } from "@ccllc/studio";

const [draft, setDraft] = useState(initial);
const history = useHistory(() => initial);       // { limit: 100, coalesceMs: 400 } unless told otherwise
const change = (next) => { setDraft(next); history.commit(next); };
const undo = () => { const entry = history.undo(); if (entry) setDraft(entry); };
const redo = () => { const entry = history.redo(); if (entry) setDraft(entry); };

useKeymap(editorBindings({ onCancel, undo, redo, save }));
```

**`useHistory`** is snapshot undo over `@ccllc/arcade/core`'s
[`createHistory`](../arcade/README.md#corehistory). `commit(state)` with no
key derives one from what changed: when exactly one leaf of the document
differs — a slider being dragged, a word being typed — the key is that leaf's
path, so a continuous gesture folds into one undo step; when several differ —
a preset, an import — it pushes an entry of its own. Pass a key of your own
for a gesture that spans several fields, or `""` to force a new entry.
`reset(state)` starts again after a load, `breakCoalescing()` ends the current
gesture, and `canUndo` and `canRedo` are state for the buttons.

**`useKeymap(bindings)`** binds a table of `@ccllc/arcade/editor` keymap
bindings to the window for as long as the component is mounted. It is one
listener, and the bindings are read when a key arrives, so they may change
between renders. **`editorBindings`** is the table every designer here
shares: Escape cancels, Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo, and
Ctrl+S saves, inside a text field too. `undo`, `redo` and `save` are each
optional; leave one out and its keys are not bound.

**`FieldsPanel`** draws a property panel from a
[`defineFields`](../arcade/README.md#corefields) schema — every group and
field that applies to the document, in schema order — and **`FieldControl`**
is one row of it, for a panel that lays its rows out itself:

```tsx
import { FieldControl, FieldsPanel } from "@ccllc/studio";

<FieldsPanel
  schema={schema}
  document={item}
  onChange={(key, value) => change(schema.apply(structuredClone(item), key, value))}
/>

<FieldControl schema={schema} document={item} fieldKey="damage" onChange={onChange} />
```

Neither writes to the document. `onChange` receives the field's key and the
**coerced** value, never the raw string an input hands back, and the host
applies it. A key the schema does not know, or a field whose `when` says it
does not apply, renders nothing. `renderTitle` on the panel replaces the
group heading. The rows are a toggle for `boolean`, a select for `enum`, a
colour input, a text input, and a slider for `range` and `integer`;
`vector2` and `reference` have no row of their own here — they fall through
to the slider — so a panel with those hand-writes them. `disabled`, on
either component, reaches the select and the colour and text inputs, and not
the toggle or the slider.

### The document bar and the picker

A full-page editor with a shelf — a construction set — wears
**`DocumentBar`** across its top, over a `createDocumentSession`:

```tsx
const session = useMemo(() => createDocumentSession({ format, library, blank }), []);

<DocumentBar
  session={session}
  describe={(track) => `${track.route.nodes.length} nodes`}
  samples={[{ id: "stadium", name: "Stadium Circuit", document: sampleStadiumCircuit() }]}
  accept=".json,.track.json"
/>
```

It is rule 7's bar, in rule 7's order — **Name** with the dirty dot,
**Save** (reading *Saved*, and resting, when there is nothing to save), **New**,
**Open…**, **Duplicate**, then **Import…**, **Export** and **Share link** —
with `Ctrl+S`, `Ctrl+Shift+S` and `Ctrl+O`, and the unload guard while dirty.
Editing the name renames the open document; **Save on a saved document whose
name changed asks** *rename it, or save this as a new document?*; New, Open
and Import ask *save, discard or cancel?* before replacing unsaved work.
Both questions are asked inline, in words, because each has three answers.
Every verb answers in a status line, or through `notify` if the host has its
own toast.

With storage that writes asynchronously — an IndexedDB shelf — pass
**`commit`**: every shelf write (Save, Duplicate, Save as new, and the
picker's Rename, Duplicate, Delete and Undo) runs through it, the verbs that
write rest while one is in flight, and *Saved* is said only when `commit`
resolves with the entry — so it is never said before it is true. **`transport`**
appends the host's own transport verbs after *Share link*, which is where a
format-specific export belongs (*Export player*).

**`OpenDialog`** is the picker behind *Open…* (the bar has one built in;
`onOpen` replaces it): the shelf newest first, each entry *name · summary ·
saved when*, with **Open**, **Rename** (inline), **Duplicate** and
**Delete** — which answers with *Deleted “Name” — Undo* for the session's
window rather than a modal — then the samples in a group of their own,
opened as copies. `useDocumentSession(session)` is the hook both use, for a
host that draws anything else from the session.

What each button says, whether it rests, which question comes before which
verb and what a picker row shows are pure functions in `document-ui.ts`
(`saveButton`, `saveIntent`, `leaveIntent`, `barVerbs`, `pickerRows`,
`relativeTime`), tested without React; the verbs themselves are the
session's, tested in `@ccllc/arcade`.

### The shell

A whole construction set wears **`Shell`** — the frame every set here drew
for itself: the set's name, the document bar and the mode buttons across
the top, the stage under it, a status line along the bottom, and a
presenting mode that hides everything but the stage. Given `home`, the bar
starts with a link back to the launcher ("GameBase ›"), so every set that
lives under one goes home the same way. A page that is prerendered and hydrated (Starline's
static export) passes `prerendered` to `Workspace` and to `useShellSettings`:
its first render then uses the store's defaults, as the server's HTML did,
and the stored widths and preferences follow straight after. Inside it,
**`Workspace`** lays out palette | stage | inspector with rails that drag
to a remembered width, give their extra width back before the stage does,
and stack below the stage's minimum; **`RailSection`** is one fold-up
section of a rail (one open at a time or several, from the same
preference); **`HelpSheet`** renders the shortcut sheet from the keymap
itself; **`SettingsSheet`** draws the preferences every set shares and the
set's own after them. All of it over `@ccllc/arcade/editor`'s
`shellBindings` and `defineShellSettings`, which is why one set's keys and
preferences are every set's. [docs/SHELL.md](../../docs/SHELL.md) is the
standard, and the site's [shell page](../../site/shell.html) is the
smallest complete set wearing it.

```tsx
const settings = useMemo(() => defineShellSettings(), []);
const preferences = useShellSettings(settings);
const [status, say] = useNotice();
const keymap = useMemo(() => createKeymap([
  ...shellBindings({ mode: () => modeRef.current, undo, redo, deleteSelected, nudge, test, present, leave, toggleHelp: () => setHelp((open) => !open) }),
  { code: "KeyB", label: "B", description: "Brush", group: "Tools", when: () => modeRef.current === "edit", run: () => setTool("brush") },
]), []);
useShellKeymap(keymap);

<Shell
  title="Doodle Construction Set"
  bar={<DocumentBar session={session} notify={say} />}
  modes={<><button onClick={test}>Test</button><button onClick={() => setHelp(true)}>Help</button><button onClick={() => setSettings(true)}>Settings</button></>}
  presenting={presenting}
  playing={mode === "play"}
  status={status}
  textScale={preferences.textScale}
>
  {mode === "edit" ? (
    <Workspace settings={settings} palette={<Tools />} inspector={<RailSection title="Shape"><FieldsPanel … /></RailSection>}>
      <canvas ref={stage} />
    </Workspace>
  ) : <Player … />}
</Shell>
{help && <HelpSheet keymap={keymap} prepend={SHELL_DOCUMENT_SHORTCUTS} onClose={() => setHelp(false)} />}
{settingsOpen && <SettingsSheet settings={settings} onClose={() => setSettings(false)} />}
```

Two smaller pieces go with the rails. **`RailControls`** is *Expand all* and
*Collapse all* for the rail it sits in. **`RailSections`** is the fold rule
itself — one section open at a time, or several — which `Workspace` provides
for each rail and a rail drawn outside a `Workspace` wraps for itself. The
widths are plain arithmetic, exported as functions: `fitRails` gives both
rails' widths for the room there is and says when they stack, `railWidth` is
one rail held inside its limits, and `SHELL_STAGE_MIN` (460) is the narrowest
stage the rails leave before they stack.

**`Launcher`** is the other end of the road: one card per construction set,
a link where the set is an app of its own and a button where the host
mounts it — the screen a GameBase app opens on. The catalog of sets is the
host's content; the component is the cards.


## Explosion designer

`BurstStudio` edits an arcade `BurstDefinition`, adapting Starline's layer-field
model into a reusable studio. Pass `burst`, `onApply(burst)`, and `onCancel()`.
It supplies preset selection, layer kinds and applicable fields, colors, shake,
reach, undo/redo, a discard guard, and smooth/pixel previews driven by arcade's
own `burstFrameAt`/`drawBurst`. Import `@ccllc/studio/styles.css` as for other studios.
The host owns library IDs, assignments, saved tint contribution and pixel-grid
choice; the studio edits the explosion document without changing a game directly.
