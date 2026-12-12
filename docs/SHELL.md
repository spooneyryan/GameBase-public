# The construction-set shell: one frame, one key table, one preferences store

Ryan, 2026-10-08:

> Please unify all the various construction sets' UIs and try to share code
> between them as much as possible. I think this was begun, but never
> finished. I want to work toward GameBase actually being an app that will
> allow the user to choose from a construction set, etc. I want them to share
> hotkeys as much as possible, layout, settings, etc.

**What this is.** The standard every construction set's shell follows, the
code that makes following it cheaper than not, and the road from four apps
at four addresses to one GameBase app that opens on a launcher. It was
written the same day, after a survey of the four sets that exist — Pinball,
Platformer, STARLINE Foundry and the Racer — checked against their code;
every claim about a set names where it was read. It continues
[EDITOR-UX.md](EDITOR-UX.md), which fixed the *document* chrome (the name
field, Save, Duplicate, the picker) and stopped at the bar; this fixes
everything around it.

**Status, 2026-10-09.** The headless half and the React half are built,
tested and on the site, released in **2.0.43**, and the **Racer wears them**
(§6 slice 1, its journal of the same date): `Shell` with the Tracks | Cups
tabs, `shellBindings` plus its own group with `D` and `F` moved, one
preferences store with the old keys retired, `Workspace` rails that drag
for the first time — **and the Platformer** (slice 2, on its own branch
for Ryan to land): the header and its `<select>` picker gone for the bar
and the picker, the art panel moved off `G`, one store in place of two —
**and Starline** (slice 3, on its `dev-claude`): the keys, a help sheet it
never had, the preferences under its old namespace — **and Pinball** (slice
4, on its `dev-claude`): the headless half under its own frame, the help
rows rendered from the table. **All four sets wear the shell**, and three
are live since 2026-10-13 — the Platformer's `main`, Starline's `master` and
Pinball's `master-RELEASE` each deployed green; the Racer's repository, App
Service and pipeline exist and no run can pass until its service connections
do. Since 2026-10-17 Starline wears the whole frame too (`Shell`,
`DocumentBar`, `Workspace`, the sheets; landed on its `master` on 2026-10-20
and live), so only Pinball keeps a frame of its own, which the GameBase
app's plan leaves it as a room for good; and
every set shares the person's half of the preferences (`shared: true`) and
shows the way home when it is a room under the GameBase app.

---

## 1. What the survey found

Four construction sets, four shells, written four times.

| | Pinball | Platformer | Starline | Racer |
|---|---|---|---|---|
| Built on | plain ES modules, import map, no React | Vite + React | Next.js + React + ElectricBlazor chrome | Vite + React |
| The frame | its own HTML and CSS (`public/assets/pinball/main.js`, `pinball.css`) | `shell/App.tsx` — a header of inline styles, `editor/EditorChrome.tsx` for the rails | `app/StarlineGame.tsx` (4,142 lines), `globals.css` | `shell/App.tsx`, `app.css` |
| The key table | an if-chain over `event.key` (`main.js:1267`) | `editor/shortcuts.ts` over `createKeymap`, 108 lines | inline `createKeymap([...])` at `StarlineGame.tsx:2363` | `shell/keymap.ts` over `createKeymap`, 126 lines |
| The help sheet | a dialog of its own | `shell/HelpOverlay.tsx` from `describe()` plus a hand list of play keys | — | `shell/Help.tsx` from `describe()` plus two hand lists |
| Preferences | `preferences.js`: `defineSettings` with 10 fields | `editor/preferences.ts` (rails, sections) + `player/displaySettings.ts` (the filter) | `editorSettings` at `:595` — the Platformer's two schemas as one, by parity | `localStorage` by hand for mode and players, `readMuted`, the key maps |
| The rails | two resizable panels, a portrait layout | palette \| stage \| inspector, resizable with keyboard, stacking when narrow, sections one-or-several | the same by parity, over ElectricBlazor accordions | tool rail \| canvas \| tabbed side panel, fixed widths |
| Presenting | a play-only mode, full screen | `is-presenting` hides the header; `Shift+T` | the same | `is-presenting`; `Shift+T` |
| The document bar | its own (slice 6 of EDITOR-UX) | its own, with a `<select>` for Open | its own | studio's `DocumentBar` |

The same frame, the same ten verbs, the same six preferences, and no two
spellings of them alike. The keys are where it shows most. Laid side by
side, the four tables **agree** on Ctrl+S, Ctrl+Shift+S, Ctrl+Z / Ctrl+Y,
Delete, T and Shift+T, Esc, P, F8, Q and E with Shift for the fine step, the
arrows with Shift for the coarse one — and each **disagrees** somewhere
small:

| Chord | Pinball | Platformer | Starline | Racer | Decided |
|---|---|---|---|---|---|
| `D` | duplicate | duplicate | duplicate | **drive from here** (duplicate is `Ctrl+D`) | duplicate — three of four |
| `F` | full screen | full screen | full screen | **frame the track** | full screen — three of four; fit is `0` |
| `M` | — | — | — | sound on or off | `M` — the only set that has it is right to |
| `G` | — | the art panel | — | snap to the grid | the grid; a panel is a tool letter the set picks |
| `0` | — | reset zoom and pan | — | — | fit the whole thing on screen |
| `Space` | launch the ball | play the level | — | handbrake (play) | the game's own; not a shell chord |
| `?` | — | `?` and `F1` | — | `/` and `F1` (so `?` never matched) | `?` or `F1` |

A person moving between the sets — which is the point of there being a
family of them — meets each difference as a surprise. "Majority of the
sets, EDITOR-UX on casing" was already the Racer's rule for itself
([RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md) §6); it is now the
rule for all of them.

## 2. The standard

### 2.1 The layout

One arrangement, every set:

```
┌ bar ──────────────────────────────────────────────────────────────────┐
│ Set name  [Tracks|Cups]  [Name · dot] [Save][New][Open…][Duplicate] · │
│                          [Import…][Export][Share link][Export player]  │
│                                   [players ▾] [Test] [Present] [Help] [Settings] │
├ workspace ─────────────────────────────────────────────────────────────┤
│ palette │                    stage                      │  inspector   │
│ tools,  │                                               │  properties  │
│ things  │                                               │  of what is  │
│ to place│                                               │  selected    │
├ status ────────────────────────────────────────────────────────────────┤
│ Saved · Deleted "Level 3" — Undo · Imported "Stadium"                   │
└────────────────────────────────────────────────────────────────────────┘
```

- **The bar**: a link home when the set lives under the GameBase launcher
  (`Shell`'s `home`, "GameBase ›", from `readShellHome`: the app marks its
  origin with a cookie, so the same build shows it only as a room), then
  the set's name; tabs between the things the set makes, when
  there are several (the Racer's Tracks | Cups); the document bar of
  EDITOR-UX rule 7; and the **mode cluster** at the right — players, Test,
  Present, then Help and Settings, always last. While playing the cluster
  is *Pause · Again · Back to the editor*.
- **The workspace**: the **palette** on the left (tools and things to
  place), the **stage**, the **inspector** on the right (the properties of
  what is selected, then the document's own). Rails drag to a remembered
  width, give their extra width back before the stage does when the window
  shrinks, and stack below the stage's minimum (460 px by default). A
  rail's sections fold — one open at a time or several, a preference.
- **The status line** along the bottom, where every verb answers in words
  (EDITOR-UX rule 11). One channel per set.
- **Presenting** (`Shift+T`) is the stage and the way back, and nothing
  else.
- The **help sheet** and the **settings sheet** are `<dialog>`s behind the
  last two buttons; `F1` or `?` opens the sheet, and closes it.

### 2.2 The key table

Fixed, as `shellBindings` binds it. A set binds only the rows for actions it
has and lists nothing it does not bind; the sheet is rendered from the same
table the handler reads, in these groups, in this order.

| Group | Chord | Does |
|---|---|---|
| Document | `Ctrl+S` | Save |
| | `Ctrl+Shift+S` | Duplicate: a copy, and you are in it |
| | `Ctrl+O` | Open… |
| Editing | `Ctrl+Z` · `Ctrl+Shift+Z` / `Ctrl+Y` | Undo · Redo |
| | `Del` / `Backspace` | Delete what is selected |
| | `D` | Duplicate what is selected |
| | `Ctrl+C` · `Ctrl+V` | Copy what is selected · paste it at the pointer |
| | `Q` / `E` | Turn what is selected 15° (Shift: 1°) |
| | `Arrows` | Nudge what is selected 5 px (Shift: 25) |
| | `V` | Select and move |
| | `Esc` | Let go of the selection |
| View | `+` / `-` | Zoom in and out |
| | `0` | Fit the whole thing on screen |
| | `G` | Snap to the grid |
| | `F` | Full screen |
| Playing | `T` | Test: play what you are making |
| | `Shift+T` | Present: the same, full screen, no editor |
| | `Esc` | Back to the editor |
| | `P` | Pause or carry on |
| | `.` · `,` | One step, while paused · back a few |
| | `Enter` | Start again |
| App | `F8` | Frame and step rates |
| | `M` | Sound on or off |
| | `?` / `F1` | The shortcut sheet |

The rules behind the rows, all of which `createKeymap` already enforced:
Ctrl means Ctrl *or* Cmd; a bare letter never fires while Ctrl is held;
nothing fires while the person is typing, except the three document chords;
`Enter` is passive so whatever else listens for it keeps hearing it; the
editing and playing halves are gated on the mode, so `Esc` can mean both.

**What a set adds**: its own tool letters (B for a brush, N for a node, O for
a ball), under a group of its own, and never a standard chord for anything
else. `keymapConflicts` is the test: it reports a chord bound twice where
either binding is unguarded, which is exactly the shadowing the first-match
rule hides. **What stays the game's**: driving, jumping, flippers, the
handbrake — the race reads those keys itself and the help sheet lists them
from a hand-written group, as the Racer already did.

### 2.3 The preferences

`defineShellSettings` is a `defineSettings` store carrying, for every set:

| Field | Type | Means |
|---|---|---|
| `textScale` | 1 – 2 by 0.25 | multiplies every size the stylesheet sets; the studio designers' own TEXT picker follows it |
| `pixelFilter` | none · scanlines · LCD grid · CRT tube | the played picture's treatment, through `createPixelPresenter` |
| `lineBrightness` `bandRows` `gridThickness` `crtAmount` `crtGlow` `crtNoise` | numbers | each filter's own, with the presenter's defaults (Starline's reasoning: a filter switched on for the first time looks the way its author tuned it) |
| `soundOn` | boolean | `M` |
| `showRates` | boolean | `F8` |
| `sectionMode` | several · single | how a rail's sections fold |
| `paletteWidth` `inspectorWidth` | integers inside the set's rail limits | remembered when a rail is dragged |

— and the set's own fields beside them (the Racer's players and mode, the
Platformer's nothing, Pinball's effects mode and portrait layout), which may
not reuse a standard name. The namespace defaults to `gamebase.shell`, shared
on purpose: on one origin a text size chosen in one set is the text size in
the next, which is what §5 wants; a set at an address of its own loses
nothing by it. The settings sheet draws the standard fields and the set's
own after, each applying as it is changed. In TypeScript, declare the set's
own fields as a **type alias**, not an interface: the store is typed over a
`Record<string, unknown>`, and an interface has no index signature — the
Racer's slice met this, and so did `ShellPreferences` itself.

### 2.4 What every set keeps

Everything inside the rails and on the stage: its tools, its palette's
contents, its inspector's panels, its stage's drawing, its player. The
document is the session's and the bar's (EDITOR-UX). The shell decides
nothing about any of that; it is the frame, the keys and the preferences.

## 3. The mechanism

The shape this repository trusts: **the behaviour once, headless, tested in
node; a renderer per host over it.** Pinball has no React, so the split is
not optional.

### 3.1 `@ccllc/arcade/editor/shell` — headless

- `shellBindings(actions, { nudge, rotate })` — the table of §2.2 for the
  actions a set supplies, with labels, descriptions and groups.
- `describeShortcuts(rows, { prepend })` — `describe()` rows into the sheet's
  groups: unlabelled halves dropped, a label listed twice shown once, the
  standard groups first. `SHELL_DOCUMENT_SHORTCUTS` are the three document
  rows for a set whose `DocumentBar` binds them itself.
- `chordLabel`, `keyName` — "Ctrl+Shift+S" from a binding, so a set's own
  rows cannot misspell the modifier order.
- `keymapConflicts(bindings)` — the test a set runs over its whole table.
- `defineShellSettings({ namespace, fields, rails, … })`,
  `shellSettingsFields`, `shellPresenterOptions`, `SHELL_DISPLAY_FIELDS`,
  `SHELL_FILTER_CHOICES`, `SHELL_TEXT_SCALES`, `SHELL_RAIL_LIMITS`.

`keymap.describe()` gained the binding's `group`. The editor layer is in the
arcade typecheck now; it never had been, and three JSDoc gaps in
`commands.js` came out in the wash.

### 3.2 `@ccllc/studio` — React

`Shell`, `Workspace`, `RailSection` / `RailSections` / `RailControls`,
`HelpSheet`, `SettingsSheet`, `useShellSettings`, `useShellKeymap` (the
window listener with the one dialog guard every set wrote differently),
`useNotice`, `fitRails` / `railWidth` (the Platformer's rail arithmetic,
pure), and `Launcher` with `ConstructionSetEntry`. Styled in the skin
contract's tokens, so a host's `useSkin` restyles the shell and no set needs
a second palette; every size under the text-size multiplier. The studio
README's *The shell* section is the usage.

### 3.3 The consumer that proves it

[site/shell.html](../site/shell.html) carries the launcher and the **Stack
Construction Set** (`site/demo/shell-demo.jsx`): boxes and balls on a table,
Test drops them through `physics`. It is as small as a set can be and still
whole — a shelf under the bar, tools, a stage, an inspector over field
schemas, whole-document undo with one step per gesture, the standard keys
and two of its own, the help sheet from the keymap, the settings sheet with
one preference of its own, Test, Present, pause, the rates, full screen and
the played picture's filter — so every piece a real set has was on the
shared shell before any real set adopted it. If writing something there
feels awkward, the shell is what needs the fix.

### 3.4 Pinball

Pinball cannot take the React half. It takes the headless half whole —
`shellBindings` in place of its if-chain, `describeShortcuts` for its help
dialog, `defineShellSettings` in place of `preferences.js`'s own schema —
and draws the frame itself, under the same class names so the one
stylesheet could serve it if it ever staged one. A plain-DOM twin of `Shell`
is the follow-up EDITOR-UX §5.3 already named for the document bar, and
this is its second consumer; it is in future.md.
(**2026-12-12:** done on 2026-10-09 as far as it needs to go — Pinball's
help rows, fifteen lines of DOM over `describeShortcuts`, §6 slice 4; a twin
of the whole frame is not asked for by anything.)

## 4. Measured against the product standard

AGENTS.md asks for clean, lightweight, reusable, configurable without
becoming feature-heavy. The shell's whole surface is six components, three
hooks and two headless functions with options; a set that wants only the
keys takes `shellBindings` and nothing else; a set with no inspector passes
no `inspector`; a set whose rails are a different size passes `rails`. The
stylesheet adds one prefixed block. Nothing in it knows what a document is.

## 5. The GameBase app

What Ryan asked for in the second sentence: GameBase as an app that opens
on a choice of construction set. The sets are four repositories deployed to
four addresses, so this is a road, and the shell is its first mile:

1. **Now**: the `Launcher` lists the sets with their addresses — a page of
   cards that is already the right screen, on the site today.
2. **After §6**: every set wears the same shell, the same keys and the same
   preferences under the same namespace, so moving between them at four
   addresses already feels like one app with four rooms.
3. **Then**: each set exports its shell as a component —
   `mount(container)` or a React component taking a `ConstructionSetEntry`
   — and a GameBase host app (Vite + React, generated by GameMaker like the
   sets are) imports the four from the feed, opens on the launcher, and
   mounts the chosen set in the same frame. One origin, so one preferences
   store and one shelf per set; one relay host for the sets that race
   online. The entry type is written now so the catalog a host shows and
   the component a set exports agree from the first day.

Step 2 is done, and step 3 is planned in [GAMEBASE-APP.md](GAMEBASE-APP.md)
(2026-10-17). A survey of the four sets changed its order: one address with
each set as a room under it comes first, because every set assumes it owns
the page; one frame follows per set, for the sets that earn it. The rooms
were built the same day: the `GameBaseApp` repository's host serves the
launcher and the four sets' builds as rooms, proven locally. It is not
deployed; its pipeline waits on service connections and a project setting
that are Ryan's (GAMEBASE-APP.md says where it stands).

## 6. Adopting it, one slice per set

Each slice needs a GameBase release carrying §3 (every set takes GameBase
from the feed, never by path), is one session, and ends driven in a browser
with the set's own tests green. In order of how much each gives up:

1. **Racer** — **done, 2026-10-09.** `App.tsx` onto `Shell` with the
   Tracks | Cups tabs as `screens`; `keymap.ts` onto `shellBindings` plus
   its own group (N add nodes, H drive from here, `]`/`[`, V the view while
   racing) — **drive from here moved off `D` to `H`** and **frame the track
   off `F` to `0`**, with `F` now full screen; `Help.tsx` deleted for
   `HelpSheet` with its driving group; the mode, the seats and the mute flag
   onto `defineShellSettings` fields, the old keys read once and retired;
   `Editor.tsx`'s rail, canvas and side panel into `Workspace`, so its rails
   drag for the first time. Its `keymapConflicts` test is the first real
   one. What the slice taught: a draft question waiting on load keeps the
   keys off until answered, by design, and that is the first thing a
   browser check meets.
2. **Platformer** — **done, 2026-10-09**, on its branch `dev-claude-shell`
   because its `main` deploys on push; landed and live on 2026-10-13. `App.tsx`'s
   inline-styled header onto `Shell` with `DocumentBar` (the `<select>`
   picker became the picker, the follow-up EDITOR-UX named, and the
   rename and unsaved questions are the bar's); `shortcuts.ts` onto
   `shellBindings` plus its own groups — Tools (B, R, A, Shift+S, S, 1-3,
   `[`/`]`), Space, Panels — with **the art panel moved off `G` to
   `Shift+A`** and the play keys through the one keymap; `HelpOverlay.tsx`
   onto `HelpSheet` with its playing group; `preferences.ts` and
   `displaySettings.ts` onto one `defineShellSettings`, the old stores read
   once and retired; `EditorChrome.tsx` deleted for `Workspace` and
   `RailSection`, which are it. The pin to 2.0.43 found the vector-sprite
   compensation `render.ts` still carried for the old square stretch, which
   halved every vector's height on the new fit; it is gone.
3. **Starline** — **done, 2026-10-09**, on its `dev-claude` (its `master`
   deploys; landed and live on 2026-10-13). The keys and the sheets: `app/shortcuts.ts`
   is `shellBindings` plus S for the scroll tool and the number keys for
   the inventory while flying — its table already agreed with the standard
   everywhere, so nothing moved and it gained V; a HELP button and `F1`
   open the studio's `HelpSheet` from the same table, the sheet this set
   never had; `editorSettings` is `defineShellSettings` under the namespace
   and field names it always had, so nothing stored was orphaned and the
   rate readout now restores. The frame and the rails stayed on ElectricBlazor
   chrome until **2026-10-17**, when the GameBase app's plan revisited that
   choice (decision 7): the top bar, the level bar, the grid and its resizers,
   the settings dialog and the shortcut strip gave way to `Shell` with the
   `DocumentBar` over the game's session, `Workspace`, `SettingsSheet` and
   `HelpSheet`; inside the rails it is still ElectricBlazor. The page is
   prerendered, which is what `useShellSettings`'s `prerendered` (2.0.46)
   is for.
4. **Pinball** — **done, 2026-10-09**, merged to its `dev-claude` (its
   `master-RELEASE` deploys; landed and live on 2026-10-13). The headless half, its own
   frame: `main.js`'s if-chain became one table over `shellBindings` plus its
   own (B, P, L, O, Shift+M, C), the help dialog's key rows are rendered from
   that table by `describeShortcuts` — the plain-DOM twin of §3.4, fifteen
   lines — and `preferences.js` is `defineShellSettings` under its old
   namespace with a version-2 migration renaming `fpsVisible`,
   `panelComponents` and `panelProperties` to the standard's names. Three
   keys moved: the readout from `I` to `F8`, sound from `S` to `M`, the
   mirror from `M` to `Shift+M`. The exporter concatenates `editor/keymap.js`
   and `editor/shell.js`, and the import map needed an explicit entry for
   the editor subpath — the `@ccllc/arcade/` fallback maps a subpath to a
   directory.

Each slice's done-condition: every chord in §2.2 that the set has an action
for works and is listed; `keymapConflicts` is empty over its whole table;
the preferences survive a reload; the set's own tests pass; and a person
who knows one set finds nothing surprising in this one.

## 7. Rules carried over

- **The behaviour once, headless; a renderer per host.** Pinball is the
  reason, and it keeps the React half honest.
- **A chord cannot exist without being listed, or be listed without
  existing.** The sheet is rendered from the table the handler reads.
- **Majority of the sets, EDITOR-UX on casing**, where the sets disagree.
- **Sentence case.** A set that wants shouting chrome does it in its skin.
- **Verify in the browser, and say what was not verified.** The Browser
  pane is often hidden; a hidden tab gets no animation frames, no layout
  pass and no focus events, so pump frames by hand, read the canvas back,
  and hand the set the pointer with a synthetic `pointerover`.
