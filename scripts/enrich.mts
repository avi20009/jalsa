/**
 * Build src/data/analysis.json: for every catalog song, find a YouTube upload whose
 * length matches a timed-lyrics (LRCLIB) version, then derive the song's structure
 * (vocal lines, chorus, best part) from those timings. Adds tempo/gain from Deezer.
 *
 *   npm run enrich                       resumable; skips songs already analysed
 *   npm run enrich -- --budget 3000      YouTube quota units to spend (default 6500)
 *   npm run enrich -- --retry-heuristic  also retry songs that only got a heuristic entry
 *   npm run enrich -- --only a,b,c       just these song ids
 *   npm run enrich -- --force            redo everything
 *   npm run enrich -- --cache /some/dir  where raw API responses are cached
 *
 * Only timings are written to the repo. Lyrics text stays in the cache directory.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOG } from "../src/data/catalog.ts";
import { detectStructure, parseLrc, vocalSpans } from "../src/lib/structure.ts";
import type { Analysis, Song } from "../src/lib/types.ts";

// ───────────── args & files ─────────────

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const BUDGET = Number(opt("budget") ?? 6500);
const FORCE = flag("force");
const RETRY_HEURISTIC = flag("retry-heuristic");
const ONLY = opt("only")?.split(",").map((s) => s.trim());
const CACHE = opt("cache") ?? join(tmpdir(), "jalsa-enrich-cache");
const KEY = process.env.YOUTUBE_API_KEY;
const UA = "JALSA/0.1 (personal party app)";
const TOLERANCE = 2.5;

const OUT = new URL("../src/data/analysis.json", import.meta.url);
const RESOLVED = new URL("../src/data/resolved.json", import.meta.url);
const analysis: Record<string, Analysis> = JSON.parse(readFileSync(OUT, "utf8"));
const resolved: Record<string, { yt: string[] }> = JSON.parse(readFileSync(RESOLVED, "utf8"));
for (const d of ["lrclib", "deezer", "yt-search", "yt-video"]) mkdirSync(join(CACHE, d), { recursive: true });

let units = 0;
let budgetHit = false;
const save = () => {
  const sorted = Object.fromEntries(Object.keys(analysis).sort().map((k) => [k, analysis[k]]));
  writeFileSync(OUT, JSON.stringify(sorted) + "\n");
};

// ───────────── text helpers ─────────────

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(feat|ft)\b.*$/, " ")
    .replace(/['’.!?]/g, "")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const JUNK = /\b(remix|jhankar|dubbed|slowed|reverb|lofi|lo fi|8d|karaoke|instrumental|cover|unplugged|reprise|mashup|sped up|nightcore|bass boosted|live|reaction|status|ringtone|1 hour|jukebox|teaser|trailer|shorts|female version|male version|extended|edit|version|loop|acoustic|dj mix|nonstop)\b/;

function junk(text: string, title: string): boolean {
  const t = norm(text);
  const m = t.match(new RegExp(JUNK.source, "g")) ?? [];
  const own = norm(title);
  return m.some((w) => !own.includes(w));
}

function splitArtists(a: string): string[] {
  return a
    .split(/,|&|\/|;| x | and | feat\.? | ft\.? /i)
    .map((s) => norm(s))
    .filter((s) => s.length >= 2);
}

const COMMON_NAMES = new Set(["singh", "kaur", "kumar", "khan", "sharma", "gill", "sandhu", "kakkar", "music", "official", "records"]);

/** Does `other` (an artist string or channel name) mention any of the song's artists? */
function artistOverlap(song: Song, other: string): boolean {
  const o = norm(other);
  const squashed = o.replace(/ /g, "");
  const words = new Set(o.split(" "));
  return splitArtists(song.artist).some(
    (a) =>
      o.includes(a) ||
      squashed.includes(a.replace(/ /g, "")) ||
      a.split(" ").some((w) => w.length >= 5 && !COMMON_NAMES.has(w) && words.has(w)),
  );
}

const titleEq = (a: string, b: string) => norm(a) === norm(b);
/** Does a YouTube title contain the song title as whole words? */
function titleIn(ytTitle: string, songTitle: string): boolean {
  const t = ` ${norm(ytTitle)} `;
  return t.includes(` ${norm(songTitle)} `);
}

const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

async function cachedJson<T>(dir: string, key: string, fetcher: () => Promise<T>): Promise<T> {
  const file = join(CACHE, dir, `${hash(key)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T;
  const value = await fetcher();
  writeFileSync(file, JSON.stringify(value));
  return value;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, retries = 2): Promise<unknown> {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    // Rate limits get a longer, growing back-off and more attempts.
    const limited = r.status === 429 || r.status === 503;
    if (i >= (limited ? 6 : retries)) throw new Error(`${r.status} ${url.split("?")[0]}`);
    await sleep(limited ? 2000 * (i + 1) : 800 * (i + 1));
  }
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

// ───────────── LRCLIB ─────────────

interface LrcCand {
  trackName: string;
  artistName: string;
  duration: number;
  synced: string;
  score: number;
}

interface LrcRow {
  trackName: string;
  artistName: string;
  duration: number;
  syncedLyrics: string | null;
}

async function lrcCandidates(song: Song): Promise<LrcCand[]> {
  const primary = song.artist.split(",")[0].trim();
  const q1 = `https://lrclib.net/api/search?track_name=${encodeURIComponent(song.title)}&artist_name=${encodeURIComponent(primary)}`;
  const q2 = `https://lrclib.net/api/search?track_name=${encodeURIComponent(song.title)}`;
  const rows: LrcRow[] = [
    ...(((await cachedJson("lrclib", q1, () => getJson(q1))) as LrcRow[] | null) ?? []),
    ...(((await cachedJson("lrclib", q2, () => getJson(q2))) as LrcRow[] | null) ?? []),
  ];
  const oneWord = norm(song.title).split(" ").length <= 1;
  const byDur = new Map<number, LrcCand>();
  for (const r of rows) {
    if (!r.syncedLyrics || !r.duration) continue;
    if (!titleEq(r.trackName, song.title)) continue;
    if (junk(r.trackName, song.title) || junk(r.artistName, song.title)) continue;
    const overlap = artistOverlap(song, r.artistName);
    if (!overlap && oneWord) continue;
    const lines = r.syncedLyrics.split("\n").length;
    if (lines < 8) continue;
    const score = (overlap ? 2 : 0) + Math.min(lines, 80) / 80;
    const d = Math.round(r.duration);
    const prev = byDur.get(d);
    if (!prev || score > prev.score)
      byDur.set(d, { trackName: r.trackName, artistName: r.artistName, duration: r.duration, synced: r.syncedLyrics, score });
  }
  const cands = [...byDur.values()].sort((a, b) => b.score - a.score);
  // Without any artist match, only trust a candidate if nothing better exists.
  const strong = cands.filter((c) => c.score >= 2);
  return (strong.length ? strong : cands).slice(0, 6);
}

// ───────────── Deezer ─────────────

async function deezer(song: Song): Promise<{ bpm?: number; gain?: number }> {
  try {
    const primary = song.artist.split(",")[0].trim();
    const q = `https://api.deezer.com/search?q=${encodeURIComponent(`${song.title} ${primary}`)}`;
    const res = (await cachedJson("deezer", q, () => getJson(q))) as {
      data?: { id: number; title: string; artist?: { name: string } }[];
    } | null;
    const hit = res?.data?.find(
      (d) =>
        (titleEq(d.title, song.title) || norm(d.title).startsWith(`${norm(song.title)} `)) &&
        !junk(d.title, song.title) &&
        artistOverlap(song, d.artist?.name ?? ""),
    );
    if (!hit) return {};
    const tu = `https://api.deezer.com/track/${hit.id}`;
    const t = (await cachedJson("deezer", tu, () => getJson(tu))) as { bpm?: number; gain?: number } | null;
    const out: { bpm?: number; gain?: number } = {};
    if (t?.bpm && t.bpm > 40 && t.bpm < 220) out.bpm = Math.round(t.bpm * 10) / 10;
    if (typeof t?.gain === "number" && t.gain !== 0) out.gain = t.gain;
    return out;
  } catch {
    return {};
  }
}

// ───────────── YouTube ─────────────

interface Video {
  id: string;
  title: string;
  channel: string;
  dur: number;
  embeddable: boolean;
}

const API = "https://www.googleapis.com/youtube/v3";

function isoToSeconds(iso: string): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

async function videos(ids: string[]): Promise<Map<string, Video>> {
  const out = new Map<string, Video>();
  const todo: string[] = [];
  for (const id of new Set(ids)) {
    const file = join(CACHE, "yt-video", `${id}.json`);
    if (existsSync(file)) out.set(id, JSON.parse(readFileSync(file, "utf8")));
    else todo.push(id);
  }
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    const u = `${API}/videos?part=snippet,contentDetails,status&id=${chunk.join(",")}&key=${KEY}`;
    units += 1;
    const j = (await getJson(u)) as {
      items?: { id: string; snippet: { title: string; channelTitle: string }; contentDetails: { duration: string }; status: { embeddable: boolean } }[];
    } | null;
    for (const it of j?.items ?? []) {
      const v: Video = {
        id: it.id,
        title: it.snippet.title,
        channel: it.snippet.channelTitle,
        dur: isoToSeconds(it.contentDetails.duration),
        embeddable: it.status.embeddable !== false,
      };
      out.set(it.id, v);
      writeFileSync(join(CACHE, "yt-video", `${it.id}.json`), JSON.stringify(v));
    }
  }
  return out;
}

/** One search.list call (100 units), then durations for every hit (1 unit). */
async function search(q: string, max: number): Promise<Video[]> {
  const key = `${max}:${q}`;
  const file = join(CACHE, "yt-search", `${hash(key)}.json`);
  let ids: string[];
  if (existsSync(file)) ids = JSON.parse(readFileSync(file, "utf8"));
  else {
    if (units + 101 > BUDGET) {
      budgetHit = true;
      return [];
    }
    const u = `${API}/search?part=snippet&type=video&videoEmbeddable=true&maxResults=${max}&q=${encodeURIComponent(q)}&key=${KEY}`;
    units += 100;
    const j = (await getJson(u)) as { items?: { id: { videoId: string } }[] } | null;
    ids = (j?.items ?? []).map((i) => i.id.videoId);
    writeFileSync(file, JSON.stringify(ids));
  }
  const det = await videos(ids);
  return ids.map((id) => det.get(id)).filter((v): v is Video => !!v);
}

const LABELS = [
  "t-series", "tseries", "sony music", "zee music", "saregama", "yrf", "tips", "speed records", "vyrl", "desi melodies",
  "white hill", "times music", "aditya music", "lahari", "sun tv", "think music", "geet mp3", "jass records", "humble music",
  "5911", "brown boys", "run-up", "eros", "universal music", "warner", "venus", "shemaroo", "panorama", "sagahits",
  "intense", "coke studio", "saga music", "wunderbar", "mango music", "junglee", "speed punjabi", "amar audio",
];

function trust(v: Video, song: Song): number {
  const ch = v.channel.toLowerCase();
  if (ch.endsWith(" - topic")) return artistOverlap(song, v.channel.slice(0, -8)) ? 3 : 1.5;
  if (ch.endsWith("vevo")) return 2;
  if (LABELS.some((l) => ch.includes(l))) return 2;
  if (artistOverlap(song, v.channel)) return 2;
  return 0;
}

interface Match {
  video: Video;
  cand: LrcCand;
  score: number;
}

/** Other catalog titles distinctive enough that seeing one in a video title means it's that song. */
const DISTINCT_TITLES = CATALOG.map((s) => norm(s.title)).filter((t) => t.split(" ").length >= 2 || t.length >= 6);

/** Reasons a video can't be this song, whatever its length. */
function wrongSong(v: Video, song: Song): boolean {
  if (!titleIn(v.title, song.title) || junk(v.title, song.title)) return true;
  const own = norm(song.title);
  const vt = ` ${norm(v.title)} `;
  if (DISTINCT_TITLES.some((t) => t !== own && !own.includes(t) && vt.includes(` ${t} `))) return true;
  // Two catalog songs with the same title: the upload must name this song's artist.
  if (CATALOG.some((o) => o.id !== song.id && norm(o.title) === own) && !artistOverlap(song, `${v.title} ${v.channel}`)) return true;
  const lang = /\b(hindi|tamil|telugu|malayalam|kannada)\b/.exec(norm(v.title))?.[1];
  if (lang) {
    if (song.lang === "south" && lang === "hindi") return true;
    if (song.lang !== "south" && lang !== "hindi") return true;
  }
  return false;
}

/** Best timing-compatible upload for a song among some videos. */
function matchSong(song: Song, cands: LrcCand[], vids: Video[]): Match[] {
  const out: Match[] = [];
  for (const v of vids) {
    if (!v.embeddable || !v.dur || wrongSong(v, song)) continue;
    const tr = trust(v, song);
    if (tr === 0) continue;
    const named = artistOverlap(song, `${v.title} ${v.channel}`) ? 0.5 : 0;
    for (const c of cands) {
      const diff = Math.abs(v.dur - c.duration);
      if (diff > TOLERANCE) continue;
      const audio = /\baudio\b|provided to youtube/i.test(v.title) || v.channel.endsWith(" - Topic") ? 0.5 : 0;
      out.push({ video: v, cand: c, score: tr + audio + named + c.score * 0.5 - diff * 0.3 });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Best playable upload when timings can't be used. */
function bestHeuristic(song: Song, vids: Video[]): Video[] {
  return vids
    .filter((v) => v.embeddable && v.dur >= 90 && v.dur <= 540 && !wrongSong(v, song) && trust(v, song) > 0)
    .sort((a, b) => trust(b, song) - trust(a, song));
}

// ───────────── main ─────────────

const songs = CATALOG.filter((s) => {
  if (ONLY && !ONLY.includes(s.id)) return false;
  const have = analysis[s.id];
  if (!have || FORCE) return true;
  return RETRY_HEURISTIC && have.src === "heuristic";
});
console.log(`Analysing ${songs.length} songs (budget ${BUDGET} units, cache ${CACHE}).`);

const lrc = new Map<string, LrcCand[]>();
const dz = new Map<string, { bpm?: number; gain?: number }>();
await pool(songs, 2, async (s) => {
  try {
    lrc.set(s.id, await lrcCandidates(s));
  } catch (e) {
    console.log(`  lrclib failed for ${s.title}: ${(e as Error).message}`);
    lrc.set(s.id, []);
  }
  dz.set(s.id, await deezer(s));
});
const withLrc = songs.filter((s) => lrc.get(s.id)?.length);
console.log(`Timed lyrics found for ${withLrc.length}/${songs.length}.`);

const matched = new Map<string, Match[]>();
const heuristicIds = new Map<string, Video[]>();
const pending = () => songs.filter((s) => !matched.has(s.id));

function write(song: Song) {
  const ms = matched.get(song.id);
  const extra = dz.get(song.id) ?? {};
  if (ms?.length) {
    const top = ms[0];
    const ids = [top.video.id, ...ms.filter((m) => m.video.id !== top.video.id && m.cand === top.cand).map((m) => m.video.id)];
    const yt = [...new Set(ids)].slice(0, 3);
    const dur = top.video.dur;
    const lines = parseLrc(top.cand.synced);
    const st = detectStructure(lines, dur);
    analysis[song.id] = {
      yt,
      dur,
      ...(st.inS !== undefined ? { inS: st.inS } : {}),
      ...(st.outS !== undefined ? { outS: st.outS } : {}),
      ...extra,
      vocals: vocalSpans(lines, dur),
      chorus: st.chorus,
      src: "lrclib",
    };
  } else {
    const taken = new Set(Object.entries(analysis).filter(([id]) => id !== song.id).map(([, a]) => a.yt[0]));
    for (const ms2 of matched.values()) taken.add(ms2[0].video.id);
    const h = heuristicIds.get(song.id)?.filter((v) => !taken.has(v.id));
    if (!h?.length) {
      // A forced redo that finds nothing must not leave the old (possibly wrong) entry behind.
      if (FORCE && analysis[song.id]) {
        delete analysis[song.id];
        save();
      }
      return;
    }
    analysis[song.id] = { yt: h.slice(0, 3).map((v) => v.id), dur: h[0].dur, ...extra, src: "heuristic" };
  }
  save();
}

/** Videos already serving as another song's main upload. One video, one song. */
function usedVideos(except: string): Set<string> {
  const used = new Set<string>();
  for (const [id, ms] of matched) if (id !== except) used.add(ms[0].video.id);
  for (const [id, a] of Object.entries(analysis)) if (id !== except && a.src === "lrclib" && !songs.some((s) => s.id === id)) used.add(a.yt[0]);
  return used;
}

function absorb(vids: Video[], targets: Song[]) {
  // Best-scoring songs claim their video first, so an ambiguous upload goes to the better match.
  const scored = targets
    .filter((s) => !matched.has(s.id))
    .map((s) => ({ s, ms: matchSong(s, lrc.get(s.id) ?? [], vids) }))
    .sort((a, b) => (b.ms[0]?.score ?? -1) - (a.ms[0]?.score ?? -1));
  for (const { s, ms: all } of scored) {
    const used = usedVideos(s.id);
    const ms = all.filter((m) => !used.has(m.video.id));
    if (ms.length) {
      matched.set(s.id, ms);
      console.log(`✓ ${s.title} → ${ms[0].video.title} [${ms[0].video.channel}] ${ms[0].video.dur}s (lrc ${ms[0].cand.duration}s, ${ms[0].cand.artistName})`);
      write(s);
    } else if (!heuristicIds.has(s.id)) {
      const h = bestHeuristic(s, vids);
      if (h.length) heuristicIds.set(s.id, h);
    }
  }
}

if (!KEY) {
  console.log("No YOUTUBE_API_KEY; skipping YouTube matching.");
} else {
  try {
    // Phase A: ids we already have (about 1 unit per 50 videos).
    const known = songs.flatMap((s) => resolved[s.id]?.yt ?? []);
    const det = await videos(known);
    for (const s of songs) {
      const vids = (resolved[s.id]?.yt ?? []).map((id) => det.get(id)).filter((v): v is Video => !!v);
      absorb(vids, [s]);
      if (!matched.has(s.id) && vids.length && !heuristicIds.has(s.id)) {
        const ok = vids.filter((v) => v.embeddable);
        if (ok.length) heuristicIds.set(s.id, ok);
      }
    }
    console.log(`After known ids: ${matched.size} matched, ${units} units.`);

    // Phase A2: every search already cached from earlier runs (free), so reruns are reproducible.
    for (const f of readdirSync(join(CACHE, "yt-search"))) {
      const ids: string[] = JSON.parse(readFileSync(join(CACHE, "yt-search", f), "utf8"));
      const det2 = await videos(ids);
      absorb(ids.map((id) => det2.get(id)).filter((v): v is Video => !!v), pending());
    }
    console.log(`After cached searches: ${matched.size} matched, ${units} units.`);

    // Phase B: one search per artist with 2+ songs left, all titles OR-ed together.
    const byArtist = new Map<string, Song[]>();
    for (const s of pending().filter((x) => lrc.get(x.id)?.length)) {
      const a = s.artist.split(",")[0].trim();
      byArtist.set(a, [...(byArtist.get(a) ?? []), s]);
    }
    for (const [artist, group] of [...byArtist.entries()].filter(([, g]) => g.length >= 2).sort((a, b) => b[1].length - a[1].length)) {
      const left = group.filter((s) => !matched.has(s.id));
      if (left.length < 2) continue;
      const q = `${artist} ${left.map((s) => `"${s.title}"`).join("|")}`;
      absorb(await search(q, 50), left);
      console.log(`  batch "${artist}" → ${left.filter((s) => matched.has(s.id)).length}/${left.length} (${units} units)`);
    }

    // Phase C: single searches, most valuable first.
    const rank = (s: Song) => (lrc.get(s.id)?.length ? 0 : 2) + (resolved[s.id] ? 1 : 0);
    const langOrder = new Map<string, number>();
    const queue = pending()
      .filter((s) => lrc.get(s.id)?.length || !heuristicIds.has(s.id))
      .sort((a, b) => rank(a) - rank(b) || b.energy - a.energy)
      .map((s) => {
        const n = langOrder.get(s.lang) ?? 0;
        langOrder.set(s.lang, n + 1);
        return { s, key: rank(s) * 1000 + n };
      })
      .sort((a, b) => a.key - b.key)
      .map((x) => x.s);
    for (const s of queue) {
      if (matched.has(s.id)) continue;
      const primary = s.artist.split(",")[0].trim();
      const q = lrc.get(s.id)?.length ? `${s.title} ${primary} audio` : `${s.title} ${primary} song`;
      const vids = await search(q, 15);
      if (!vids.length && budgetHit) continue;
      absorb(vids, pending());
      if (!matched.has(s.id)) console.log(`✗ ${s.title}: no timing match (${units} units)`);
    }
  } catch (e) {
    console.log(`Stopped early: ${(e as Error).message}`);
  }
  if (budgetHit) console.log(`Budget reached (${units} units). Run again tomorrow to continue.`);
}

for (const s of songs) if (!matched.has(s.id)) write(s);
save();

const all = CATALOG.map((s) => analysis[s.id]);
const timed = all.filter((a) => a?.src === "lrclib").length;
const heur = all.filter((a) => a?.src === "heuristic").length;
console.log(`\nCoverage: ${timed} timed (lrclib), ${heur} heuristic, ${CATALOG.length - timed - heur} missing. YouTube units this run: ${units}.`);
