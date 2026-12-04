// Which of this package's files a deployment actually needs, and where they go.
//
// Two build scripts stage this library — the repository's stage-site.mjs and
// Pinball's own build-static.mjs — and they must agree, or a game works on the
// arcade site and 404s in the desktop build. One definition, imported by both.

/** The path every game's import map resolves against, from the served root. */
export const ARCADE_PUBLIC_PATH = "/shared/arcade/";

/**
 * `cp` filter: runtime only. Tests and type declarations are a third of the
 * package's bytes and no browser reads them.
 */
export function runtimeOnly(source) {
  if (/[\\/](tests|node_modules)[\\/]?$/.test(source)) return false;
  return !source.endsWith(".d.ts") &&
    !source.endsWith("tsconfig.json") &&
    !source.endsWith("deploy.mjs");
}
