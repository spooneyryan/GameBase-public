// The React-free half of the waveform display: fold a rendered buffer down
// to one min/max pair per pixel column, which is the classic way to draw
// audio without aliasing the picture. Pure so the tests can hold it still.

export interface WaveformColumn {
  min: number;
  max: number;
}

/** A window onto the buffer, in samples. Fractional on purpose: a zoomed
 * timeline puts column boundaries between samples, and rounding the window
 * itself would make the picture lurch by a whole sample while panning. */
export interface WaveformRange {
  start: number;
  end: number;
}

/**
 * Summarize `samples` into `columns` evenly-spaced min/max pairs. Columns
 * are time-proportional: with more columns than samples, a sample paints
 * every column its span crosses, because a sample is a span of time rather
 * than an instant. Empty input reads as silence.
 *
 * `range` windows the summary to part of the buffer — the zoomed timeline —
 * and is clamped rather than trusted, because the sound may have been
 * re-rendered shorter since the window was chosen. Omitted, it is the whole
 * buffer, and the result is exactly what this function always produced.
 */
export function summarizeWaveform(samples: Float32Array | readonly number[], columns: number, range?: WaveformRange): WaveformColumn[] {
  const width = Math.max(1, Math.floor(columns));
  const total = samples.length;
  const result: WaveformColumn[] = [];
  if (total === 0) {
    for (let column = 0; column < width; column += 1) result.push({ min: 0, max: 0 });
    return result;
  }
  const from = Math.min(Math.max(range?.start ?? 0, 0), total);
  const span = Math.min(Math.max(range?.end ?? total, from), total) - from;
  for (let column = 0; column < width; column += 1) {
    const start = Math.min(total - 1, Math.floor(from + column * span / width));
    const end = Math.min(total, Math.max(start + 1, Math.floor(from + (column + 1) * span / width)));
    let min = Infinity;
    let max = -Infinity;
    for (let index = start; index < end; index += 1) {
      const sample = samples[index] ?? 0;
      if (sample < min) min = sample;
      if (sample > max) max = sample;
    }
    result.push({ min, max });
  }
  return result;
}
