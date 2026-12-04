// File in, file out, for the two editors that had neither.
//
// The sprite editors were the only designers in this package with NO file I/O
// at all — no export, no import, no download. Somebody could draw a ship in the
// studio demo and have nowhere to put it, and a game embedding the editor had
// to invent transport of its own.
//
// The two designers that DID have file I/O had each invented their own, out of
// `JSON.stringify` and a synthetic anchor, with no way to tell a sprite from
// any other JSON and no refusal of a document written by a newer build. So this
// goes through `defineSpriteFormat` rather than becoming a third copy of that
// — the format is the arcade package's, and this file is only the browser half
// it cannot own: a click on an anchor and a read off an <input type=file>.

import { defineSpriteFormat, type SpriteAsset } from "@ccllc/arcade/shmup";

/**
 * One format instance for the whole package.
 *
 * Shared rather than per-editor because a format's identity tag IS the format:
 * two instances with the same tag are the same format, and making one per
 * component would only invite them to drift apart in options later.
 */
const spriteFormat = defineSpriteFormat();

/**
 * Hand the player a `.sprite.json`. Returns the filename used.
 *
 * Parsed on the way out. The runtime would do it anyway — `download` serializes
 * through `parse` so a written document is always a valid one — but the
 * declared type asks for a document rather than a bare asset, and the editors
 * hold bare assets. Doing it here rather than casting means the envelope is
 * genuinely present, not merely asserted.
 */
export function saveSprite(asset: SpriteAsset): string {
  return spriteFormat.download(spriteFormat.parse(asset), asset.name);
}

/**
 * Read a sprite file, reporting WHY a bad one was bad.
 *
 * Never throws. An import failing is an ordinary thing for a person to do — the
 * wrong file, an old file, a truncated download — and each of those deserves a
 * different sentence rather than a stack trace. `DocumentError.reason` is
 * already that distinction; this turns it into something a designer can print.
 */
export async function openSprite(
  file: File,
): Promise<{ asset: SpriteAsset | null; error: string | null }> {
  try {
    return { asset: await spriteFormat.readFile(file), error: null };
  } catch (error) {
    const reason = (error as { reason?: string })?.reason;
    return {
      asset: null,
      error:
        reason === "foreign"
          ? "that file belongs to another application"
          : reason === "future"
            ? "that sprite was made by a newer build"
            : reason === "corrupt"
              ? "that file is not valid JSON"
              : "that file is not a sprite",
    };
  }
}

/** The format itself, for a host that wants share links or its own transport. */
export { spriteFormat };
