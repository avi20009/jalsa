/**
 * Find YouTube videos for every catalog song that doesn't have one yet, and
 * save them into src/data/resolved.json so the app never has to search for them.
 *
 *   npm run resolve            (up to 90 songs, about 9,000 of the 10,000 free daily units)
 *   npm run resolve -- 30      (only 30 songs)
 *
 * Needs YOUTUBE_API_KEY in .env.local.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { CATALOG } from "../src/data/catalog.ts";
import { rankForSong, searchVideos } from "../src/lib/ytApi.ts";

const FILE = new URL("../src/data/resolved.json", import.meta.url);
const limit = Number(process.argv[2] ?? 90);

if (!process.env.YOUTUBE_API_KEY) {
  console.error("No YOUTUBE_API_KEY found. Put it in .env.local first (see README).");
  process.exit(1);
}

const resolved: Record<string, { yt: string[]; dur?: number }> = JSON.parse(readFileSync(FILE, "utf8"));
const todo = CATALOG.filter((s) => !resolved[s.id]?.yt?.length).slice(0, limit);
console.log(`${todo.length} songs to look up (${CATALOG.length - todo.length} already done).`);

let found = 0;
for (const song of todo) {
  try {
    const hits = rankForSong(await searchVideos(`${song.title} ${song.artist.split(",")[0]} song`, 8), song.title, song.artist);
    if (hits.length) {
      resolved[song.id] = { yt: hits.slice(0, 3).map((h) => h.id), dur: hits[0].dur };
      found += 1;
      console.log(`✓ ${song.title} → ${hits[0].title}`);
    } else {
      console.log(`✗ ${song.title}: nothing good found`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`✗ ${song.title}: ${msg}`);
    if (msg === "quota") {
      console.log("Daily YouTube quota used up. Run again tomorrow to continue.");
      break;
    }
  }
  writeFileSync(FILE, JSON.stringify(resolved, null, 2) + "\n");
}
console.log(`Done. Found ${found} new songs.`);
