# @ccllc/studio

React authoring surfaces for the browser games: the sprite editors — pixel
grid, full-resolution image and vector shapes — and the modal that picks
between them, a hitbox editor, the animation, tileset, bullet-hell pattern,
sound-effect and explosion designers, and the frame a whole construction set
wears: the document bar and its picker, the shell, property panels drawn from
a schema, and the launcher. They edit document formats that
[`@ccllc/arcade`](../arcade/README.md) defines and validates (`SpriteAsset`,
`Hitbox` and `BulletPatternDefinition` from `/shmup`, `AnimationSet` from
`/sprite`, `TilesetDef` from `/runnjump`, `SfxDefinition` from `/sfx`,
`BurstDefinition` from `/burst`) — this package owns the authoring UI, arcade
owns the data.

The sprite editors and pattern designer were extracted from Starline, where
they ran for months as `app/SpriteEditors.tsx` and
`app/BulletPatternStudio.tsx`; the APIs are unchanged from those files. The
sound designer was born here.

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
  format-specific exports say the format (*Export WAV*), and **Import…**
  reads a file — the same three words in every editor;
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
