/**
 * Audit every song's YouTube ids: is each video really this song, by this
 * artist, in this language, still online and allowed to embed?
 *
 *   npm run audit            report only
 *   npm run audit -- --fix   remove bad ids (and drop songs with nothing left)
 *
 * Uses YouTube's free oEmbed endpoint (no API key, no quota).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CATALOG } from "../src/data/catalog.ts";
import type { Song } from "../src/lib/types.ts";

const FIX = process.argv.includes("--fix");
const AN_FILE = new URL("../src/data/analysis.json", import.meta.url);
const RS_FILE = new URL("../src/data/resolved.json", import.meta.url);

type Entry = { yt: string[]; dur?: number; src?: string; [k: string]: unknown };
const analysis: Record<string, Entry> = JSON.parse(readFileSync(AN_FILE, "utf8"));
const resolved: Record<string, Entry> = JSON.parse(readFileSync(RS_FILE, "utf8"));

// Spelling variants YouTube uploads use for some catalog titles.
export const ALIASES: Record<string, string[]> = {
  "lollipop-lagelu": ["lollypop lagelu", "lollypop lageli", "lolly pop lageli", "lollipop lageli"],
  laembadgini: ["lambadgini", "laembadgini", "lambadgini"],
  "goat-diljit": ["goat"],
  "kya-baat-ay": ["kya baat aa", "kya baat hai"],
  "dilliwaali-girlfriend": ["dilliwali girlfriend", "dilli wali girlfriend"],
  "gur-nalo-ishq-mitha": ["gur nalon ishq mitha", "gur naalo ishq mitha", "gur nalo ishq mittha"],
  "tamma-tamma": ["tamma tamma"],
  "why-this-kolaveri": ["why this kolaveri", "kolaveri di"],
  "oo-antava": ["oo antava"],
  "inkem-inkem": ["inkem inkem"],
  "its-the-time-to-disco": ["its the time to disco", "it s the time to disco"],
  "dard-e-disco": ["dard e disco"],
  "52-gaj-ka-daman": ["52 gaj ka daman", "52 gaj ka daaman"],
  "3-peg": ["3 peg", "three peg"],
  "mehndi-laga-ke-rakhna": ["mehndi laga ke rakhna"],
  "chura-ke-dil-mera": ["chura ke dil mera"],
  "tune-maari-entriyaan": ["tune maari entriyaan", "tune mari entriyaan"],
  "ramuloo-ramulaa": ["ramuloo ramulaa", "ramulo ramula"],
  "raate-diya-butayi-ke": ["raate diya butayi ke", "rate diya butaai ke"],
  "dholida": ["dholida"],
  "naatu-naatu": ["naatu naatu"],
  "hips-dont-lie": ["hips don t lie", "hips dont lie"],
  "cant-stop-the-feeling": ["can t stop the feeling", "cant stop the feeling"],
  "dont-start-now": ["don t start now", "dont start now"],
  "gods-plan": ["god s plan", "gods plan"],
  "admirin-you": ["admirin you", "admiring you"],
  "coca-cola-tu": ["coca cola"],
};

// Words that can stand in for the singer's name: film names, stars, composers on official uploads.
const CONTEXT: Record<string, string[]> = {
  dholida: ["gangubai", "sanjay leela bhansali"],
  shubhaarambh: ["kai po che", "sushant", "amit trivedi"],
  "dilliwaali-girlfriend": ["yeh jawaani hai deewani", "yjhd"],
  "badtameez-dil": ["yeh jawaani hai deewani"],
  "balam-pichkari": ["yeh jawaani hai deewani"],
  "london-thumakda": ["queen"],
  "gallan-goodiyaan": ["dil dhadakne do"],
  "munni-badnaam": ["dabangg"],
  "tum-hi-ho": ["aashiqui 2"],
  "ramuloo-ramulaa": ["ala vaikunthapurramuloo"],
  "butta-bomma": ["ala vaikunthapurramuloo"],
  "oo-antava": ["pushpa"],
  "udi-udi-jaye": ["raees"],
  "gori-radha-ne-kalo-kaan": ["wrong side raju", "kirtidan"],
};

// Words that must appear in the title (to tell same-titled songs apart).
const REQUIRE: Record<string, string[]> = {
  "kamariya-stree": ["stree", "aastha gill", "divya kumar"],
  "kamariya-mitron": ["mitron", "jackky", "darshan raval"],
  "koi-mil-gaya": ["kuch kuch hota hai", "kkhh"],
};

const TRUSTED_LABELS = [
  "t series", "sony music india", "sonymusicindiavevo", "zee music company", "yrf", "saregama music",
  "tips official", "speed records", "times music", "eros now music", "venus", "shemaroo", "aditya music",
  "sony music south", "sony music malayalam", "sony music marathi", "sony music punjabi", "lahari music", "t series telugu", "sun tv", "think music india", "mango music",
  "desi melodies", "white hill music", "geet mp3", "jjust music", "crown records", "panorama music",
  "coke studio pakistan", "coke studio", "ishtar music", "wunderbar films", "zee music south",
  "tips music", "universal music india", "the doorbeen", "sachet parampara", "red ribbon musik",
  "zee music gujarati", "dm desi melodies", "t series bollywood classic", "t series tamil", "intense",
  "drake media", "major lazer official", "stmpd rcrds", "dharma productions", "aditya music playback",
  "saregama music", "sony music", "tips official", "speed records", "t series bollywood classics", "humble music",
];

const JUNK =
  /\b(remix|remixed|slowed|reverb|lofi|lo fi|8d|cover|covered|karaoke|instrumental|unplugged|reprise|mashup|jhankar|nightcore|sped up|bass boosted|reaction|teaser|trailer|making of|behind the scenes|remake|recreated|reloaded|female version|sad version|ringtone|status|shorts|dance cover|live performance|concert|1 hour|loop|whatsapp|tutorial|lesson|piano)\b/;

export function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const compact = (s: string) => norm(s).replace(/ /g, "");
const hasWords = (hay: string, needle: string) => needle.length > 0 && ` ${hay} `.includes(` ${needle} `);

function artistsOf(song: Song): string[] {
  const parts = song.artist
    .split(/,|&| x | feat\.? | ft\.? /i)
    .map(norm)
    .filter((a) => a.length >= 3);
  const extra: string[] = [];
  for (const a of parts) {
    const words = a.split(" ");
    if (words[0].length >= 5) extra.push(words[0]);
    const last = words[words.length - 1];
    if (words.length > 1 && last.length >= 6) extra.push(last);
  }
  return [...new Set([...parts, ...extra])];
}

export interface Verdict {
  ok: boolean;
  reason: string;
}

export function judge(song: Song, title: string, channel: string): Verdict {
  const T = norm(title);
  const C = norm(channel);
  const variants = [song.title, ...(ALIASES[song.id] ?? [])].map(norm);
  const titleOk = variants.some((v) => hasWords(T, v) || (v.replace(/ /g, "").length >= 5 && compact(title).includes(v.replace(/ /g, ""))));
  if (!titleOk) return { ok: false, reason: "different song title" };
  const want = norm(song.title);
  const junk = T.match(JUNK);
  if (junk && !want.includes(junk[1])) return { ok: false, reason: `"${junk[1]}" version` };
  if (/\b2 0\b/.test(T) && !/\b2 0\b/.test(want)) return { ok: false, reason: "2.0 remake" };
  const req = REQUIRE[song.id];
  if (req && !req.some((w) => hasWords(T, w))) return { ok: false, reason: `missing "${req.join("/")}" (same-titled other song)` };

  if (song.lang === "south" && /\bhindi\b/.test(T)) return { ok: false, reason: "Hindi dub of a South song" };
  if (song.lang !== "south" && song.lang !== "english" && /\b(telugu|tamil|kannada|malayalam)\b/.test(T))
    return { ok: false, reason: "South-language version" };
  if (song.lang === "english" && /\b(hindi|punjabi) (version|cover)\b/.test(T)) return { ok: false, reason: "desi version of an English song" };

  const artists = artistsOf(song);
  const inChannel = artists.some((a) => hasWords(C, a) || compact(channel).includes(a.replace(/ /g, "")));
  const inTitle = artists.some((a) => hasWords(T, a) || compact(title).includes(a.replace(/ /g, "")));
  const context = (CONTEXT[song.id] ?? []).some((w) => hasWords(T, norm(w)));
  const label = TRUSTED_LABELS.includes(C) || /vevo$/.test(C.replace(/ /g, ""));
  const topic = / topic$/.test(C) && C !== "topic";
  // The upload must come from an official place: a label, VEVO, an artist "- Topic"
  // channel, or the singer's own channel. Lyric/fan/8D channels don't count.
  const official = label || topic || inChannel;
  if (!official) return { ok: false, reason: `unofficial channel "${channel}"` };
  if (topic && !inChannel) return { ok: false, reason: `"- Topic" channel of a different artist ("${channel}")` };
  if (inTitle || inChannel) return { ok: true, reason: "title + artist, official channel" };
  if (context) return { ok: true, reason: "title + film/context, official label" };
  const oneWord = !want.includes(" ") || want.replace(/ /g, "").length <= 5;
  if (oneWord) return { ok: false, reason: "short title and no matching artist (likely another song)" };
  return { ok: true, reason: "title + official label" };
}

// ───────── oEmbed ─────────

interface Info {
  status: number;
  title?: string;
  author?: string;
}
const infoCache = new Map<string, Info>();
async function oembed(id: string): Promise<Info> {
  const hit = infoCache.get(id);
  if (hit) return hit;
  let info: Info;
  try {
    const u = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const r = await fetch(u);
    if (!r.ok) info = { status: r.status };
    else {
      const j = JSON.parse(await r.text()) as { title: string; author_name: string };
      info = { status: 200, title: j.title, author: j.author_name };
    }
  } catch {
    info = { status: 0 };
  }
  infoCache.set(id, info);
  return info;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

export async function checkId(song: Song, id: string): Promise<Verdict & { title?: string; author?: string }> {
  const info = await oembed(id);
  if (info.status === 401 || info.status === 403) return { ok: false, reason: "embedding blocked" };
  if (info.status === 404 || info.status === 400) return { ok: false, reason: "video gone/private" };
  if (info.status !== 200) return { ok: false, reason: `oembed error ${info.status}` };
  return { ...judge(song, info.title!, info.author!), title: info.title, author: info.author };
}

// ───────── main ─────────

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const ids = new Set<string>();
  for (const s of CATALOG) {
    for (const id of analysis[s.id]?.yt ?? []) ids.add(id);
    for (const id of resolved[s.id]?.yt ?? []) ids.add(id);
  }
  await pool([...ids], 6, async (id) => void (await oembed(id)));

  let good = 0;
  let fixed = 0;
  let removed = 0;
  let bad = 0;
  for (const song of CATALOG) {
    const lines: string[] = [];
    let changed = false;
    let any = false;
    for (const [name, store] of [["analysis", analysis], ["resolved", resolved]] as const) {
      const e = store[song.id];
      if (!e?.yt?.length) continue;
      any = true;
      const keep: string[] = [];
      for (const id of e.yt) {
        const v = await checkId(song, id);
        if (v.ok) keep.push(id);
        else {
          bad += 1;
          lines.push(`  ✗ ${name} ${id}: ${v.reason}${v.title ? ` — "${v.title}" / ${v.author}` : ""}`);
        }
      }
      if (keep.length !== e.yt.length) {
        changed = true;
        if (FIX) {
          if (keep.length) {
            // Timings belong to yt[0]; if the first id changed, they no longer apply.
            if (name === "analysis" && keep[0] !== e.yt[0]) {
              for (const k of ["inS", "outS", "vocals", "chorus"]) delete e[k];
              e.src = "heuristic";
            }
            e.yt = keep;
          } else delete store[song.id];
        }
      }
    }
    if (!any) continue;
    const left = (analysis[song.id]?.yt?.length ?? 0) + (resolved[song.id]?.yt?.length ?? 0);
    if (!changed) {
      good += 1;
      console.log(`GOOD     ${song.id}`);
    } else if (FIX && left === 0) {
      removed += 1;
      console.log(`REMOVED  ${song.id}  (${song.title} — ${song.artist})`);
    } else {
      fixed += 1;
      console.log(`${FIX ? "FIXED  " : "BAD    "}  ${song.id}  (${song.title} — ${song.artist})`);
    }
    for (const l of lines) console.log(l);
  }
  if (FIX) {
    writeFileSync(AN_FILE, JSON.stringify(analysis));
    writeFileSync(RS_FILE, JSON.stringify(resolved, null, 2) + "\n");
  }
  console.log(`\n${good} good, ${fixed} ${FIX ? "fixed" : "with bad ids"}, ${removed} removed, ${bad} bad ids${FIX ? " (fixed)" : ""}.`);
  if (!FIX && bad > 0) process.exitCode = 1;
}
