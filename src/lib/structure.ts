/**
 * Song structure from timed lyrics (LRC). Pure functions, no dependencies, usable
 * in node scripts and in the browser.
 *
 * Only timings leave this module. Normalized line keys exist in memory for
 * matching repeated lines and are never stored.
 */

export interface LrcLine {
  /** Line start, seconds. */
  t: number;
  /** Normalized text used only for matching. Empty for instrumental / blank lines. */
  key: string;
}

export interface Structure {
  chorus: [number, number][];
  inS?: number;
  outS?: number;
}

const FILLER = new Set([
  "oh", "ohh", "ohhh", "ooh", "oooh", "oo", "o", "yeah", "yea", "ye", "yeh", "hey", "ho", "hoo", "hoy",
  "aa", "aaa", "aah", "ah", "ahh", "uh", "uhh", "mm", "mmm", "hmm", "woah", "whoa", "wo", "ay", "ayy", "ayo",
  "huh", "eh", "na", "la", "da",
]);

const MAX_LINE_SECONDS = 7;
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Parse LRC text into time-sorted lines. Lines with several timestamps are expanded. */
export function parseLrc(text: string): LrcLine[] {
  const out: LrcLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, "").trim();
    const key = normalize(body);
    for (const m of stamps) {
      const t = Number(m[1]) * 60 + Number(m[2].replace(":", "."));
      if (Number.isFinite(t)) out.push({ t, key });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

function normalize(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{N}\p{M} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(key: string): string[] {
  return key.split(" ").filter((w) => w && !FILLER.has(w));
}

/** Sung-line spans: each non-empty line runs until the next line starts, capped at ~7s. */
export function vocalSpans(lines: LrcLine[], dur: number): [number, number][] {
  const spans: [number, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.key) continue;
    if (line.t >= dur) break;
    const next = lines[i + 1]?.t ?? dur;
    const end = Math.min(next, line.t + MAX_LINE_SECONDS, dur);
    if (end - line.t < 0.2) continue;
    spans.push([round2(line.t), round2(end)]);
  }
  return spans;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

function similar(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  const counts = new Map<string, number>();
  for (const w of a) counts.set(w, (counts.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of b) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      common++;
      counts.set(w, c - 1);
    }
  }
  const dice = (2 * common) / (a.length + b.length);
  if (dice >= 0.75) return true;
  const sa = a.join(" ");
  const sb = b.join(" ");
  const max = Math.max(sa.length, sb.length);
  if (max > 80) return false;
  return 1 - levenshtein(sa, sb) / max >= 0.8;
}

interface VLine {
  t: number;
  end: number;
  toks: string[];
  cluster: number;
}

/** Sung lines with their spans and fuzzy cluster ids (same id = same lyric line). */
function clusterLines(lines: LrcLine[], dur: number): VLine[] {
  const out: VLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.key || line.t >= dur) continue;
    const toks = tokens(line.key);
    if (!toks.length) continue;
    const next = lines[i + 1]?.t ?? dur;
    out.push({ t: line.t, end: Math.min(next, line.t + MAX_LINE_SECONDS, dur), toks, cluster: -1 });
  }
  const reps: string[][] = [];
  for (const v of out) {
    let id = reps.findIndex((r) => similar(r, v.toks));
    if (id < 0) {
      id = reps.length;
      reps.push(v.toks);
    }
    v.cluster = id;
  }
  return out;
}

/** Non-overlapping occurrences of a cluster-id sequence. */
function occurrences(ids: number[], sig: number[]): number[] {
  const at: number[] = [];
  for (let i = 0; i + sig.length <= ids.length; ) {
    let ok = true;
    for (let k = 0; k < sig.length; k++)
      if (ids[i + k] !== sig[k]) {
        ok = false;
        break;
      }
    if (ok) {
      at.push(i);
      i += sig.length;
    } else i++;
  }
  return at;
}

/**
 * Find the chorus (the repeated block of 2+ consecutive lines covering the most
 * lines), and derive a best part: from just before the first chorus to the end of
 * the second chorus (or the first, if that would run over 150s).
 */
export function detectStructure(lines: LrcLine[], dur: number): Structure {
  const v = clusterLines(lines, dur);
  const ids = v.map((x) => x.cluster);
  const freq = new Map<number, number>();
  for (const id of ids) freq.set(id, (freq.get(id) ?? 0) + 1);

  let best: { sig: number[]; at: number[]; score: number } | null = null;
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i++) {
    if ((freq.get(ids[i]) ?? 0) < 2) continue;
    for (let len = 2; len <= 12 && i + len <= ids.length; len++) {
      const sig = ids.slice(i, i + len);
      if (sig.some((id) => (freq.get(id) ?? 0) < 2)) break;
      const k = sig.join(",");
      if (seen.has(k)) continue;
      seen.add(k);
      const at = occurrences(ids, sig);
      if (at.length < 2) continue;
      const score = at.length * len + len * 0.01;
      if (!best || score > best.score) best = { sig, at, score };
    }
  }

  const maxT = Math.max(0, dur - 5);
  let chorus: [number, number][] = [];
  if (best) {
    const len = best.sig.length;
    // Chorus line-groups: the block's lines, plus repeated lines sung right next to them (one pass).
    const block = new Set(best.sig);
    const hook = new Set(best.sig);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (hook.has(id) || (freq.get(id) ?? 0) < 2) continue;
      if (block.has(ids[i - 1]) || block.has(ids[i + 1])) hook.add(id);
    }
    // Chorus regions: runs of chorus lines (one stray line allowed inside), 2+ chorus lines each.
    const spans: [number, number][] = [];
    let start = -1;
    let lastHook = -1;
    let count = 0;
    const close = () => {
      if (start >= 0 && count >= 2) spans.push([v[start].t, v[lastHook].end]);
      start = -1;
      count = 0;
    };
    for (let i = 0; i < v.length; i++) {
      if (hook.has(ids[i])) {
        if (start < 0) start = i;
        lastHook = i;
        count++;
      } else if (start >= 0 && !(hook.has(ids[i + 1]) && i - lastHook === 1)) {
        close();
      }
    }
    close();
    if (!spans.length) for (const i of best.at) spans.push([v[i].t, v[i + len - 1].end]);
    for (const s of spans) {
      const last = chorus[chorus.length - 1];
      if (last && s[0] - last[1] <= 1.5) last[1] = Math.max(last[1], s[1]);
      else chorus.push([s[0], s[1]]);
    }
    chorus = chorus
      .map(([s, e]) => [round2(clamp(s, 0, maxT)), round2(clamp(e, 0, maxT))] as [number, number])
      .filter(([s, e]) => e > s);
  }

  /** End of the sung line that ends nearest `target` (a gap starts there). */
  const lineEndNear = (target: number, after: number): number | undefined => {
    let pick: number | undefined;
    let bestD = Infinity;
    for (const x of v) {
      if (x.end <= after || x.end > maxT) continue;
      const d = Math.abs(x.end - target);
      if (d < bestD) {
        bestD = d;
        pick = x.end;
      }
    }
    return pick;
  };

  let inS: number | undefined;
  let outS: number | undefined;

  if (chorus.length) {
    let first = 0;
    if (chorus[0][1] - chorus[0][0] < 3 && chorus.length > 1) first = 1;
    inS = Math.max(0, chorus[first][0] - 0.25);
    const second = chorus[first + 1];
    outS = second && second[1] - inS <= 150 ? second[1] : chorus[first][1];
    if (outS - inS < 40) {
      const ext = lineEndNear(inS + 60, outS);
      if (ext !== undefined && ext - inS <= 150) outS = ext;
    } else if (outS - inS > 150) {
      // One very long "chorus" region (songs that keep repeating the hook): stop near two minutes.
      const cut = lineEndNear(inS + 120, inS + 30);
      if (cut !== undefined) outS = cut;
    }
  } else if (v.length) {
    // No chorus: the densest ~90s window of singing, starting at a line start.
    let bestStart = v[0].t;
    let bestCover = -1;
    for (const a of v) {
      const end = a.t + 90;
      let cover = 0;
      for (const x of v) if (x.t >= a.t && x.t < end) cover += Math.min(x.end, end) - x.t;
      if (cover > bestCover) {
        bestCover = cover;
        bestStart = a.t;
      }
    }
    inS = Math.max(0, bestStart - 0.25);
    let last: number | undefined;
    for (const x of v) if (x.t >= bestStart && x.end <= bestStart + 90 && x.end <= maxT) last = x.end;
    outS = last;
  }

  if (inS !== undefined) inS = round2(clamp(inS, 0, maxT));
  if (outS !== undefined) outS = round2(clamp(outS, 0, maxT));
  if (inS !== undefined && outS !== undefined && outS <= inS + 10) outS = undefined;
  return { chorus, inS, outS };
}
