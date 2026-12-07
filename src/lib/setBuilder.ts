import { tempoRelation } from "./beat";
import { LANG_BY_ID } from "./languages";
import type { Crowd, SetAnswers, Song, Vibe } from "./types";

/**
 * Personalized set builder.
 *
 * Every song gets an "intensity" (its energy rating, refined by its measured tempo
 * and its mood). Each vibe is a shape over the night — a slope up, a slope down,
 * steady high, steady low, or gentle waves — and the set walks along that shape
 * one small step at a time, never jumping.
 */

/** Average seconds a song plays for, used to turn minutes into a song count. */
export const AVG_PLAY_SECONDS = 74;

const CHILL_MOODS = new Set(["romantic", "sufi", "melody", "chill"]);
const HYPE_MOODS = new Set(["party", "bhangra", "kuthu", "mass", "edm", "garba", "desi", "dance", "gym"]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How intense a song feels, on a continuous ~0.5–5.8 scale. */
export function intensity(song: Pick<Song, "energy" | "moods">, bpm?: number): number {
  let x: number = song.energy;
  if (bpm && bpm > 0) x += clamp((bpm - 110) / 50, -0.4, 0.5);
  if (song.moods.some((m) => CHILL_MOODS.has(m))) x -= 0.35;
  if (song.moods.some((m) => HYPE_MOODS.has(m))) x += 0.2;
  return clamp(x, 0.5, 5.8);
}

const CROWD_SHIFT: Record<Crowd, number> = { small: -0.4, medium: 0, large: 0.2 };

/** Start and end levels of each vibe's shape. */
const SHAPE: Record<Vibe, { from: number; to: number; wave: number }> = {
  warmup: { from: 1.7, to: 4.8, wave: 0 },
  winddown: { from: 4.8, to: 1.6, wave: 0 },
  bangers: { from: 4.9, to: 4.9, wave: 0.15 },
  slow: { from: 1.7, to: 1.7, wave: 0.15 },
  peak: { from: 4.3, to: 4.3, wave: 0.55 },
};

/**
 * The intensity we want at a point in the night. p goes 0 → 1 across the set.
 * `from` overrides the starting level (e.g. when the vibe changes mid-party).
 */
export function energyTarget(vibe: Vibe, p: number, crowd: Crowd, from?: number): number {
  const s = SHAPE[vibe];
  const shift = vibe === "slow" || vibe === "bangers" ? 0 : CROWD_SHIFT[crowd];
  const start = from ?? s.from + shift;
  const end = s.to + shift;
  // Steady vibes ease from the starting level into their level over the first few songs.
  const q = vibe === "warmup" || vibe === "winddown" ? p : Math.min(1, p * 5);
  const base = start + (end - start) * q;
  return clamp(base + s.wave * Math.sin(p * Math.PI * 6), 0.8, 5.6);
}

/** Songs that fit the chosen languages, moods and vibe. */
export function eligibleSongs(
  catalog: Song[],
  answers: Pick<SetAnswers, "langs" | "moods" | "vibe">,
  tempos?: Record<string, number>,
): Song[] {
  const langs = new Set(answers.langs);
  const moods = new Set(answers.moods);
  return catalog.filter((song) => {
    if (!langs.has(song.lang)) return false;
    const level = intensity(song, tempos?.[song.id]);
    if (answers.vibe === "bangers" && level < 3.9) return false;
    if (answers.vibe === "slow" && level > 2.8) return false;
    const langMoods = LANG_BY_ID[song.lang].moods.map((m) => m.id);
    const picked = langMoods.filter((m) => moods.has(m));
    if (!picked.length) return true;
    return song.moods.some((m) => picked.includes(m));
  });
}

export interface BuildOptions {
  count: number;
  /** Song ids already played or queued. */
  exclude?: Set<string>;
  /** Songs that came right before, so the first picks flow from them. */
  recent?: Song[];
  /** How many songs of the night came before this batch. */
  startIndex?: number;
  /** Total songs the shape is spread over (defaults to `count`). */
  total?: number;
  /** Start the shape from this intensity (vibe changed mid-party). */
  from?: number;
  /** Penalty per song id (from skips). */
  penalty?: Record<string, number>;
  /** Tempo per song id. */
  tempos?: Record<string, number>;
  random?: () => number;
}

export function buildSet(catalog: Song[], answers: SetAnswers, opts: BuildOptions): Song[] {
  const rand = opts.random ?? Math.random;
  const tempos = opts.tempos ?? {};
  const level = (s: Song) => intensity(s, tempos[s.id]);
  const pool = eligibleSongs(catalog, answers, tempos).filter((s) => !opts.exclude?.has(s.id));
  const n = Math.min(opts.count, pool.length);
  const total = Math.max(2, opts.total ?? n);
  const startIndex = opts.startIndex ?? 0;
  const ramp = answers.vibe === "warmup" || answers.vibe === "winddown";
  const rising = answers.vibe === "warmup";

  const out: Song[] = [];
  const recent = [...(opts.recent ?? [])];
  const langCount = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const p = Math.min(1, (startIndex + i) / (total - 1));
    const target = energyTarget(answers.vibe, p, answers.crowd, opts.from);
    const last = recent[recent.length - 1];
    const lastLevel = last ? level(last) : undefined;
    const lastArtists = recent.slice(-4).flatMap((s) => splitArtists(s.artist));
    const streak = langStreak(recent);
    const totalSoFar = out.length || 1;

    let best: Song | null = null;
    let bestScore = Infinity;
    for (const song of pool) {
      if (out.includes(song)) continue;
      const lv = level(song);
      let score = Math.abs(lv - target) * 3;
      // Small steps only: every song a little different from the last, never a jump.
      if (lastLevel !== undefined) {
        const d = lv - lastLevel;
        if (ramp) {
          const back = rising ? -d : d;
          if (back > 0.25) score += 2.5 * back;
          if (Math.abs(d) > 0.9) score += 1.5;
        } else if (Math.abs(d) > (answers.vibe === "peak" ? 1.0 : 0.7)) {
          score += 1.2;
        }
      }
      if (splitArtists(song.artist).some((a) => lastArtists.includes(a))) score += 3;
      if (last && song.lang === last.lang && streak >= 2 && answers.langs.length > 1) score += 1.2;
      const share = (langCount.get(song.lang) ?? 0) / totalSoFar;
      if (answers.langs.length > 1 && share > 1 / answers.langs.length + 0.15) score += 1;
      const ta = last ? tempos[last.id] : undefined;
      const tb = tempos[song.id];
      if (ta && tb) {
        const { diff } = tempoRelation(ta, tb);
        score += diff <= 0.03 ? -0.35 : diff <= 0.07 ? 0 : diff <= 0.12 ? 0.5 : 1.1;
      }
      score += (opts.penalty?.[song.id] ?? 0) * 0.8;
      score += rand() * (ramp ? 0.5 : 0.9);
      if (score < bestScore) {
        bestScore = score;
        best = song;
      }
    }
    if (!best) break;
    out.push(best);
    recent.push(best);
    langCount.set(best.lang, (langCount.get(best.lang) ?? 0) + 1);
  }

  // Slopes: put the picks in strict order so every next song steps the same way,
  // then fix any same-artist neighbours with small local swaps.
  if (ramp && out.length > 2) {
    out.sort((a, b) => (rising ? level(a) - level(b) : level(b) - level(a)));
    for (let i = 1; i < out.length - 1; i++) {
      const clash = splitArtists(out[i].artist).some((a) => splitArtists(out[i - 1].artist).includes(a));
      if (clash && Math.abs(level(out[i]) - level(out[i + 1])) < 0.4) [out[i], out[i + 1]] = [out[i + 1], out[i]];
    }
  }

  // Steady vibes: one gentle arc — start soft, build to the strongest picks in the
  // middle, ease back at the end. Every step is small.
  if ((answers.vibe === "slow" || answers.vibe === "bangers") && out.length > 2) {
    const sorted = out.slice().sort((a, b) => level(a) - level(b));
    const rise: Song[] = [];
    const fall: Song[] = [];
    sorted.forEach((s, i) => (i % 2 === 0 ? rise : fall).push(s));
    const arc = [...rise, ...fall.reverse()];
    for (let i = 1; i < arc.length - 1; i++) {
      const clash = splitArtists(arc[i].artist).some((a) => splitArtists(arc[i - 1].artist).includes(a));
      if (clash && Math.abs(level(arc[i]) - level(arc[i + 1])) < 0.4) [arc[i], arc[i + 1]] = [arc[i + 1], arc[i]];
    }
    return arc;
  }
  return out;
}

export function songCountFor(minutes: number | null): number {
  if (!minutes) return 16;
  return Math.max(6, Math.round((minutes * 60) / AVG_PLAY_SECONDS));
}

/** Songs the shape of an endless night is spread over before it settles. */
export const ENDLESS_SHAPE_SONGS = 26;

function splitArtists(artist: string): string[] {
  return artist
    .toLowerCase()
    .split(/,|&| x | ft\.? | feat\.? /)
    .map((a) => a.trim())
    .filter(Boolean);
}

function langStreak(recent: Song[]): number {
  if (!recent.length) return 0;
  const lang = recent[recent.length - 1].lang;
  let n = 0;
  for (let i = recent.length - 1; i >= 0 && recent[i].lang === lang; i--) n++;
  return n;
}
