"use client";

// The launcher: choose a construction set.
//
// The sets are separate apps today, each at an address of its own, and the
// direction (docs/SHELL.md) is one GameBase app that opens on this screen
// and hosts each set behind one shell, one key table and one preferences
// store. This is that screen, written so it serves both ends of the road: an
// entry with an `href` is a link to a set where it lives now; an entry with
// `onOpen` is a set the host mounts itself. The catalog — which sets exist,
// what each makes — is content, and belongs to the host that shows it.

import type { ReactNode } from "react";

export interface ConstructionSetEntry {
  id: string;
  name: string;
  /** One line: what it makes, and what the result is. */
  tagline: string;
  /** Where it lives, while it is an app of its own. */
  href?: string;
  /** What a document is called there — "a table", "a track". For the card's verb. */
  makes?: string;
  /** A mark for the card; a glyph, an image, an SVG. */
  icon?: ReactNode;
  /** Open a link in a new tab rather than leaving this page. */
  external?: boolean;
}

export interface LauncherProps {
  sets: ReadonlyArray<ConstructionSetEntry>;
  /** A set the host mounts itself, when the entry has no `href`. */
  onOpen?: (entry: ConstructionSetEntry) => void;
  title?: string;
  /** A line under the title. */
  lede?: ReactNode;
  className?: string;
}

/** One card per set; a link where the set lives elsewhere, a button where the host mounts it. */
export function Launcher({ sets, onOpen, title = "Choose a construction set", lede, className }: LauncherProps) {
  return (
    <section className={["shell-launcher", className].filter(Boolean).join(" ")} aria-label={title}>
      <h2>{title}</h2>
      {lede ? <p className="shell-launcher-lede">{lede}</p> : null}
      <ul className="shell-launcher-list">
        {sets.map((entry) => {
          const body = (
            <>
              {entry.icon ? <span className="shell-launcher-icon" aria-hidden="true">{entry.icon}</span> : null}
              <strong>{entry.name}</strong>
              <span className="shell-launcher-tagline">{entry.tagline}</span>
              <span className="shell-launcher-verb">{entry.makes ? `Make ${entry.makes}` : "Open"} →</span>
            </>
          );
          return (
            <li key={entry.id}>
              {entry.href ? (
                <a className="shell-launcher-card" href={entry.href} target={entry.external ? "_blank" : undefined} rel={entry.external ? "noopener" : undefined}>{body}</a>
              ) : (
                <button type="button" className="shell-launcher-card" onClick={() => onOpen?.(entry)}>{body}</button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
