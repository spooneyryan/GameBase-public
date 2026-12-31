// Every component module, imported. That is the whole test, and it is here
// because the suite beside it did not do this: `logic` and `render` import the
// pure helpers only, so no test had ever evaluated a component module, and a
// SfxStudio.js whose top level read an identifier it never imported passed the
// entire suite on its way to the published dist and the site's bundled demo.
//
// An import is enough to catch that class. A module-scope ReferenceError --
// which is what an absent import compiles to -- throws during evaluation,
// before any React is involved, so this needs no DOM, no renderer and no
// fixture. What it deliberately does not do is render anything: that would
// need jsdom, and the failure it would add coverage for is not the failure
// that has actually happened here twice.
import test from "node:test";
import assert from "node:assert/strict";

const MODULES = [
  ["index", ["SpriteStudio", "BulletPatternStudio", "SfxStudio", "RasterEditor", "ImageEditor", "VectorEditor", "AnimationStudio", "TilesetStudio", "HitboxEditor", "drawHitbox", "rasterizeHitMask", "DocumentBar", "OpenDialog"]],
  ["BurstStudio", ["BurstStudio"]],
  ["SpriteStudio", ["SpriteStudio"]],
  ["RasterEditor", ["RasterEditor"]],
  ["ImageEditor", ["ImageEditor"]],
  ["HitboxEditor", ["HitboxEditor"]],
  ["hitbox", ["drawHitbox", "rasterizeHitMask"]],
  ["image", ["decodePicture", "paintDisc", "strokeDisc", "fillRegion", "cropRgba", "createPixelHistory", "fitWithin", "hasTransparency", "imageAsset", "pictureToPixels", "pictureToAnimation", "rotateRgba", "blankImageAsset"]],
  ["VectorEditor", ["VectorEditor"]],
  ["BulletPatternStudio", ["BulletPatternStudio"]],
  ["SfxStudio", ["SfxStudio"]],
  ["AnimationStudio", ["AnimationStudio"]],
  ["TilesetStudio", ["TilesetStudio"]],
  ["controls", ["Field", "FontScaleControl", "MenuButton", "RangeControl", "Toggle"]],
  ["beats", ["addBeat", "beatFits", "beatGroups", "beatSong", "beatSteps", "drumKind", "findBeat"]],
  ["fontscale", ["readStudioFontScale", "writeStudioFontScale", "clampStudioFontScale"]],
  ["render", ["drawChecker", "drawVectorShape", "rasterAssetCanvas", "drawSpriteAsset", "drawClipFrame", "drawAnimationState"]],
  ["hooks", ["useHistory", "useKeymap", "useStudioFontScale", "editorBindings", "singleChangedPath"]],
  ["Chrome", ["CommitFooter", "NameField", "titleCase", "useDirty", "useDirtyGuard", "useUnloadGuard"]],
  ["sprite-io", ["saveSprite", "openSprite"]],
  ["Fields", ["FieldControl", "FieldsPanel"]],
  ["DocumentChrome", ["DocumentBar", "OpenDialog", "useDocumentSession"]],
  ["document-ui", ["barVerbs", "leaveIntent", "pickerRows", "relativeTime", "saveButton", "saveIntent"]],
  ["Shell", ["Shell", "Workspace", "RailSections", "RailSection", "RailControls", "HelpSheet", "SettingsSheet", "useShellSettings", "useShellKeymap", "useNotice"]],
  ["shell-layout", ["fitRails", "railWidth"]],
  ["Launcher", ["Launcher"]],
];

for (const [name, exported] of MODULES) {
  test(`dist/${name}.js evaluates and exports what it claims`, async () => {
    const module = await import(`../dist/${name}.js`);
    for (const symbol of exported) {
      assert.equal(
        typeof module[symbol],
        "function",
        `${name}.js should export ${symbol} as a function`,
      );
    }
  });
}
