/*
 * The HUD designer: one document, edited three ways at once.
 *
 * Everything here is packages/arcade/hud — the import below is the same
 * module a game installs, which is the point of the page: the preview
 * cannot drift from the library because it IS the library. This file owns
 * the panels, the CSS box, the export buttons and a small fake game under
 * the HUD; the module owns what a HUD is, what every readout shows, the DOM
 * and its hooks, and the rules for the author's CSS.
 *
 * The two panels are rendered from the module's own schemas
 * (HUD_STYLE_FIELDS, HUD_FIELD_FIELDS) with the imperative renderer below —
 * the no-bundler counterpart of studio's FieldsPanel over the same
 * defineFields shape. Every edit goes document → normalizeHud → view.apply,
 * so the preview never shows a state a file could not hold.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the stage stays visible, the same stance as skins.js.
 */

const ARCADE_HUD = "../../packages/arcade/hud/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";
const DRAFT_KEY = "gamebase.site.hud.draft";

const $ = (id) => document.getElementById(id);

try {
  const {
    HUD_FIELD_FIELDS, HUD_FIELD_KINDS, HUD_HOOKS, HUD_STYLE_FIELDS,
    createHudPreset, defineHudFormat, hudPresetNames, hudToCss, hudToHtml,
    mountHud, newHudField, normalizeHud, sanitizeHudCss,
  } = await import(ARCADE_HUD);
  const { createLoop } = await import(ARCADE_CORE);

  const stage = $("hud-stage");
  const canvas = $("hud-canvas");
  const overlay = $("hud-overlay");
  const status = $("hud-status");
  const verdict = $("hud-verdict");
  const cssBox = $("hud-css");
  const output = $("hud-output");
  const nameBox = $("hud-name");

  // -- reports: the module tells the page what it refused -----------------
  const said = (text, tone = "") => {
    status.textContent = text;
    status.className = tone;
  };
  const report = (name, data) => {
    if (name === "hud.css-rejected") showVerdict(data.reasons);
    else if (name === "hud.unknown-field") said(`The game sent "${data.id}", which no readout owns — reported once as hud.unknown-field.`);
    else if (name === "document.rejected") said(`Refused: ${data.reason}.`);
    else console.debug(name, data);
  };
  const format = defineHudFormat({ report });

  // -- the document ---------------------------------------------------------
  let hud = createHudPreset("Arcade");
  let selected = hud.fields[0]?.id ?? null;
  const view = mountHud(overlay, hud, { report });

  /** Every change comes through here: clamp, remount, redraw the panels that changed. */
  function commit(next, { panels = true, fields = true, css = false } = {}) {
    hud = normalizeHud(next, { report });
    view.apply(hud);
    if (fields) renderFieldList();
    if (panels) renderFieldPanel();
    if (css) cssBox.value = hud.css;
    nameBox.value = hud.name;
    markPreset();
    saveDraft();
  }

  function saveDraft() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(hud)); } catch { /* private mode */ }
  }
  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? normalizeHud(JSON.parse(raw), { report }) : null;
    } catch {
      return null;
    }
  }

  // -- presets ----------------------------------------------------------------
  const presetBar = $("hud-presets");
  const presetButtons = hudPresetNames().map((name) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hud-chip";
    button.textContent = name;
    button.addEventListener("click", () => {
      commit(createHudPreset(name), { css: true });
      selected = hud.fields[0]?.id ?? null;
      renderFieldList();
      renderFieldPanel();
      renderStylePanel();
      showVerdict([]);
      said(`${name}: ${hud.fields.length} readouts. Edit anything; the preset stays as it was.`);
    });
    presetBar.append(button);
    return { name, button };
  });
  function markPreset() {
    for (const { name, button } of presetButtons) button.setAttribute("aria-pressed", String(hud.name === name));
  }

  // -- the schema renderer ---------------------------------------------------
  // The imperative twin of studio's FieldsPanel: walk `schema.visible(doc)`,
  // one control per row by type, and hand every edit back through
  // `schema.apply` so the value stored is the value the schema would clamp.
  // `onChange(key)` receives the mutated draft; the caller commits it. A
  // range drag must not rebuild the panel under the pointer, so only the
  // readout beside the control changes during one, and a kind or enum
  // change — which can show or hide rows — rebuilds.
  function renderSchema(host, schema, target, onChange) {
    host.textContent = "";
    for (const group of schema.visible(target)) {
      const fieldset = document.createElement("fieldset");
      if (group.title) {
        const legend = document.createElement("legend");
        legend.textContent = group.title;
        fieldset.append(legend);
      }
      for (const spec of group.fields) {
        const row = document.createElement("label");
        row.className = spec.type === "boolean" ? "row check" : "row";
        const name = document.createElement("span");
        name.textContent = spec.label;
        const value = document.createElement("span");
        const current = schema.read(target, spec.key);
        let control;
        const rebuilds = spec.type === "enum" || spec.type === "boolean";
        const change = (raw) => {
          schema.apply(target, spec.key, raw);
          value.textContent = schema.format(target, spec.key);
          onChange(spec.key, rebuilds);
        };
        switch (spec.type) {
          case "boolean":
            control = document.createElement("input");
            control.type = "checkbox";
            control.checked = Boolean(current);
            control.addEventListener("change", () => change(control.checked));
            row.append(control, name);
            break;
          case "enum":
            control = document.createElement("select");
            for (const option of spec.options ?? []) {
              const item = document.createElement("option");
              item.value = option;
              item.textContent = option;
              item.selected = option === current;
              control.append(item);
            }
            control.addEventListener("change", () => change(control.value));
            row.append(name, value, control);
            break;
          case "color": {
            const hex = /^#[0-9a-f]{6}$/i.test(String(current));
            control = document.createElement("input");
            control.type = hex ? "color" : "text";
            control.value = String(current);
            control.addEventListener("input", () => change(control.value));
            row.append(name, control);
            break;
          }
          case "text":
            control = document.createElement("input");
            control.type = "text";
            control.maxLength = spec.maxLength ?? 80;
            control.value = String(current ?? "");
            control.addEventListener("input", () => change(control.value));
            row.append(name, value, control);
            break;
          default:
            control = document.createElement("input");
            control.type = "range";
            control.min = String(spec.min ?? 0);
            control.max = String(spec.max ?? 1);
            control.step = String(spec.step ?? (spec.type === "integer" ? 1 : 0.01));
            control.value = String(current ?? spec.min ?? 0);
            control.addEventListener("input", () => change(control.value));
            row.append(name, value, control);
            value.textContent = schema.format(target, spec.key);
        }
        fieldset.append(row);
        if (spec.help) {
          const help = document.createElement("p");
          help.className = "help";
          help.textContent = spec.help;
          fieldset.append(help);
        }
      }
      host.append(fieldset);
    }
  }

  // -- the readout list and its panel ----------------------------------------
  const fieldList = $("hud-fields");
  function renderFieldList() {
    fieldList.textContent = "";
    if (!hud.fields.some((field) => field.id === selected)) selected = hud.fields[0]?.id ?? null;
    for (const field of hud.fields) {
      const item = document.createElement("li");
      item.setAttribute("aria-selected", String(field.id === selected));
      const id = document.createElement("b");
      id.textContent = field.id;
      const kind = document.createElement("span");
      kind.textContent = field.kind;
      const slot = document.createElement("span");
      slot.textContent = field.slot;
      item.append(id, kind, slot);
      item.addEventListener("click", () => {
        selected = field.id;
        renderFieldList();
        renderFieldPanel();
      });
      fieldList.append(item);
    }
  }

  const fieldPanel = $("hud-field-panel");
  function renderFieldPanel() {
    const index = hud.fields.findIndex((field) => field.id === selected);
    if (index === -1) {
      fieldPanel.textContent = "";
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No readouts. Add one above.";
      fieldPanel.append(empty);
      return;
    }
    // A draft of the one field; the schema mutates it, commit re-normalizes.
    const draft = structuredClone(hud.fields[index]);
    renderSchema(fieldPanel, HUD_FIELD_FIELDS, draft, (key, rebuilds) => {
      const fields = hud.fields.slice();
      fields[index] = draft;
      commit({ ...hud, fields }, { panels: rebuilds, fields: key === "slot" || key === "kind" });
      if (rebuilds) draft.kind = hud.fields[index].kind;
    });
  }

  const addKind = $("hud-add-kind");
  for (const kind of HUD_FIELD_KINDS) {
    const option = document.createElement("option");
    option.value = kind;
    option.textContent = kind;
    addKind.append(option);
  }
  $("hud-add").addEventListener("click", () => {
    const field = newHudField(hud, addKind.value);
    selected = field.id;
    commit({ ...hud, fields: [...hud.fields, field] });
    said(`Added "${field.id}". It shows the zero state until the game sends a value under that id.`);
  });
  $("hud-remove").addEventListener("click", () => {
    if (!selected) return;
    const gone = selected;
    commit({ ...hud, fields: hud.fields.filter((field) => field.id !== selected) });
    said(`Removed "${gone}".`);
  });
  const move = (delta) => {
    const index = hud.fields.findIndex((field) => field.id === selected);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= hud.fields.length) return;
    const fields = hud.fields.slice();
    [fields[index], fields[target]] = [fields[target], fields[index]];
    commit({ ...hud, fields }, { panels: false });
  };
  $("hud-up").addEventListener("click", () => move(-1));
  $("hud-down").addEventListener("click", () => move(1));

  // -- the style panel ----------------------------------------------------------
  const stylePanel = $("hud-style-panel");
  function renderStylePanel() {
    const draft = structuredClone(hud);
    renderSchema(stylePanel, HUD_STYLE_FIELDS, draft, () => {
      commit({ ...hud, style: draft.style }, { panels: false, fields: false });
    });
  }

  // -- the CSS box ----------------------------------------------------------------
  function showVerdict(reasons) {
    if (!reasons.length) {
      verdict.textContent = cssBox.value.trim() ? "Applied. This sheet is the third layer, after the base rules and the tokens." : "";
      verdict.className = "verdict good";
      return;
    }
    verdict.textContent = `Refused, so the HUD keeps its last good sheet: ${reasons.join("; ")}.`;
    verdict.className = "verdict bad";
  }
  let cssTimer = 0;
  cssBox.addEventListener("input", () => {
    clearTimeout(cssTimer);
    cssTimer = setTimeout(() => {
      const checked = sanitizeHudCss(cssBox.value);
      showVerdict(checked.rejected);
      if (!checked.rejected.length) commit({ ...hud, css: checked.css }, { panels: false, fields: false });
    }, 220);
  });

  // -- the hooks table, from the module's own list -------------------------------
  const hooks = $("hud-hooks");
  for (const hook of HUD_HOOKS) {
    const row = document.createElement("tr");
    for (const text of [hook.hook, hook.is, hook.what]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    hooks.append(row);
  }

  // -- name, export, import, share, show ------------------------------------------
  nameBox.addEventListener("change", () => commit({ ...hud, name: nameBox.value }, { panels: false, fields: false }));
  $("hud-export").addEventListener("click", () => {
    said(`Saved ${format.download(hud, hud.name)}.`);
  });
  const fileBox = $("hud-file");
  $("hud-import").addEventListener("click", () => fileBox.click());
  fileBox.addEventListener("change", async () => {
    const file = fileBox.files?.[0];
    fileBox.value = "";
    if (!file) return;
    try {
      const opened = await format.readFile(file);
      commit(opened, { css: true });
      renderStylePanel();
      said(`Opened ${file.name}: ${hud.fields.length} readouts.`);
    } catch (error) {
      said(error.message, "bad");
    }
  });
  $("hud-share").addEventListener("click", async () => {
    try {
      const link = format.shareLink(hud);
      await navigator.clipboard.writeText(link);
      said(`Copied a ${link.length}-character link. Open it and the HUD comes back exactly.`);
    } catch (error) {
      said(error.message, "bad");
    }
  });
  const show = (text) => {
    output.textContent = text;
    output.hidden = false;
  };
  $("hud-copy-css").addEventListener("click", () => show(hudToCss(hud)));
  $("hud-copy-html").addEventListener("click", () => show(hudToHtml(hud, feed())));

  // -- the fake game under the HUD ------------------------------------------------
  // What a real game exposes after each step. Every id any preset uses is
  // here so switching presets always finds its values; a real game sends
  // only what its own document has.
  const game = {};
  const resetGame = () => Object.assign(game, {
    score: 0, hiscore: game.hiscore ?? 0, wave: 1, lives: 3, health: 100, ammo: 8, time: 0, bonus: 0,
    message: "READY", messageFor: 2, flash: 0, shipY: 0.5, nextEvent: 3,
  });
  resetGame();
  const hitShip = () => { game.health = Math.max(0, game.health - 20); game.flash = 0.25; if (game.ammo > 0) game.ammo -= 1; if (game.health === 0) loseLife(); };
  const loseLife = () => { game.lives = Math.max(0, game.lives - 1); game.health = 100; game.message = game.lives ? "OUCH" : "GAME OVER"; game.messageFor = 1.6; if (!game.lives) game.nextEvent = 1e9; };
  const nextWave = () => { game.wave += 1; game.bonus += 500; game.ammo = 8; game.message = `WAVE ${game.wave}`; game.messageFor = 2; };
  const bonus = () => { game.bonus += 250; game.score += 1000; game.message = "BONUS"; game.messageFor = 1; };
  $("hud-ev-score").addEventListener("click", () => { game.score += 250; });
  $("hud-ev-hit").addEventListener("click", hitShip);
  $("hud-ev-life").addEventListener("click", loseLife);
  $("hud-ev-wave").addEventListener("click", nextWave);
  $("hud-ev-bonus").addEventListener("click", bonus);
  $("hud-ev-reset").addEventListener("click", () => { resetGame(); said("Reset."); });
  const auto = $("hud-auto");

  const all = () => ({
    score: Math.round(game.score), hiscore: Math.round(game.hiscore), wave: game.wave, lives: game.lives,
    health: [game.health, 100], ammo: game.ammo, time: game.time, bonus: game.bonus,
    ball: game.lives, multiplier: game.wave, coins: Math.floor(game.score / 100) % 100,
    hearts: game.lives, world: `WORLD ${game.wave}-1`, objective: "Reach the gate",
    message: game.messageFor > 0 ? game.message : "",
  });
  /** Only the ids this document has, so the demo never trips the unknown-field report by itself. */
  const feed = () => {
    const values = all();
    return Object.fromEntries(hud.fields.filter((field) => field.id in values).map((field) => [field.id, values[field.id]]));
  };

  const WIDE = canvas.width;
  const TALL = canvas.height;
  const brush = canvas.getContext("2d");
  const stars = Array.from({ length: 90 }, (_, index) => ({
    x: (index * 137) % WIDE, y: (index * 89) % TALL, z: 1 + (index % 3),
  }));
  let sequence = 0;

  createLoop({
    update(dt) {
      if (!game.lives) return;
      game.time += dt;
      // A float, because a 1/120 s step times 45 rounds to nothing; the feed rounds.
      game.score += dt * 45;
      game.hiscore = Math.max(game.hiscore, game.score);
      game.messageFor = Math.max(0, game.messageFor - dt);
      game.flash = Math.max(0, game.flash - dt);
      game.shipY = 0.5 + Math.sin(game.time * 1.4) * 0.3;
      for (const star of stars) {
        star.x -= dt * 60 * star.z;
        if (star.x < 0) star.x += WIDE;
      }
      if (auto.checked) {
        game.nextEvent -= dt;
        if (game.nextEvent <= 0) {
          sequence += 1;
          if (sequence % 5 === 0) nextWave();
          else if (sequence % 3 === 0) bonus();
          else hitShip();
          game.nextEvent = 2.5 + (sequence % 4);
        }
      }
    },
    render() {
      const ground = getComputedStyle(stage).backgroundColor;
      brush.fillStyle = game.flash > 0 ? "#3a1020" : ground;
      brush.fillRect(0, 0, WIDE, TALL);
      brush.fillStyle = "rgba(200, 210, 230, 0.8)";
      for (const star of stars) brush.fillRect(star.x, star.y, star.z, star.z);
      const y = game.shipY * TALL;
      brush.fillStyle = "#ffd166";
      brush.beginPath();
      brush.moveTo(90, y - 16);
      brush.lineTo(150, y);
      brush.lineTo(90, y + 16);
      brush.closePath();
      brush.fill();
      brush.fillStyle = "rgba(255, 120, 60, 0.9)";
      brush.fillRect(70 - (game.time * 300 % 12), y - 4, 16, 8);
      view.update(feed());
    },
  }).start();

  // -- start: a shared link, then a draft, then the first preset -----------------
  const shared = format.readShareFromLocation();
  if (shared.document) {
    commit(shared.document, { css: true });
    said("Opened the HUD from the link.");
  } else if (shared.error) {
    said(shared.error, "bad");
  } else {
    const draft = loadDraft();
    if (draft) {
      commit(draft, { css: true });
      said("Restored your draft from last time. Pick a preset to start over.");
    } else {
      commit(hud, { css: true });
      said("Arcade: five readouts. Edit anything, then export it or copy a link.");
    }
  }
  selected = hud.fields[0]?.id ?? null;
  renderFieldList();
  renderFieldPanel();
  renderStylePanel();
} catch (error) {
  console.warn("HUD designer: not loaded", error);
}
