import analysisJson from "@/data/analysis.json";
import resolvedJson from "@/data/resolved.json";
import tempoJson from "@/data/tempo.json";
import type { Analysis, Cue, SavedSet, Song } from "./types";

/**
 * Everything JALSA remembers lives in the browser (localStorage). Every read and
 * write is guarded, so private windows or blocked storage just mean "no memory".
 */

const KEYS = {
  // v2: earlier versions could remember wrong videos from loose matching.
  yt: "jalsa.yt.v2",
  tune: "jalsa.tune.v1",
  sets: "jalsa.sets.v1",
  custom: "jalsa.custom.v1",
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: skip
  }
}

// ───────────── YouTube ids ─────────────

interface Resolved {
  yt: string[];
  dur?: number;
}

const BAKED = resolvedJson as Record<string, Resolved>;
const ANALYSIS = analysisJson as unknown as Record<string, Analysis>;
const TEMPO = tempoJson as unknown as Record<string, { bpm: number; conf: number }>;

/** Measured tempo (from the song's preview audio), falling back to Deezer's figure. */
export function bpmFor(songId: string): number | undefined {
  return TEMPO[songId]?.bpm ?? ANALYSIS[songId]?.bpm ?? undefined;
}

/** Tempo for every catalog song we know it for (used by the set builder). */
export function allTempos(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, a] of Object.entries(ANALYSIS)) if (a.bpm) out[id] = a.bpm;
  for (const [id, t] of Object.entries(TEMPO)) if (t.bpm) out[id] = t.bpm;
  return out;
}

export function analysisFor(songId: string): Analysis | null {
  const a = ANALYSIS[songId];
  return a?.yt?.length ? a : null;
}

export function resolvedFor(songId: string): Resolved | null {
  const a = analysisFor(songId);
  if (a) return { yt: a.yt, dur: a.dur };
  const local = read<Record<string, Resolved>>(KEYS.yt, {});
  return local[songId] ?? BAKED[songId] ?? null;
}

export function saveResolved(songId: string, value: Resolved): void {
  const local = read<Record<string, Resolved>>(KEYS.yt, {});
  local[songId] = value;
  write(KEYS.yt, local);
}

export function isPlayable(song: Song): boolean {
  return !!(song.yt?.length || resolvedFor(song.id)?.yt.length);
}

// ───────────── best-part tuning and learning ─────────────

export interface Tune {
  inS?: number;
  outS?: number | null;
  /** How many times people skipped this song early. */
  skips?: number;
  /** "auto" when learned from seeks, "manual" when set by hand. */
  source?: "auto" | "manual";
}

export function tuneFor(songId: string): Tune | null {
  return read<Record<string, Tune>>(KEYS.tune, {})[songId] ?? null;
}

export function saveTune(songId: string, patch: Partial<Tune>): Tune {
  const all = read<Record<string, Tune>>(KEYS.tune, {});
  const next = { ...all[songId], ...patch };
  all[songId] = next;
  write(KEYS.tune, all);
  return next;
}

export function clearTune(songId: string): void {
  const all = read<Record<string, Tune>>(KEYS.tune, {});
  delete all[songId];
  write(KEYS.tune, all);
}

export function skipPenalties(): Record<string, number> {
  const all = read<Record<string, Tune>>(KEYS.tune, {});
  const out: Record<string, number> = {};
  for (const [id, t] of Object.entries(all)) if (t.skips) out[id] = t.skips;
  return out;
}

/** Someone skipped within the first moments: the song (or its start) didn't land. */
export function learnFromSkip(songId: string, sinceStart: number): void {
  if (sinceStart > 25) return;
  const t = tuneFor(songId);
  saveTune(songId, { skips: (t?.skips ?? 0) + 1 });
}

/**
 * Someone jumped forward right after the song started: they were hunting for
 * the good part. Remember where they landed as the new start, unless the
 * start was set by hand.
 */
export function learnFromSeek(songId: string, from: number, to: number, sinceStart: number): boolean {
  if (sinceStart > 30 || to - from < 8) return false;
  const t = tuneFor(songId);
  if (t?.source === "manual") return false;
  saveTune(songId, { inS: Math.round(to), source: "auto" });
  return true;
}

// ───────────── songs → playable cues ─────────────

/** Tunes are tied to a specific upload, because timings differ between uploads. */
export function tuneKey(songId: string, yt0: string | undefined): string {
  return `${songId}@${yt0 ?? ""}`;
}

export function toCue(song: Song): Cue | null {
  const a = song.yt?.length ? null : analysisFor(song.id);
  const res = song.yt?.length ? { yt: song.yt, dur: song.dur } : a ? { yt: a.yt, dur: a.dur } : resolvedFor(song.id);
  if (!res?.yt.length) return null;
  const tune = tuneFor(tuneKey(song.id, res.yt[0]));
  return {
    ...song,
    yt: res.yt,
    dur: res.dur ?? song.dur,
    inS: tune?.inS ?? a?.inS ?? song.inS,
    outS: tune?.outS !== undefined ? tune.outS : (a?.outS ?? song.outS),
    bpm: song.custom ? song.bpm : (bpmFor(song.id) ?? song.bpm),
    vocals: a?.vocals ?? song.vocals,
    chorus: a?.chorus ?? song.chorus,
    src: tune?.source === "manual" ? "manual" : (a?.src ?? song.src),
  };
}

// ───────────── custom songs (search / pasted links) ─────────────

export function customSongs(): Song[] {
  return read<Song[]>(KEYS.custom, []);
}

export function saveCustomSong(song: Song): void {
  const all = customSongs().filter((s) => s.id !== song.id);
  write(KEYS.custom, [song, ...all].slice(0, 300));
}

// ───────────── saved sets ─────────────

export function savedSets(): SavedSet[] {
  return read<SavedSet[]>(KEYS.sets, []);
}

export function saveSet(set: SavedSet): void {
  const all = savedSets().filter((s) => s.id !== set.id);
  write(KEYS.sets, [set, ...all].slice(0, 50));
}

export function deleteSet(id: string): void {
  write(
    KEYS.sets,
    savedSets().filter((s) => s.id !== id),
  );
}
