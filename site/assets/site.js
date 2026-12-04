/* Presentation only: syntax colour, heading anchors, copy buttons, and which
 * section of the sidebar you are in. A classic script with no imports, so it
 * works when the site is opened straight off the disk as well as served.
 *
 * The skin picker is deliberately NOT here. It calls the real `applySkin` from
 * @ccllc/arcade, which means an ES module import, which means a server -- so it
 * lives in skins.js and is allowed to be absent.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- colour --

  var TS_KW = [
    "import", "export", "default", "from", "const", "let", "var", "function",
    "return", "if", "else", "for", "while", "do", "switch", "case", "break",
    "continue", "new", "delete", "typeof", "instanceof", "class", "interface",
    "type", "enum", "extends", "implements", "readonly", "declare", "abstract",
    "async", "await", "yield", "try", "catch", "finally", "throw", "of", "as",
    "satisfies", "null", "undefined", "true", "false", "void", "never",
    "unknown", "any", "string", "number", "boolean", "this", "super", "static",
    "public", "private", "protected",
  ].join("|");

  var CS_KW = [
    "using", "namespace", "public", "private", "protected", "internal",
    "static", "readonly", "const", "sealed", "class", "struct", "record",
    "interface", "enum", "var", "new", "return", "if", "else", "for", "foreach",
    "while", "switch", "case", "break", "continue", "try", "catch", "finally",
    "throw", "lock", "async", "await", "is", "as", "null", "true", "false",
    "void", "int", "long", "string", "bool", "double", "byte", "Task", "out",
    "ref", "in", "do", "default", "this", "base", "nameof", "typeof",
  ].join("|");

  var LANGS = {
    ts: { kw: TS_KW, slash: true, calls: true },
    js: { kw: TS_KW, slash: true, calls: true },
    csharp: { kw: CS_KW, slash: true, calls: true },
    json: { kw: "true|false|null" },
    // No `//` comments in a shell block on purpose: half the commands here
    // carry a URL, and a comment rule would swallow the rest of the line.
    bash: { hash: true, flags: true },
  };

  function esc(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function build(conf) {
    var parts = [];
    var kinds = [];
    if (conf.slash) { parts.push("(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)"); kinds.push("comment"); }
    if (conf.hash) { parts.push("(#[^\\n]*)"); kinds.push("comment"); }
    parts.push("(`(?:\\\\[\\s\\S]|[^`\\\\])*`|'(?:\\\\.|[^'\\\\\\n])*'|\"(?:\\\\.|[^\"\\\\\\n])*\")");
    kinds.push("string");
    parts.push("\\b(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?)\\b");
    kinds.push("number");
    if (conf.kw) { parts.push("\\b(" + conf.kw + ")\\b"); kinds.push("keyword"); }
    if (conf.flags) { parts.push("(?:^|\\s)(--?[A-Za-z][\\w-]*)"); kinds.push("call"); }
    if (conf.calls) { parts.push("\\b([A-Za-z_$][\\w$]*)(?=\\s*\\()"); kinds.push("call"); }
    return { re: new RegExp(parts.join("|"), "g"), kinds: kinds };
  }

  function paint(text, spec) {
    var count = spec.kinds.length;
    return esc(text).replace(spec.re, function () {
      var whole = arguments[0];
      for (var i = 0; i < count; i++) {
        var body = arguments[i + 1];
        if (body === undefined) continue;
        // The flag rule eats a leading space; hand it back unwrapped.
        var lead = whole.slice(0, whole.length - body.length);
        return lead + '<span class="tok-' + spec.kinds[i] + '">' + body + "</span>";
      }
      return whole;
    });
  }

  var built = {};
  Array.prototype.forEach.call(document.querySelectorAll("pre > code"), function (el) {
    var match = /(?:^|\s)lang-([a-z]+)/.exec(el.className || "");
    if (!match) return;
    var conf = LANGS[match[1]];
    if (!conf) return;
    built[match[1]] = built[match[1]] || build(conf);
    el.innerHTML = paint(el.textContent, built[match[1]]);
  });

  // --------------------------------------------------------------- anchors --

  function addAnchor(h, id) {
    var a = document.createElement("a");
    a.className = "anchor";
    a.href = "#" + id;
    a.textContent = "#";
    a.setAttribute("aria-label", "Link to this section");
    h.appendChild(a);
  }

  // A rendered guide puts the id on the heading itself.
  Array.prototype.forEach.call(document.querySelectorAll("article h2[id], article h3[id], article h4[id]"), function (h) {
    addAnchor(h, h.id);
  });

  // A hand-written page puts it on the <section> the heading opens, which is
  // what that page's sidebar links to -- so the heading's link points there.
  // Without this half the anchors worked on the guides and on none of the
  // pages written by hand, where no heading has an id at all. The heading has
  // to be this section's own: the first one inside a nested section belongs
  // to that section and gets its link from it.
  Array.prototype.forEach.call(document.querySelectorAll("article section[id]"), function (section) {
    var h = section.querySelector("h2, h3, h4");
    if (!h || h.id || h.closest("section[id]") !== section || h.querySelector(".anchor")) return;
    addAnchor(h, section.id);
  });

  // ------------------------------------------------------------------ copy --

  if (navigator.clipboard) {
    Array.prototype.forEach.call(document.querySelectorAll("pre"), function (pre) {
      // No <code>, no button. Every <pre> on the site has one today, and a
      // button that assumed so would throw on click for the first <pre> that
      // does not -- ASCII art, a log excerpt, a diff -- with the throw landing
      // before either branch of the promise, so the button would sit there
      // still reading "copy" having copied nothing.
      var code = pre.querySelector("code");
      if (!code) return;

      // The button goes on a wrapper rather than inside the <pre>, which is the
      // element that scrolls: a child of a scrolling box scrolls away with the
      // long line it is meant to help you copy.
      var shell = document.createElement("div");
      shell.className = "codeblock";
      pre.parentNode.insertBefore(shell, pre);
      shell.appendChild(pre);

      var button = document.createElement("button");
      button.type = "button";
      button.className = "copy";
      button.textContent = "copy";
      button.addEventListener("click", function () {
        navigator.clipboard.writeText(code.textContent).then(function () {
          button.textContent = "copied";
          setTimeout(function () { button.textContent = "copy"; }, 1400);
        }, function () {
          button.textContent = "failed";
        });
      });
      shell.appendChild(button);
    });
  }

  // ------------------------------------------------------------- where am I --

  var links = document.querySelectorAll(".toc a[href^='#']");
  if (links.length && window.IntersectionObserver) {
    var byId = {};
    var targets = [];
    Array.prototype.forEach.call(links, function (a) {
      var target = document.getElementById(a.getAttribute("href").slice(1));
      if (!target) return;
      byId[target.id] = a;
      targets.push(target);
    });

    var seen = [];
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var id = entry.target.id;
        var at = seen.indexOf(id);
        if (entry.isIntersecting && at === -1) seen.push(id);
        if (!entry.isIntersecting && at !== -1) seen.splice(at, 1);
      });
      if (!seen.length) return;
      var first = targets.filter(function (t) { return seen.indexOf(t.id) !== -1; })[0];
      Array.prototype.forEach.call(links, function (a) { a.classList.remove("on"); });
      if (first && byId[first.id]) byId[first.id].classList.add("on");
    }, { rootMargin: "-80px 0px -65% 0px" });

    targets.forEach(function (t) { observer.observe(t); });
  }
})();

// The Live-demos dropdown in the top bar. A <details> works with no script
// at all; this only adds the manners a native one lacks: close when a click
// lands elsewhere, when a menu link is followed, or on Escape.
(function () {
  function menus() { return document.querySelectorAll(".topbar .nav-menu[open]"); }
  document.addEventListener("click", function (event) {
    Array.prototype.forEach.call(menus(), function (menu) {
      if (!menu.contains(event.target) || event.target.closest("a")) menu.removeAttribute("open");
    });
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    Array.prototype.forEach.call(menus(), function (menu) { menu.removeAttribute("open"); });
  });
})();
