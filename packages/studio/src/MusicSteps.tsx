"use client";

// The music designer's drum grid: a row per drum, a box per grid step, and a
// box that is lit is a hit. It draws what it is given and reports what was
// pressed; which notes that means is music.ts (`stepRow`, `setStep`), and the
// designer owns the song. Nothing here knows what a pattern is.
//
// A press on a box flips it, and dragging on along the row paints the same
// state into every box it crosses — the way a drum machine is written, and
// the reason this is not a row of checkboxes.

import {
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

export interface StepGridRow {
  /** The track's id. */
  id: string;
  name: string;
  colour: string;
  /** One velocity per step; 0 is an empty step. */
  steps: readonly number[];
  selected: boolean;
  /** Muted, or left out by another track's solo. */
  silent: boolean;
}

export interface MusicStepsProps {
  rows: readonly StepGridRow[];
  /** Grid steps in a beat, and beats in a bar: where the shading and the ruler's labels fall. */
  stepsPerBeat: number;
  beatsPerBar: number;
  /** The song's beat the grid starts on, from zero. It starts on a bar line. */
  firstBeat: number;
  /** Pixels a step is wide, and the width of the column of names. */
  stepWidth: number;
  nameWidth: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  /** The playhead, which the designer moves itself. */
  headRef: RefObject<HTMLDivElement | null>;
  /** A box was pressed or painted. `first` is the press that began the gesture. */
  onStep: (trackId: string, step: number, on: boolean, first: boolean) => void;
  /** The press, or the drag, is over: everything it painted is one change. */
  onStepsEnd: () => void;
  /** A drum's name was pressed. */
  onRow: (trackId: string) => void;
  /** What sits over the names, left of the ruler. */
  corner?: ReactNode;
  /** What sits under the last name. */
  footer?: ReactNode;
}

export function MusicSteps({
  rows, stepsPerBeat, beatsPerBar, firstBeat, stepWidth, nameWidth, scrollRef, headRef, onStep, onStepsEnd, onRow, corner, footer,
}: MusicStepsProps) {
  const paint = useRef<{ pointer: number; row: string; on: boolean; last: number } | null>(null);
  const count = rows[0]?.steps.length ?? 0;
  const beats = Math.ceil(count / stepsPerBeat);
  const beatWidth = stepsPerBeat * stepWidth;

  const cellOf = (element: Element | null) => {
    const cell = element?.closest<HTMLElement>("[data-step]");
    if (!cell) return null;
    return { row: cell.dataset.row ?? "", step: Number(cell.dataset.step), on: cell.classList.contains("on") };
  };

  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const cell = cellOf(event.target as Element);
    if (!cell) return;
    event.preventDefault();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* painting works uncaptured */ }
    paint.current = { pointer: event.pointerId, row: cell.row, on: !cell.on, last: cell.step };
    onStep(cell.row, cell.step, !cell.on, true);
  };

  // Painting stays on the row it began on: a hand drifting up a row while it
  // drags across a bar means the bar, not the drum above.
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const stroke = paint.current;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    // Whatever row the pointer is over, it is that column of the row being painted.
    const cell = cellOf(document.elementFromPoint(event.clientX, event.clientY));
    if (!cell || cell.step === stroke.last) return;
    // A fast drag reports a pointer every few boxes, not every box: paint the
    // ones it passed over too.
    const way = cell.step > stroke.last ? 1 : -1;
    for (let step = stroke.last + way; step !== cell.step + way; step += way) onStep(stroke.row, step, stroke.on, false);
    stroke.last = cell.step;
  };

  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (paint.current?.pointer !== event.pointerId) return;
    paint.current = null;
    onStepsEnd();
  };

  return <div
    className="music-steps" ref={scrollRef} aria-label="Drum grid"
    style={{ "--music-step": `${stepWidth}px`, "--music-names": `${nameWidth}px`, "--music-step-bar": `${beatWidth * beatsPerBar}px` } as CSSProperties}
  >
    <div className="music-steps-inner" style={{ width: nameWidth + count * stepWidth + 24 }}>
      <div className="music-steps-row music-steps-ruler">
        <div className="music-steps-name">{corner}</div>
        <div className="music-steps-cells">
          {Array.from({ length: beats }, (_, index) => {
            const beat = firstBeat + index;
            const bar = Math.floor(beat / beatsPerBar) + 1;
            const inBar = (beat % beatsPerBar) + 1;
            // A beat too narrow for "12.3" names only the bars.
            const label = inBar === 1 ? String(bar) : beatWidth >= 34 ? `${bar}.${inBar}` : "";
            return <span key={index} className={inBar === 1 ? "bar" : ""} style={{ width: beatWidth }}>{label}</span>;
          })}
        </div>
      </div>
      <div className="music-steps-body" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {rows.map((row) => <div
          className={`music-steps-row${row.selected ? " selected" : ""}${row.silent ? " silent" : ""}`}
          key={row.id} data-steps-row={row.id}
          style={{ "--music-track": row.colour } as CSSProperties}
        >
          <button
            type="button" className="music-steps-name"
            title="Click to hear this drum, and to select its track: the panel on the left then shapes its sound"
            onClick={() => onRow(row.id)}
          >{row.name}</button>
          <div className="music-steps-cells">
            {row.steps.map((velocity, index) => <i
              key={index} data-row={row.id} data-step={index}
              className={`music-step${velocity > 0 ? " on" : ""}${Math.floor(index / stepsPerBeat) % 2 === 1 ? " alt" : ""}`}
              style={velocity > 0 ? { opacity: 0.45 + 0.55 * velocity } : undefined}
            />)}
          </div>
        </div>)}
      </div>
      {footer && <div className="music-steps-row music-steps-foot"><div className="music-steps-name">{footer}</div></div>}
      <div className="music-steps-head" ref={headRef} />
    </div>
  </div>;
}
