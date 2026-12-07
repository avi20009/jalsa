/**
 * Bar grid from sung-line timings + measured tempo.
 *
 * Singers start lines at the same spot in the bar, so with an accurate tempo the
 * line starts line up on a bar grid. Averaging over every line irons out the
 * per-line timing noise in the lyrics data. Used to snap mix points onto bars.
 */

export interface Grid {
  bpm: number;
  beat: number;
  bar: number;
  /** Time of a bar line, seconds (any bar line; the grid repeats every `bar`). */
  phase: number;
  /** 0..1, how tightly the lines sit on the grid. Trust it from ~0.4 up. */
  R: number;
}

export function lyricGrid(starts: number[], bpm?: number): Grid | null {
  if (!bpm || bpm <= 0 || starts.length < 8) return null;
  let best: Grid | null = null;
  // Fine-tune the tempo by ±0.6%: a tiny tempo error smears the phase over a whole song.
  for (let f = 0.994; f <= 1.0061; f += 0.0005) {
    const b = bpm * f;
    const bar = 240 / b;
    let c = 0;
    let s = 0;
    for (const t of starts) {
      const a = (2 * Math.PI * t) / bar;
      c += Math.cos(a);
      s += Math.sin(a);
    }
    const R = Math.hypot(c, s) / starts.length;
    if (!best || R > best.R) {
      const phase = (((Math.atan2(s, c) / (2 * Math.PI)) * bar) % bar + bar) % bar;
      best = { bpm: b, beat: bar / 4, bar, phase, R };
    }
  }
  return best;
}

/** Snap t to the nearest bar line, but only if it is within `tol` of a bar of it. */
export function snapToBar(t: number, grid: Grid | null, tol = 0.35): number {
  if (!grid || grid.R < 0.4) return t;
  const k = Math.round((t - grid.phase) / grid.bar);
  const snapped = grid.phase + k * grid.bar;
  return Math.abs(snapped - t) <= tol * grid.bar ? snapped : t;
}

/** How compatible two tempos are (allowing half/double time). */
export function tempoRelation(a?: number, b?: number): { rel: "match" | "close" | "far" | "unknown"; diff: number } {
  if (!a || !b) return { rel: "unknown", diff: 0 };
  const diff = Math.min(...[b / a, (2 * b) / a, b / (2 * a)].map((r) => Math.abs(1 - r)));
  return { rel: diff <= 0.03 ? "match" : diff <= 0.07 ? "close" : "far", diff };
}
