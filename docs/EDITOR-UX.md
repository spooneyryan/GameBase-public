# Editor chrome: one document model for every editor

A usability review of every editor built on this library — the six
`@ccllc/studio` designers, the site demos, Centipede's level editor,
sprite/sound dialogs and replays, and the three construction sets (Pinball,
Platformer, Starline) — followed by the standard they should all follow and
the mechanism that makes following it cheaper than not.

> **2026-10-08.** This document fixes the *document* chrome and stops at the
> bar. Everything around it — the frame, the rails, the key table, the
> preferences, the help and settings sheets, and the launcher a GameBase
> app would open on — is [SHELL.md](SHELL.md), which continues it.

Raised by Ryan on 2026-09-02: *"the arrangement of the buttons is strange,
and the CRUD is very confusing and inconsistent. It's hard to know if typing
a new name and then clicking Save will do a save-as and make a new file, or
just rename the current one."* Checked against the code the same day, across
four repositories; every claim below names its file. The short version of
the finding: **he is right, it is worse than it feels, and the fix is
smaller than the symptom** — because the library layer already has the
correct model and nothing on top of it uses it.

> **Status, 2026-09-02.** Ryan agreed with the whole review the day it was
> written and said proceed. **Slice 2 is done**: `library.duplicate` and
> `core/session`'s `createDocumentSession`, eighteen tests each pinning one
> sentence of §4.1, arcade 909/909. **Slice 3 is done**: `@ccllc/studio`
> gained `Chrome.tsx` — `NameField`, `CommitFooter`, `useDirty`,
> `useDirtyGuard`, `useUnloadGuard` — and all seven editors wear it: one
> name field labelled *Name* with the dirty dot, `[Cancel] [Save]`
> bottom-right in both dialects, `Ctrl+S` inside text fields, Escape that
> asks before discarding, a `beforeunload` guard while dirty, *Export* /
> *Import…* / *Export WAV* as the only transport words, Sfx's private
> download replaced by `core/document`, and sentence-case chrome. Studio
> 66/66; Centipede typechecks against it unchanged. Not yet: the deep field
> labels inside the two designers (`BULLETS / ARRAY` and friends) are still
> shouting — a mechanical follow-up — and no studio host has a shelf-backed
> bar yet, so `DocumentBar`/`OpenDialog` wait for their first consumer,
> which is slice 4. **Slice 4 is done** (Centipede `main`): the level
> editor runs on `createDocumentSession` — the name field renames, Save
> is disabled while clean and shows the dot while not, *Save as* became
> **Duplicate** (Ctrl+Shift+S) and lands in the copy, New / open / import
> ask *save, discard or stay* before touching unsaved work, the shelf's
> icon-only ✕ became **Rename** and **Delete** with a six-second Undo on
> the status line, *Download* became **Export**, the draft asks *Restore?*
> instead of restoring silently, and the browser guards unload. The replays
> dialog took the same verbs — Rename, Export, Delete with Undo. Driven in
> the Browser pane end to end: rename → dot → Save → one entry → Duplicate →
> "(copy)" open → Delete → Undo → both back. **2026-09-03:** Ryan asked for
> the rename-or-copy question at Save; the session now holds a rename
> pending until save and exposes `renamed`/`savedName`, and Centipede asks
> in an in-app three-button dialog, which also replaced the two-`confirm`
> stand-in for save / discard / stay. **Slices 5 and 6 are done, 2026-09-03.**
> The three construction sets moved to the dev-channel arcade carrying the
> session and adopted it the way Centipede did — **Platformer** (a shelf
> keyed by id instead of by name, Duplicate, Delete with Undo, the rename
> question in a small React dialog, samples opening clean, Download → Export,
> the standalone file → Export player, Share → Share link), **Starline**
> (the level bar in the contract's order, its confirm dialog taught a
> second answer so RENAME IT / SAVE AS NEW LEVEL and SAVE AND CONTINUE /
> DISCARD read as themselves, DELETE with UNDO DELETE, IMPORT… behind the
> dirty gate), and **Pinball** (a table name field at last, in the stage
> tools with the dot; Clear became New and keeps undo; Save disabled while
> clean; Duplicate; cards with Load / Rename / Export / Delete-with-Undo
> replacing the two-click "Sure?"; Ctrl+S saves instead of opening Tables;
> `core/session.js` added to the standalone player's module order so the
> exported player still links). Every one was driven end to end in the
> Browser pane: rename → dot → Save → rename → the question → save as new
> → both on the shelf → Delete → Undo → both back. **Open:** the designers'
> deep field labels still shout; ~~the `<select>` pickers in Platformer and
> Starline are pickers in function, not yet in form~~ (closed, below).
> **2026-09-25:** the
> racer construction set is the shelf-backed studio host slice 3 waited for,
> so `@ccllc/studio` now has **`DocumentBar`** and **`OpenDialog`** (§5.3,
> §5.4) over the session, which gained `renameEntry` and `duplicateEntry`
> for the picker's per-entry verbs. Building the picker's "saved when" found
> that every session save had been stamped with the time the document was
> first opened; fixed in the session, so every host's shelf now sorts and
> reads right. Platformer's and Starline's `<select>` pickers can become
> `OpenDialog` — the follow-up that deletes code. **2026-12-12:** both did,
> by taking `DocumentBar` with its built-in picker in the shell's adoption
> slices ([SHELL.md](SHELL.md) §6) — the Platformer on 2026-10-09, live
> 2026-10-13; Starline on 2026-10-17, live 2026-10-20. Still open: the
> deep field labels in `BulletPatternStudio` and `SfxStudio`.

---

## 1. The verdict in one table

The same button, labelled **Save**, edited name in the field beside it:

| Surface | What Save actually does | Where |
|---|---|---|
| Centipede level editor, level loaded from the shelf | **renames in place** (save by `id`) | `editor.ts:172-187` |
| Centipede level editor, new or imported level | **silently overwrites** any shelf entry with that name | same — `docId` is null, so `library.save` matches by name |
| Platformer Construction Set | **forks** a new entry; the old name stays on the shelf | `App.tsx:150` — no id passed |
| Starline | **forks** a new entry | `StarlineGame.tsx:1212` — no id passed |
| Site studio demo | **overwrites a fixed slot**, name ignored | `studio-demo.jsx:122-126` — keyed by `asset.kind` |
| Centipede sprite/sound slots | **overwrites the slot**, name field ignored for identity | `sprites.ts:108`, `sounds.ts:204` — keyed by slot id |
| Pinball tables | n/a — there is no name field at all | tables are named only by Load / Import / Share |
| Pinball sound designer | **Save** updates by id; **Save as new** forks | `sound-maker.js` — the one place that gets it right |

Four behaviours behind one word. Nobody could learn this, because there is
nothing to learn — it is not a rule, it is an accident of whether the host
happened to pass `id` to `library.save`.

## 2. Why it is like this — four causes, not seven bugs

### 2.1 The library has identity; the user interfaces do not use it

`defineLibrary` (`packages/arcade/core/library.js`) already models documents
the way every modern tool does: an entry has a stable **`id`** separate from
its display **`name`** (:105); `save(doc, { id, name })` upserts **by id when
given, by case-insensitive name when not** (:185-209); **`rename(id, name)`
exists** (:224); **`uniqueName`** encodes the collision policy
(`Name (copy)`, `Name (copy 2)`, :242); drafts exist (:261-284); `savedAt`
is the revision (:107).

What consumes it: `library.rename` is called by **nothing** in this
repository or the four games. `uniqueName` is called by Centipede only.
`duplicate` does not exist at all (the closest is `uniqueName` + `save`). The
site demos and the studio editors never touch the library. So the one layer
that knows what a document *is* is bypassed by every layer that lets a
person touch one.

### 2.2 There is no shared chrome — every editor draws its own

`packages/studio` has no toolbar, header, footer or name-field component;
`controls.tsx` supplies sliders and toggles only. Each editor hand-rolls its
frame, in **two dialects** (`sprite-studio` and `pattern-studio`), and the
games each hand-roll a third. The visible consequences:

| Concern | Variants found |
|---|---|
| The commit verb | `SAVE SPRITE` · `SAVE IMAGE` · `Save` · `APPLY SOUND` · `APPLY TO WEAPON` · `SAVE AS PATTERN COMPONENT` · `Save as new` · `UPDATE COMPONENT` · `Save & close` · `Done` · `Save last run` |
| Where the commit button is | footer far right (Raster/Image/Vector/Sfx/Bullet) · **header** right (Animation/Tileset) · stage toolbar (Pinball) · top header (Platformer) · level bar (Starline) |
| The dismiss verb | `CLOSE` (keeps nothing) · `ESC CLOSE` · `Cancel` · `Done` (Pinball, keeps) · `Close` (Centipede editor, **keeps a draft**) · `Cancel` (Centipede settings, **discards**) |
| Casing | SCREAMING in five studio editors, sentence case in two, mixed in every game |
| Name field placement | first toolbar item · bare input beside Save in the header · centred header field · top app header · second-row level bar · `window.prompt` (Starline components) · nowhere (Pinball tables) |
| Export | `EXPORT` · `Download` · `⬇` · `WAV` + `JSON` · `Export current` · `Export player` — and **`Export` means JSON in Pinball and standalone HTML in Platformer** |
| Import lands the user in | an unsaved working copy (Centipede levels) · a saved entry *and* playback (Centipede replays) · saved and applied (skins) · uncommitted draft (studio) |

Two implementations of file download exist (`document.js`'s `download` +
`safeFilename`, and `SfxStudio.tsx:65-74`'s private anchor with its own slug
rule). `shareLink` / `readShareFromLocation` are implemented in
`core/document` and reachable from **no** studio editor or site page.

### 2.3 There is no document lifecycle — dirty, guard, confirm, undo

- **Dirty state** is tracked in `packages/` by nothing (no `dirty`, `isDirty`
  or `unsaved` symbol exists). Centipede's editor tracks it and never shows
  it (`editor.ts:79`). Pinball's sound designer shows it (`Saved/Unsaved`
  badge, html:870). Platformer's ActorStudio shows a note. Starline shows an
  autosave chip that never says "unsaved".
- **`beforeunload`** is handled by nobody, anywhere.
- **Autosave** is on every edit (Pinball), 600 ms (Platformer), 300 ms
  (Starline), once on close (Centipede editor), or never (studio).
- **Confirmation** uses four mechanisms: none (Centipede — `confirm()` does
  not appear in its `src/`), an inline two-click "Sure?" (Pinball), native
  `window.confirm` (Platformer), an in-app dialog (Starline). The single
  `window.confirm` in all of `@ccllc/studio` guards a **resize**
  (`RasterEditor.tsx:132`), not a delete.
- **Destroying a saved document** is an icon-only `✕` that fires on the first
  click in Centipede (levels `editor.ts:157-166`, replays `main.ts:1063`),
  a confirmed card action in Pinball, and **not offered at all** in
  Platformer or Starline.
- **Undo for delete** exists nowhere. Pinball's `Clear` additionally wipes
  the undo history (`model.js:628-637`).

### 2.4 The verbs drifted because there was no vocabulary to drift from

`New` is `Clear` in Pinball (no confirm), `New` in Platformer (no confirm),
`NEW` in Starline (confirmed). Load is a `<select>` that navigates on change
in Platformer, a `<select>` plus a separate `LOAD` button in Starline, a
modal of cards in Pinball, a sidebar list in Centipede. Play is
Build/Test/Play, Edit/Play/Co-op, or TEST RUN/PRESENT. None of this is
wrong on its own; all of it together is the feeling Ryan described.

## 3. The bright spots — the standard already exists in fragments

Worth naming, because the recommendation is to promote these, not to invent:

- **Pinball's sound designer** is id-tracked (`editingSoundId`), offers
  **Save** *and* **Save as new** as distinct verbs, shows a live dirty badge,
  and two-click-confirms delete. It is the only surface where the fork/rename
  question has an answer the user can see.
- **Starline's component inspector** pairs `SAVE AS COMPONENT` with
  `UPDATE COMPONENT` — the same distinction, in the same place.
- **Centipede's level editor** saves by `id`, binds **Ctrl+S**, and renders
  its help line from the keymap (`editor.ts:231-234`) so the shortcut sheet
  cannot drift from the handlers.
- **Starline's `NEW`** confirms; **Platformer's ActorStudio** asks before
  cancelling dirty work.
- **`createKeymap`'s `allowInTextEntry`** is documented as being "for the
  save shortcut" (`keymap.js:53`) — the intent was there.

## 4. What good looks like — the standard

There are two coherent models in the industry, and the confusion here comes
from mixing them.

**The file model** (Word, Photoshop): *Save* writes the current file; the
first Save prompts for a name; *Save As…* prompts and forks; rename happens
elsewhere. The name is **not** a live text field in the toolbar — that is the
whole point; the dialog is where naming happens.

**The named-document model** (Google Docs, Figma, Notion, Apple Notes, and
every browser tool with a shelf): a document has a stable identity; the
title is an inline-editable field and **editing it is rename**; saving is
automatic or explicit but never prompts; **Duplicate / Make a copy** is the
fork; Delete offers Undo; the library is a list with per-item actions.

**GameBase games are the second model** — they have localStorage shelves,
live drafts, inline name fields, and a library layer built with ids and
`rename`. Every surface here has the second model's *parts* wearing the
first model's *verbs*, which is exactly how a person ends up unable to
predict what Save will do. The rule set below commits to the second model
completely.

### 4.1 The document chrome contract

1. **Identity is not the name.** An open document has an `id` (or none, if
   never saved). **Editing the name field renames the current document and
   never creates one.** On an unsaved document it just sets the name. The
   rename is *pending until Save* — nothing on the shelf moves before it —
   and **when a saved document is saved under a changed name, the editor
   asks: rename it, or save this as a new document under the new name?**
   That is the one question the contract asks (Ryan, 2026-09-03, after
   typing a new name over a saved field and finding Save had, correctly,
   renamed it); the answer "new document" is `Duplicate` under the typed
   name.
2. **There is one commit verb, and it is `Save`.** Not Apply, not Save
   sprite, not Done, not Save & close. Save writes the current document by
   id, creating the entry on first save. `Ctrl+S` everywhere, including
   inside text fields. Save is visibly **disabled or labelled "Saved" when
   clean** and enabled when dirty — the dirty state is *shown* (a dot after
   the title, or the word), never merely tracked.
3. **The fork is `Duplicate`, never `Save as`.** Duplicate creates
   `Name (copy)` via `uniqueName` and **switches the editor into the copy**,
   so what happened is unmistakable. "Save as" asks the user to predict what
   the name field means; Duplicate says exactly what it does.
4. **`New` never destroys.** Unsaved work is autosaved as a draft (the
   `draftKey` machinery), and the next open asks *Restore unsaved work?* —
   or, where drafts are inappropriate, New asks *Save / Discard / Cancel*.
   Never a silent replacement (Centipede `editor.ts:239`, Platformer) and
   never one that also erases undo (Pinball `Clear`).
5. **`Delete` is a library action, not an editor footer action**, it names
   what it deletes, and it prefers an **undo toast** ("Deleted *Level 3* —
   Undo", ~6 s) to a modal. If a modal is used, it says the name. No
   icon-only `✕` that fires on first click.
6. **`Cancel` discards this session's edits; `Done` keeps them.** A modal
   editor's footer is **[Cancel] [Save]**; if it auto-commits, the single
   button is **Done**. `Escape` means Cancel and asks if dirty. Never
   "Close" meaning keep in one dialog and "Cancel" meaning discard in the
   next at the same visual weight.
7. **One arrangement, every editor.** A **document bar** at the top:
   `[Name field · dirty dot]  [New] [Open…] [Duplicate]  ·  [Import…] [Export] [Share link]`,
   ordered creation → transport, destructive actions **never adjacent to
   the primary**. Modal editors put **[Cancel] [Save]** bottom-right, Save
   rightmost and visually primary. Full-page editors (the construction
   sets) put Save in the document bar immediately after the name. Tools and
   properties live in rails, never mixed into the document bar.
8. **Transport verbs are fixed words.** `Import…` opens a file **as a new
   document** (never overwriting the current one unasked); `Export` downloads
   the document's JSON, one word, one implementation (`core/document`'s
   `download`); format-specific exports say the format (`Export player`).
   A modal designer with more than one way out puts them all in one
   `Export` menu instead — the document's own format first, each line
   with its extension and a sentence saying what the file is for — which
   is what the sound and music designers do since 2026-12-28;
   `Share link` copies a URL and says so. Never `Download` here and `Export`
   there, never a bare `⬇`, and never `Export` meaning two different
   formats in two products.
9. **`Open…` is a picker, not a `<select>`.** A list of entries showing
   *name · a one-line summary · saved when*, with per-entry **Open, Rename
   (inline), Duplicate, Delete** — the shelf is where library management
   lives. Samples are a labelled group, and opening a sample opens a copy.
10. **Shortcuts come from one table and the help sheet is rendered from
    it** (`createKeymap.describe()`): `Ctrl+S` Save, `Ctrl+Z` / `Ctrl+Shift+Z`
    / `Ctrl+Y` Undo/Redo, `Ctrl+Shift+S` Duplicate, `Escape` Cancel.
11. **Every verb answers in words**, on one channel per product: "Saved",
    "Copied link", "Imported *Name*", "Deleted *Name* — Undo".
12. **Labels are sentence-case verbs, with icons only beside text.** The
    studio adopts sentence case so it reads the same in every host; hosts
    that want SCREAMING chrome do it with `text-transform` in their own
    skin, not by relabelling.
13. **A `beforeunload` guard while dirty**, always. It costs four lines and
    it is the one place the browser itself will help.

### 4.2 The vocabulary, fixed

| Verb | Label | Shortcut | Behaviour | Confirms? |
|---|---|---|---|---|
| Create | `New` | — | new blank document; current becomes a draft | only if drafts are off |
| Open | `Open…` | `Ctrl+O` | picker with per-entry actions | — |
| Commit | `Save` | `Ctrl+S` | write by id; first save creates | never |
| Fork | `Duplicate` | `Ctrl+Shift+S` | `Name (copy)`, switch into it | never |
| Rename | *edit the name field* | — | pending until Save; a saved document asks *Rename / Save as new / Cancel* at Save | that question only |
| Destroy | `Delete` (in the picker) | — | remove + undo toast | via undo, or a named modal |
| File in | `Import…` | — | parse → opens as a **new** document | — |
| File out | `Export` | — | `format.download` JSON | — |
| Format out | a line of the `Export` menu, or `Export PNG` where there is no menu | — | named by format | — |
| Link | `Share link` | — | copy + "Copied link" | — |
| Leave modal, keep | `Save` (or `Done` if auto-commit) | `Ctrl+S` | — | — |
| Leave modal, discard | `Cancel` | `Escape` | — | if dirty |
| Restore defaults | `Reset to defaults` | — | a **form**-scoped revert until Save | — |

## 5. The mechanism — make the standard cheaper than the drift

Seven surfaces hand-roll this today. The two-consumer rule this repository
holds modules to is met three times over, and the shape is the one it
already trusts: **the behaviour once, headless, tested in node; a renderer
per host over it.**

### 5.1 `core/library` completions (small)

- `duplicate(id, { name })` — `uniqueName` + `save` of the entry's own
  document; returns the new entry.
- Keep `rename` and `uniqueName` as they are; they were right.
- Document plainly in the README that `save` without an `id` matches by
  name — and that chrome built on the session below always passes one.

### 5.2 `core/session` — `createDocumentSession` (the real piece)

A headless state machine that *is* the contract, so no host can reinvent
the semantics:

```
createDocumentSession({ format, library, blank, describe?, draftDebounceMs? })
  → state { id, name, doc, dirty, savedAt }, subscribe()
  → new() · open(id) · save() · rename(name) · duplicate() · remove(id) · undoRemove()
  → importFile(file) · export() · shareLink() · restoreDraft() · discard()
  → guardUnload(window)  // installs/removes the beforeunload handler
  → keymap bindings        // from createKeymap, describe()-able
```

Roughly two hundred lines. Its tests pin exactly the sentences in §4.1:
*rename never forks; save writes by id; duplicate lands you in the copy
named "(copy)"; import opens a new document; delete is undoable for the
window; a dirty session guards unload.* The game-specific parts — what a
"blank" is, the one-line summary — are two callbacks.

### 5.3 Two renderers, one session

- **`@ccllc/studio` `DocumentBar`** (React): the top bar of §4.1 rule 7,
  and a `ModalFooter` with `[Cancel] [Save]`. Every studio editor replaces
  its hand-rolled header and footer with these two; the `sprite-studio` /
  `pattern-studio` dialects collapse into one.
- **A plain-DOM twin** for the import-map games (Pinball, Centipede's own
  panels) — the 2026-08-22 de-reacting entry found custom elements are the
  one bridge that works without a build step; this is the consumer it was
  waiting for. If that is too much for a first slice, the DOM twin can be
  a forty-line function that renders the same session into a container.

**2026-12-12:** as built, the modal footer is `CommitFooter`
(`packages/studio/src/Chrome.tsx`), not `ModalFooter`; the session's verbs
are in `packages/arcade/core/session.js`, where export is `exportFile()`, a
parsed file or link opens through `openDocument()` beside `importFile()`, the
draft verbs are `hasDraft`, `restoreDraft` and `discardDraft`, and there are
no keymap bindings — `DocumentBar` binds the three document chords itself.
No plain-DOM twin of the bar was built: Pinball and Centipede drew their own
bars over the session (slices 4 and 6).

### 5.4 The picker

`OpenDialog` over `library.entries()`: name · `describe(doc)` summary ·
relative saved time; per-entry Open / Rename (inline) / Duplicate / Delete
with the undo toast. Samples in a labelled group, opened as copies. One
component, every product; Pinball's card modal is the closest existing
shape and its part-count line is exactly what `describe` returns.

## 6. Slices, in order

1. **This document, and the vocabulary.** Agree §4.2; from then on any new
   button is measured against it.
2. **`core/library.duplicate` + `core/session`** with the tests in §5.2.
   No UI yet — the semantics exist and are pinned first, as always here.
3. **Studio on the session.** `DocumentBar` + `ModalFooter`; the seven
   editors lose their hand-rolled chrome; one commit verb, one placement,
   dirty state shown, `Ctrl+S`, `Cancel`/`Save`. `SfxStudio`'s private
   download goes through `core/document`. Share becomes reachable.
4. **Centipede** — the level editor and replays on the session (it is
   already id-aware); inline rename, Duplicate, undo-delete, the picker;
   the sprite/sound dialogs gain per-slot *Reset to original* naming and
   lose nothing else.
5. **Platformer and Starline** on release — their `<select>` loaders become
   the picker, their forks-by-accident become renames, `Export` means one
   thing.
6. **Pinball** — its sound designer already has the semantics; the table
   editor gains a name field and Duplicate, and `Clear` becomes `New` that
   keeps undo.

## 7. Appendix — the inventory, by surface

Line references are to the files as read on 2026-09-02.

**`@ccllc/studio`** — RasterEditor: header `CLOSE`; toolbar `NAME`, `PIXEL
SIZE` (the package's only `confirm`), `COLOR`, `PALETTE`, tools; footer
`UNDO REDO FLIP H FLIP V GRID CLEAR EXPORT IMPORT IMPORT PICTURE … SAVE
SPRITE`. ImageEditor: same shape, `SAVE IMAGE`. VectorEditor: same shape
plus shape-level `DELETE`/`DUPLICATE` (unconfirmed), `SAVE SPRITE`.
AnimationStudio and TilesetStudio: **header** `[name] Cancel Save`,
sentence case, `delete clip` unconfirmed. SfxStudio: header `SOUND` name,
`UNDO REDO WAV JSON IMPORT … ESC CLOSE`, footer `APPLY SOUND`, private
download helper. BulletPatternStudio: header `PATTERN` name, `UNDO REDO
EXPORT IMPORT … ESC CLOSE`, footer `SAVE AS PATTERN COMPONENT` + `APPLY TO
WEAPON`. Persistence: all document-in/callback-out; none touches the
library; only Escape/Undo/Redo are bound (`hooks.ts:195-210`).

**Site demos** — three fixed slots keyed by kind (`studio-demo.jsx`),
preset + "Open the designer" (`pattern-demo.jsx`, `sfx-demo.jsx`); no shelf,
no name-beside-Save anywhere on the site.

**Centipede** — level editor: `Name`, `Starts on level`; `Undo Redo Clear
Scatter`; `Save Save as New`; `Playtest Host co-op`; `Download Share link
Import`; shelf entries with `✕`; `Close` keeps a draft. Replays: `Save last
run` (auto-named, never renamable), `Import` (saves and starts playback),
`⬇`, `✕`. Sprites/sounds: `Edit Image Reset` / `▶ Edit Reset`, one override
per slot, studio name field ignored. Settings: form-scoped `Reset tuning`,
but `Import skin file…` writes immediately.

**Pinball** — stage `Undo Redo Save Clear`; Tables modal with starter
cards, saved cards (part count · time) with `Load Export Delete`
(two-click); Share modal; Sound designer with `Save` / `Save as new` /
`Delete`, dirty badge; no table name field.

**Platformer** — header `[name] New Save Open… Download Share Export Art
Import`; `Open…` navigates on change; no document delete; `window.confirm`
for level delete inside the editor; ActorStudio `Save & close` / `Cancel`
with a dirty note.

**Starline** — level bar `[LEVEL name] END LEVEL MODE NEW SAVE LOAD LEVEL…
LOAD IMPORT EXPORT SHARE`; `NEW` confirmed via in-app dialog; inspector
`SAVE AS COMPONENT` / `UPDATE COMPONENT`; autosave chip; no document
delete; `window.prompt` for component names.

Package drift compounds all of it: the games pin `@ccllc/arcade` at 2.0.14
(Starline), 2.0.2 (Platformer), 2.0.1 (Pinball).
