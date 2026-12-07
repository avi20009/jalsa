import type { Cue, Vibe } from "./types";

/**
 * Smart peak picker: which part of a song to play.
 *
 * The peak is a chorus at full strength, with a short build-up before it, ending
 * as the chorus ends. Its length depends on the song's energy and the vibe
 * (bangers stay short and punchy, slow songs get room to breathe), rounded to
 * whole 4-bar phrases when the tempo is known. Boundaries always sit on sung-line
 * edges, never mid-word.
 */

export interface Peak {
  inS: number;
  outS: number;
  kind: "chorus" | "vocal" | "guess" | "manual";
}

type PeakInput = Pick<Cue, "dur" | "vocals" | "chorus" | "energy" | "bpm" | "inS" | "outS" | "src">;

const BASE_BY_ENERGY: Record<number, number> = { 5: 66, 4: 74, 3: 82, 2: 90, 1: 96 };
const VIBE_MUL: Record<Vibe, number> = { bangers: 0.85, peak: 1, warmup: 1.05, winddown: 1.1, slow: 1.18 };

/** Target, minimum and maximum peak length in seconds. */
export function peakLength(energy: number, vibe: Vibe, bpm?: number): { T: number; min: number; max: number } {
  let T = (BASE_BY_ENERGY[energy] ?? 80) * VIBE_MUL[vibe];
  if (bpm && bpm > 0) {
    // Whole 4-bar phrases, at least 16 bars.
    const bar = 240 / bpm;
    const bars = Math.max(16, Math.round(T / bar / 4) * 4);
    T = bars * bar;
  }
  T = Math.min(115, Math.max(50, T));
  return { T, min: Math.max(42, T * 0.75), max: Math.min(125, T * 1.3) };
}

/** Merge chorus spans that touch (gap < 3 s) into whole chorus sections. */
export function chorusSections(chorus?: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [s, e] of [...(chorus ?? [])].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s - last[1] < 3) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out.filter(([s, e]) => e - s >= 6);
}

export function pickPeak(cue: PeakInput, vibe: Vibe, playerDur?: number): Peak {
  const dur = playerDur && playerDur > 0 ? playerDur : (cue.dur ?? 0);
  const { T, min, max } = peakLength(cue.energy, vibe, cue.bpm);
  const end = dur > 0 ? dur - 4 : Infinity;
  const vocals = cue.vocals ?? [];
  // Timings only hold for the upload they were measured on.
  const timingsValid = vocals.length > 4 && (!playerDur || !cue.dur || Math.abs(playerDur - cue.dur) <= 3);

  const computed = timingsValid ? fromStructure(vocals, chorusSections(cue.chorus), dur, T, min, max, end) : guess(dur, T, end);

  if (cue.src === "manual") {
    const inS = cue.inS ?? computed.inS;
    let outS = cue.outS === null ? end : (cue.outS ?? computed.outS);
    if (outS <= inS + 15) outS = Math.min(end, inS + T);
    return { inS, outS, kind: "manual" };
  }
  return computed;
}

function guess(dur: number, T: number, end: number): Peak {
  const inS = dur > 150 ? Math.round(Math.min(75, Math.max(20, dur * 0.2))) : 0;
  return { inS, outS: Math.min(end, inS + T), kind: "guess" };
}

function fromStructure(
  vocals: [number, number][],
  sections: [number, number][],
  dur: number,
  T: number,
  min: number,
  max: number,
  end: number,
): Peak {
  const starts = vocals.map((v) => v[0]);
  const ends = vocals.map((v) => v[1]);
  // Snap helpers: the nearest line start at/before t, the nearest line end at/after t.
  const startAtOrBefore = (t: number) => {
    let best = starts[0];
    for (const s of starts) if (s <= t + 0.3) best = s;
    return best;
  };
  // The sung-line end nearest to t; if none is within 8 s (an instrumental stretch), t itself.
  const lineEndNear = (t: number) => {
    let best = t;
    let d = 8;
    for (const e of ends) {
      const dd = Math.abs(e - t);
      if (dd < d) {
        d = dd;
        best = e;
      }
    }
    return best;
  };
  const linesBefore = (t: number, n: number) => {
    const idx = starts.findIndex((s) => s >= t - 0.3);
    const i = idx < 0 ? starts.length : idx;
    return starts[Math.max(0, i - n)];
  };

  if (!sections.length) {
    // No clear chorus: take a T-long vocal window starting near a quarter in.
    const s = startAtOrBefore(Math.max(starts[0], dur * 0.25));
    const e = Math.min(end, lineEndNear(s + T));
    return { inS: Math.max(0, s - 0.2), outS: e, kind: "vocal" };
  }

  type Cand = { s: number; e: number; score: number };
  const cands: Cand[] = [];
  sections.forEach(([cs, ce], k) => {
    let s = cs;
    let e = ce;
    // Too long (a merged block that runs on): trim at a line end near the target.
    if (e - s > max) e = lineEndNear(s + T);
    // Too short: lead in with the build-up (up to two lines / ~20 s before the chorus)…
    if (e - s < min) {
      const lead = linesBefore(cs, 2);
      const prevEnd = k > 0 ? sections[k - 1][1] : 0;
      if (lead >= prevEnd - 0.5 && cs - lead <= 22) s = lead;
    }
    // …then carry on past the chorus until the length fits, ending on a line.
    if (e - s < min) {
      const next = sections[k + 1];
      if (next && next[1] - s <= max) e = next[1];
      else e = lineEndNear(s + Math.max(min, Math.min(T, max)));
    }
    e = Math.min(e, end);
    if (e - s < 25) return;
    const len = e - s;
    let score = (Math.abs(len - T) / T) * 3;
    // The second chorus is usually the fullest; the very first one can be a cold open.
    if (k === 1) score -= 0.25;
    if (k === 0 && cs < 12) score += 0.25;
    // Avoid the tail end of the song.
    if (dur > 0 && s / dur > 0.72) score += 0.6;
    cands.push({ s, e, score });
  });

  if (!cands.length) return guess(dur, T, end);
  cands.sort((a, b) => a.score - b.score);
  const best = cands[0];
  return { inS: Math.max(0, best.s - 0.2), outS: best.e, kind: "chorus" };
}
