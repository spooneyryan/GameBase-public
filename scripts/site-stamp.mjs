// How a page of the site states a version, and what it may not state at all.
//
// scripts/build-site.mjs stamps the pages with these and refuses to build a
// page that breaks the rules. They live in a file of their own so that
// tests/site-nav.test.mjs can hold the hand-written pages to the same rules in
// `npm test`: the build is not part of the gate, and for one commit in 2026-12
// a page named a version in prose, the gate was green, and the site would not
// build. node: builtins only, like everything build-site.mjs imports -- the
// games repository runs that script with no install.

// The version the pages claim. Read from a workspace manifest because that is
// what resolve-version.mjs --apply stamps, so a CI drop says 1.3.2-dev.417 and a
// local one says 1.3.2 -- rather than whatever number was hand-typed into the
// HTML on the day it was written, which is the only way this could ever be
// wrong and the reason it is not left to a human.
//
//   data-gb-version  the build being described: the hero chip, the footers
//   data-gb-base     MAJOR.MINOR.PATCH, for the release-channel table, where
//                    stamping the full version would read "1.3.2-dev.417-dev.<build>"
export const markerRe = (attr) =>
  new RegExp("(<([a-z]+)(?:[^>]*\\s)?" + attr + "\\b[^>]*>)([^<]*)(</\\2>)", "g");

export const stampVersion = (html, attr, value) => {
  let hits = 0;
  const next = html.replace(markerRe(attr), (whole, open, tag, body, close) => {
    hits += 1;
    return open + value + close;
  });
  return { html: next, hits };
};

// Every version number on a page must live inside a marker, and this is what
// enforces it: strip the markers, and nothing that looks like a version may be
// left behind.
//
// Counting the markers instead does not work. Unwrapping ONE of the five in
// index.html still leaves four, so any "did we stamp anything" check passes and
// the page ships a number frozen on the day somebody typed it -- which is the
// exact failure this whole mechanism exists to prevent, and it would have been
// invisible. Asserting a fixed expected total is the other tempting answer and
// it is worse: it fails every time a page legitimately gains a marker, so it
// gets bumped without thought and stops meaning anything.
const VERSION_LITERAL = /\d+\.\d+\.\d+/;

export const unwrappedVersion = (html) => {
  const stripped = html
    .replace(markerRe("data-gb-version"), "")
    .replace(markerRe("data-gb-base"), "");
  return stripped.match(VERSION_LITERAL)?.[0] ?? null;
};

// The same failure in a different hat -- a number typed into a page with nothing
// keeping it honest -- and deliberately a flat refusal rather than a second
// marker, because a test count has no source this script could stamp it from.
// The version comes off a manifest already read here. A suite total comes only
// from running the suite, and this script runs in the games repository's deploy
// WITH NO INSTALL (see the head of render-docs.mjs), so teaching it to run
// `node --test` would put this repository's suite in somebody else's deploy path
// and fail their site build on a red test of ours.
//
// Stamping would also only be keeping worthless information fresh. "260 tests"
// tells a reader nothing they act on; what the sentences around it were actually
// arguing -- no DOM implementation, every module takes its dependencies as
// arguments -- is true at any total, and is exactly what was left standing when
// the numbers came out. site/skins.html is the precedent: every count in its
// prose is read off the contract at runtime rather than typed, which is the
// lesson the skin token counts taught.
//
// The shape is the only reason this is checkable at all. A bare integer is
// indistinguishable from every other number on a page, which is why there is no
// general stale-number guard here and should not be; an integer immediately
// followed by "tests" is as distinctive as MAJOR.MINOR.PATCH, and that
// narrowness is the point rather than a shortcoming.
//
// Scope is hand-written pages, not the rendered docs: renderDocs runs after the
// loop below, for the same reason the version check never sees it.
//
// What it cost while nothing enforced it -- three pages carrying three different
// totals, 223, 224 and 224, against a real 260, for long enough that the journal
// noticed the drift and left it standing.
export const TEST_COUNT = /\b\d+\s+tests\b/i;
