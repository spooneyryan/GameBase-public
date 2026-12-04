/* The skin picker in the top bar.
 *
 * It is not a mock-up of the skin system and it does not carry a copy of the
 * palettes: it imports `builtInSkins` and `applySkin` out of the package this
 * site documents, and `applySkin` writes the `--game-*` custom properties that
 * site.css reads for every colour it draws. Switching skins here is exactly
 * what a game does.
 *
 * That import needs a real module resolution, so this file only works when the
 * site is SERVED (`npm run site`). Opened off the disk, the import fails, the
 * catch swallows it, and the page keeps the workshop palette baked into the
 * stylesheet -- which is the same skin the picker would have started on.
 */

// Served from the repository root this reaches the package itself, which is the
// point: no copy of the palettes lives in this directory. A DEPLOYED drop has no
// packages/ above it, so scripts/build-site.mjs rewrites this one string to the
// library it stages beside the site and fails the build if it cannot find it.
// Keep it a plain single-line literal or that rewrite stops matching.
const ARCADE_SKIN = "../../packages/arcade/skin/index.js";
const STORE = "gamebase.site.skin";
// Companion to STORE, read by the inline script in each page's <head>. It holds
// the RESOLVED custom properties of the chosen skin -- a cache of what the
// package produced last time, never a palette authored here. Without it, this
// module is a deferred import and cannot possibly run before first paint, so
// anyone who had chosen `paper` watched the page render near-black and then flip
// to cream on every navigation.
const CSS_STORE = "gamebase.site.skin.css";

try {
  const { builtInSkins, findSkin, tokenToCssVariable, useSkin } = await import(ARCADE_SKIN);

  const slot = document.getElementById("skin-picker");
  if (slot) {
    const select = document.createElement("select");
    select.id = "skin-select";
    select.setAttribute("aria-label", "Site skin");
    for (const skin of builtInSkins) {
      const option = document.createElement("option");
      option.value = skin.id;
      option.textContent = skin.name;
      option.title = skin.description;
      select.append(option);
    }

    const root = document.documentElement;

    const apply = (id) => {
      // Suppress transitions for the duration of the swap. Chrome strands a
      // transitioned property on its old value when what changed underneath it
      // was a custom property, so the buttons would keep the previous skin's
      // fill. See the .skin-swapping rule in site.css.
      root.classList.add("skin-swapping");

      // useSkin also moves the browser tab colour, which is the whole point of
      // it being one call rather than three.
      const skin = findSkin(id);
      useSkin(skin);
      select.value = id;

      // Leave the resolved properties where a blocking script can replay them
      // before the next page paints. Derived from the package every time, so it
      // cannot drift from it: if a palette changes upstream, the first load
      // after that replays the stale cache for one frame and this overwrites it.
      try {
        const cached = {};
        for (const [name, value] of Object.entries(skin.tokens)) {
          cached[tokenToCssVariable(name)] = value;
        }
        localStorage.setItem(CSS_STORE, JSON.stringify(cached));
      } catch { /* private mode; the flash is the lesser problem */ }

      // Commit the new values before the guard comes off, or removing the class
      // and changing the palette land in the same recalculation and the
      // suppression never happened.
      void getComputedStyle(root).backgroundColor;
      requestAnimationFrame(() => root.classList.remove("skin-swapping"));
    };

    let saved = null;
    try { saved = localStorage.getItem(STORE); } catch { /* private mode; not worth a word */ }
    apply(saved && builtInSkins.some((s) => s.id === saved) ? saved : builtInSkins[0].id);

    select.addEventListener("change", () => {
      apply(select.value);
      try { localStorage.setItem(STORE, select.value); } catch { /* as above */ }
    });

    const label = document.createElement("span");
    label.className = "skinpick-label";
    label.textContent = "skin";

    slot.className = "skinpick";
    slot.append(label, select);
  }
} catch {
  // Served from the file system, or the package is not where it should be.
  // Either way the stylesheet already holds a complete skin.
}
