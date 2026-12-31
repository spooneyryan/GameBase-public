// A song as a document: parse, migrate, download, share.
//
// `core/document` owns the envelope and the transport; `normalizeSong` owns
// the clamping — the pairing `sfx/document` makes for a sound. A song is the
// largest document in this package that is still plain numbers: a few
// kilobytes for a tune, a few hundred for an imported MIDI file with
// thousands of notes, which is why the share-link cap here is the module's
// default rather than a sound's sixteen.

import { defineFormat } from "../core/document.js";
import { SONG_VERSION, createDefaultSong, normalizeSong } from "./contract.js";

/**
 * @param {object} [options]
 * @param {string} [options.format] Identity tag. Effectively permanent:
 *        change it and documents written under the old tag are refused.
 * @param {number} [options.maxBytes] Cap for share links.
 * @param {(raw: any, fromVersion: number) => any} [options.migrate]
 * @param {{event?: Function} | ((name: string, data?: unknown) => unknown)} [options.report]
 */
export function defineSongFormat({
  format = "arcade-song",
  maxBytes = 256 * 1024,
  migrate,
  report,
} = {}) {
  return defineFormat({
    format,
    version: SONG_VERSION,
    maxBytes,
    migrate,
    report,
    extension: "song.json",
    // The envelope sets `version`; normalizeSong's own copy is dropped so
    // there is one authority for the number.
    sanitize: (raw) => {
      const { version, ...body } = normalizeSong(raw);
      void version;
      return body;
    },
  });
}

/** A blank song in document form, envelope and all. */
export function newSongDocument(format, name = "Untitled") {
  return format.parse(createDefaultSong(name));
}
