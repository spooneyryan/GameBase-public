# Working together

This repo is two people sharing code across separate games. That is a social
arrangement before it is a technical one, and most of the ways it goes wrong
are social: someone improves the component for their game and quietly breaks
the other, or nobody wants to touch it because they cannot tell what depends on
it, or it slowly becomes a junk drawer nobody trusts.

The rules below exist to prevent specific things that have already happened
once. None of them are about being careful; they are about being able to move
fast without checking with each other first.

## What belongs here

**Something belongs in GameBase when two games actually need it — not when one
game has something another might want later.**

The bar is deliberately high, because a shared component costs more than a
local one: it needs a version, a changelog, docs written for someone who was
not in the room, and a change to it is a change to somebody else's game.

Good candidates share a shape: they are *mechanism*, not *content*. The relay
forwards frames without knowing what a frame means. The session runs a lockstep
clock without knowing what a tick does. Neither knows whether the game is a
shooter or a puck on a table, and that is exactly why both games can use them.

Things that look shareable and usually are not: entity systems, asset loaders,
UI kits, "utils". They tend to encode one game's assumptions, and the second
consumer spends longer bending them than they would have spent writing their
own.

**When in doubt, keep it in your game until the second game needs it.** Moving
code in later is easy. Extracting one game's assumptions out of a shared
component after both depend on it is not.

## Changing something two games depend on

The component has two consumers, so "it works in my game" is half a test.

1. **Develop against both.** Both games reference this repo by path, so a
   change is visible to both immediately, with no publish. Run both test suites
   before you push. It is two commands and it catches the thing your game
   happened not to exercise.
2. **A change that only one game needs is usually an option, not a redesign.**
   If your game needs different behaviour, an optional hook is nearly always
   better than changing the default, because the default is somebody else's
   working game.
3. **Push doc changes with code changes.** The docs are the interface between
   us — and increasingly between our agents. A change nobody can find is a
   change nobody uses.

If a change is big enough that you would want to talk about it, talk about it.
The whole arrangement is two people who can just ask each other.

## Versions

Both halves ship on **one version**, released by one tag, because the wire
format is a contract between them.

| change | bump |
|---|---|
| a fix, no API or wire change | patch |
| new optional hook, new stat, anything additive | minor |
| a required hook changes shape, or the wire format changes | **major, and bump `PROTOCOL_VERSION`** |

The **pairing token** is a separate thing and belongs to each game: it is
whatever that game's clients compare before agreeing to play. Bump it whenever
that game's simulation changes, independently of this package's version. Two
clients that pair and then disagree is a worse failure than two clients that
refuse to pair.

## The second consumer is a feature

Air Hockey was built in an afternoon to be a second, unrelated user of the
netcode, and it earned its keep before it was finished: the module carried a
generic type parameter it never used, and a game with different compiler
settings found it within a minute of importing it.

Keep a second consumer, and keep it *unalike*. A component with two similar
users is a component with one user and a copy.

## Conventions worth keeping

These are the ones that have paid off here, and they matter more with agents in
the loop, because an agent inherits whatever the repo demonstrates.

- **A commit message explains the decision, not the diff.** The diff is right
  there. What is expensive to recover is why — what was tried, what was
  measured, what was rejected. Six months later that is the only thing worth
  having.
- **Comments explain why, and name the failure they prevent.** "Floored at zero
  as well as capped — a negative delta means the clock changed origin, and it
  buys a dead patch of exactly that size" is worth ten lines describing what
  `Math.max` does.
- **Verify before claiming.** Tests pass, and for anything visible, look at it
  in a browser. "It should work" has been wrong three times in this project's
  short life, each time expensively.
- **Say what you did not do.** A known gap that is written down is a decision;
  the same gap unmentioned is a bug with a delay.

## Ideas beyond a package feed

The feeds solve distribution. Distribution was never the interesting part —
these are, roughly in order of value for the effort:

- **A shared testing package.** The fake relay and the determinism harness are
  currently copy-pasted into each game's tests. They are the most reusable
  thing here after the component itself, and they are what makes a new game's
  co-op provable on day one.
- **A game template.** A repo you clone that already has the deterministic
  loop, the sim/render split, the co-op wiring, the fixed-timestep tests and
  the IIS deploy shape. Every one of those took a day to get right and none of
  them are interesting the second time.
- **A shared replay format.** Determinism gives replays away for free — a run
  is a seed plus an input log. Same format across games means one viewer, and
  it doubles as the best bug report anyone can send you.
- **Agent conventions in the repo.** `AGENTS.md` here is the first one. Both of
  us are pointing agents at this code; the docs are how they agree with each
  other about what "done" means.
- **A shared relay deployment.** One relay serves every game — it forwards
  opaque frames and the pairing token keeps players apart. One box, one
  certificate, one thing to keep running.
