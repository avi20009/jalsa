/**
 * Measure the tempo (BPM) of every catalog song from its 30-second iTunes preview.
 *
 *   npm run tempo            (only songs not measured yet)
 *   npm run tempo -- --force (measure everything again)
 *
 * Needs ffmpeg. Only the measured numbers are saved, to src/data/tempo.json.
 * No API key, no YouTube quota.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { CATALOG } from "../src/data/catalog.ts";
import { decode, estimateTempo, onsetEnvelope } from "./tempo-lib.mts";

const FILE = new URL("../src/data/tempo.json", import.meta.url);
const ANALYSIS = new URL("../src/data/analysis.json", import.meta.url);
const force = process.argv.includes("--force");

type Entry = { bpm: number; conf: number; src: "itunes" | "deezer"; track: string };
const out: Record<string, Entry> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const analysis: Record<string, { dur?: number }> = JSON.parse(readFileSync(ANALYSIS, "utf8"));

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const BAD = /remix|lofi|lo-fi|slowed|reverb|reprise|unplugged|acoustic|instrumental|karaoke|cover|mashup|version|live|sped up/i;

interface ITunes {
  trackName: string;
  artistName: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}

async function search(term: string, country: string): Promise<ITunes[]> {
  const q = new URLSearchParams({ term, entity: "song", limit: "15", country });
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(`https://itunes.apple.com/search?${q}`);
    if (r.status === 403 || r.status === 429) {
      await new Promise((res) => setTimeout(res, 15000));
      continue;
    }
    if (!r.ok) return [];
    return ((await r.json()) as { results: ITunes[] }).results;
  }
  return [];
}

/** Backup source: Deezer's 30-second previews (no key needed). */
async function deezerPreview(title: string, artists: string[], rawTitle: string, rawArtist: string): Promise<{ url: string; track: string } | null> {
  const q = `artist:"${rawArtist.split(",")[0].trim()}" track:"${rawTitle}"`;
  for (const query of [q, `${rawTitle} ${rawArtist.split(",")[0]}`]) {
    try {
      const r = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=15`);
      if (!r.ok) continue;
      const j = (await r.json()) as { data?: { title: string; artist: { name: string }; preview?: string }[] };
      const hit = (j.data ?? []).find((d) => {
        if (!d.preview || BAD.test(d.title)) return false;
        const tn = norm(d.title);
        const an = norm(d.artist.name);
        return tn.includes(title) && artists.some((a) => an.includes(a) || a.includes(an));
      });
      if (hit?.preview) return { url: hit.preview, track: `${hit.title} / ${hit.artist.name}` };
    } catch {
      // try the next query
    }
  }
  return null;
}

const todo = CATALOG.filter((s) => force || !out[s.id]);
console.log(`${todo.length} songs to measure.`);
let done = 0;
for (const song of todo) {
  const title = norm(song.title);
  const artists = song.artist.split(",").map((a) => norm(a)).filter(Boolean);
  const wantRemix = /remix/i.test(song.title);
  const dur = analysis[song.id]?.dur;
  let pick: ITunes | undefined;
  for (const country of ["IN", "US"]) {
    const results = await search(`${song.title} ${song.artist.split(",")[0]}`, country);
    const ok = results.filter((r) => {
      if (!r.previewUrl) return false;
      if (!wantRemix && BAD.test(r.trackName)) return false;
      const tn = norm(r.trackName);
      if (!(tn === title || tn.startsWith(title + " ") || tn.includes(title))) return false;
      const an = norm(r.artistName);
      return artists.some((a) => an.includes(a) || a.includes(an));
    });
    // Prefer the version whose length matches the YouTube upload we play.
    ok.sort((a, b) => {
      const da = dur && a.trackTimeMillis ? Math.abs(a.trackTimeMillis / 1000 - dur) : 999;
      const db = dur && b.trackTimeMillis ? Math.abs(b.trackTimeMillis / 1000 - dur) : 999;
      return da - db;
    });
    pick = ok[0];
    if (pick) break;
    await new Promise((res) => setTimeout(res, 1500));
  }
  if (!pick) {
    const dz = await deezerPreview(title, artists, song.title, song.artist);
    if (!dz) {
      console.log(`✗ ${song.title}: no preview found`);
    } else {
      try {
        const est = estimateTempo(onsetEnvelope(await decode(dz.url)));
        out[song.id] = { bpm: est.bpm, conf: Math.round(est.confidence * 100) / 100, src: "deezer", track: dz.track.slice(0, 90) };
        writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
        done += 1;
        console.log(`✓ ${song.title.padEnd(28)} ${est.bpm.toFixed(1).padStart(6)} BPM  conf ${est.confidence.toFixed(2)}  (Deezer: ${dz.track.slice(0, 40)})`);
      } catch (e) {
        console.log(`✗ ${song.title}: ${(e as Error).message}`);
      }
    }
  } else {
    try {
      const est = estimateTempo(onsetEnvelope(await decode(pick.previewUrl!)));
      out[song.id] = { bpm: est.bpm, conf: Math.round(est.confidence * 100) / 100, src: "itunes", track: `${pick.trackName} / ${pick.artistName}`.slice(0, 90) };
      writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
      done += 1;
      console.log(`✓ ${song.title.padEnd(28)} ${est.bpm.toFixed(1).padStart(6)} BPM  conf ${est.confidence.toFixed(2)}  (${pick.trackName.slice(0, 40)})`);
    } catch (e) {
      console.log(`✗ ${song.title}: ${(e as Error).message}`);
    }
  }
  // iTunes allows roughly 20 searches a minute.
  await new Promise((res) => setTimeout(res, 3000));
}
console.log(`Done. Measured ${done} songs; ${Object.keys(out).length} total in tempo.json.`);
