// React authoring surfaces over document formats that @ccllc/arcade owns:
// sprite editors over SpriteAsset, the bullet-pattern designer over
// BulletPatternDefinition (both from /shmup), and the sound-effect designer
// over SfxDefinition (from /sfx). The document types are re-exported here
// for the same reason the Starline original re-exported them: the editor is
// the obvious place to import them from, even though it is not where they
// live.
export type {
  AssetPoint,
  BulletPatternDefinition,
  BulletPatternRuntime,
  ImageSpriteAsset,
  PatternProjectile,
  RasterSpriteAsset,
  SpriteAsset,
  VectorShape,
  VectorSpriteAsset,
} from "@ccllc/arcade/shmup";
export type { SfxDefinition } from "@ccllc/arcade/sfx";
export type { SongDefinition, ToneDefinition } from "@ccllc/arcade/song";
export type { TileDef, TilesetDef } from "@ccllc/arcade/runnjump";
export type { AnimationClip, AnimationSet } from "@ccllc/arcade/sprite";

export { SpriteStudio } from "./SpriteStudio.js";
export { BulletPatternStudio } from "./BulletPatternStudio.js";
export { SfxStudio } from "./SfxStudio.js";
export { MusicStudio } from "./MusicStudio.js";
export type { MusicStudioProps } from "./MusicStudio.js";
export { AnimationStudio } from "./AnimationStudio.js";
export type { AnimationStudioProps } from "./AnimationStudio.js";
export { TilesetStudio } from "./TilesetStudio.js";
export type { TilesetStudioProps } from "./TilesetStudio.js";
export { ImageEditor } from "./ImageEditor.js";
export { RasterEditor } from "./RasterEditor.js";
export { VectorEditor } from "./VectorEditor.js";
export { HitboxEditor } from "./HitboxEditor.js";
export type { HitboxEditorProps } from "./HitboxEditor.js";
export { drawHitbox, rasterizeHitMask } from "./hitbox.js";
export type { DrawHitboxStyle, PaintSprite } from "./hitbox.js";
export type { StudioProps } from "./types.js";
export { makeId } from "./types.js";
/**
 * @deprecated Superseded by useHistory, which is backed by @ccllc/arcade's
 * createHistory and coalesces a continuous gesture into one undo step. Kept
 * because it is a published export and removing one is a major bump; nothing
 * in this package uses it any more.
 */
export { appendHistory } from "./history.js";
export { useHistory, useKeymap, useStudioFontScale, editorBindings, singleChangedPath } from "./hooks.js";
// The one chrome every editor wears — docs/EDITOR-UX.md. A host building its
// own designer over a studio document gets the same name field, footer and
// dirty rules from here.
export { CommitFooter, NameField, titleCase, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
export type { CommitFooterProps, NameFieldProps } from "./Chrome.js";
export type { HistoryHandle } from "./hooks.js";
// For a host page that wants its own chrome to follow the TEXT picker's
// per-browser choice: read the preference, multiply your own sizes by it.
export { readStudioFontScale } from "./fontscale.js";
export { saveSprite, openSprite, spriteFormat } from "./sprite-io.js";
export { FieldControl, FieldsPanel } from "./Fields.js";
export type { FieldControlProps, FieldsPanelProps } from "./Fields.js";
export { floodFill, flipPixels } from "./raster.js";
// The full-resolution half. The pure functions are separable on purpose:
// a host that only wants to turn a dropped PNG into a sprite needs
// `decodePicture` and `pictureToPixels` and no React at all.
export {
  IMPORT_MAX_SIDE,
  PNG_BUDGET,
  blankImageAsset,
  createPixelHistory,
  cropRgba,
  decodePicture,
  fillRegion,
  fitWithin,
  hasTransparency,
  imageAsset,
  imageAssetPixels,
  paintDisc,
  pictureToAnimation,
  pictureToPixels,
  pictureToRaster,
  rgbaToDataUrl,
  mirrorRgba, rotateRgba,
  strokeDisc,
} from "./image.js";
export type { Picture, PixelHistory } from "./image.js";
export { shapeBoundsHit } from "./vector.js";
export { summarizeWaveform } from "./waveform.js";
export type { WaveformColumn } from "./waveform.js";

export { BurstStudio } from "./BurstStudio.js";
export type { BurstStudioProps } from "./BurstStudio.js";

// The document bar and the picker over @ccllc/arcade/core's
// createDocumentSession — docs/EDITOR-UX.md §5.3 and §5.4. A full-page editor
// with a shelf wears the bar; the wording and the questions are
// document-ui's, testable without React.
export { DocumentBar, OpenDialog, useDocumentSession } from "./DocumentChrome.js";
export type { DocumentBarProps, OpenDialogProps, ShelfCommit } from "./DocumentChrome.js";
export { barVerbs, leaveIntent, pickerRows, relativeTime, saveButton, saveIntent } from "./document-ui.js";
export type { ChromeState, PickerRow, PickerSample } from "./document-ui.js";

// The construction-set shell, drawn once over @ccllc/arcade/editor's key
// table and preferences schema — docs/SHELL.md. A set wears Shell with a
// DocumentBar in it, lays its rails and stage out in Workspace, and gets the
// help and settings sheets for the two buttons every set has.
export {
  HelpSheet,
  RailControls,
  RailSection,
  RailSections,
  SettingsSheet,
  Shell,
  Workspace,
  useNotice,
  useShellKeymap,
  useShellSettings,
} from "./Shell.js";
export type { HelpSheetProps, RailSectionProps, SettingsSheetProps, ShellHome, ShellProps, ShellScreens, ShellSettingsOptions, ShortcutGroup, WorkspaceProps } from "./Shell.js";
export { SHELL_STAGE_MIN, fitRails, railWidth } from "./shell-layout.js";
export type { RailFit } from "./shell-layout.js";
export { Launcher } from "./Launcher.js";
export type { ConstructionSetEntry, LauncherProps } from "./Launcher.js";

// The music designer's editing, without the designer: the grid, the piano
// roll's geometry, the typing keys as a piano, and every change to a song as
// a function over a draft. A host building its own sequencer over a
// @ccllc/arcade/song document starts from these.
export {
  DRUM_INSTRUMENTS,
  MUSIC_GRIDS,
  MUSIC_INSTRUMENTS,
  MUSIC_KEY_NAMES,
  MUSIC_PANELS,
  MUSIC_KEY_SEMITONES,
  MUSIC_SCALES,
  MUSIC_SCALE_KEYS,
  ROLL_ROWS,
  addClip,
  addTrack,
  appendClip,
  clipAtTick,
  clipBars,
  clipFits,
  clipSpan,
  copyNotes,
  countInBeats,
  dragPatternBeats,
  duplicateClip,
  duplicateTrack,
  firstFreeBar,
  fitToScale,
  floorToGrid,
  followScroll,
  formatBeats,
  formatPosition,
  guessKey,
  inScale,
  isDrumTone,
  isInstrument,
  keyPitch,
  moveClip,
  moveNotes,
  moveNotesInScale,
  musicScale,
  noteAt,
  noteKey,
  notesInRect,
  notesSpan,
  panelForKey,
  pasteNotes,
  patternCentrePitch,
  patternUses,
  prunePatterns,
  putNote,
  quantizePattern,
  recordedNote,
  removeClip,
  removeNotes,
  removeTrack,
  resizeNotes,
  rollNotePart,
  rollNoteRect,
  rollPitchAt,
  rollScrollFor,
  rollTickAt,
  roundToGrid,
  scaleDegrees,
  scaleKeyPitch,
  scaleName,
  scaleStep,
  setNoteVelocity,
  maxPatternBeats,
  setPatternBeats,
  setStep,
  setTrackInstrument,
  snapToScale,
  soloSong,
  songSection,
  stepPitch,
  stepRow,
  toneUses,
  trackName,
  unlinkClip,
  unlinkTone,
} from "./music.js";
export type { MusicGrid, MusicPanel, MusicScale, MusicScaleKind, NoteCopy, RollView } from "./music.js";
export { DRUM_KINDS, MUSIC_BEATS, addBeat, beatFits, beatGroups, beatSong, beatSteps, drumKind, findBeat } from "./beats.js";
export type { BeatPlaced, DrumKind, MusicBeat } from "./beats.js";
