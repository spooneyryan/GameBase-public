/**
 * Where the npm packages are, read from the root manifest.
 *
 * Four scripts need this list and every one of them used to hardcode
 * `packages/coop/package.json`, which was correct for exactly as long as there
 * was one npm package. Adding a second broke the release without failing
 * anything first: `version:set` bumped coop and not arcade, `pack` then wrote
 * ccllc-arcade-1.2.0.tgz for a release calling itself 1.2.1, and the publish
 * stopped on a missing tarball -- after the other package was already on the
 * feed and its version spent.
 *
 * So: one list, derived from `workspaces`, and adding a package cannot be
 * something three scripts have to be told about separately.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Every workspace, as `{ location, manifest, name, version, private }`.
 * Handles a plain path and a trailing `/*`, which is every form this
 * repository's workspaces field will take.
 */
export const readWorkspaces = (root) => {
  const rootPkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  const locations = []
  for (const entry of rootPkg.workspaces ?? []) {
    if (entry.endsWith('/*')) {
      const parent = entry.slice(0, -2)
      for (const child of readdirSync(resolve(root, parent), { withFileTypes: true })) {
        if (child.isDirectory() && existsSync(resolve(root, parent, child.name, 'package.json'))) {
          locations.push(`${parent}/${child.name}`)
        }
      }
    } else {
      locations.push(entry)
    }
  }
  return locations.map((location) => {
    const manifest = `${location}/package.json`
    const pkg = JSON.parse(readFileSync(resolve(root, manifest), 'utf8'))
    return { location, manifest, name: pkg.name, version: pkg.version, private: pkg.private === true }
  })
}
