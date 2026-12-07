"use client";

import { resolvedFor, saveResolved } from "./store";
import type { Song } from "./types";

export interface Hit {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  dur?: number;
  views?: number;
}

let searchAvailable: boolean | null = null;

export async function canSearch(): Promise<boolean> {
  if (searchAvailable !== null) return searchAvailable;
  try {
    const r = await fetch("/api/yt/status", { cache: "no-store" });
    searchAvailable = r.ok && ((await r.json()) as { search: boolean }).search;
  } catch {
    searchAvailable = false;
  }
  return searchAvailable;
}

const inflight = new Map<string, Promise<boolean>>();

/** Find YouTube videos for a catalog song (once; remembered in the browser). */
export function resolveSong(song: Song): Promise<boolean> {
  if (song.yt?.length || resolvedFor(song.id)?.yt.length) return Promise.resolve(true);
  const existing = inflight.get(song.id);
  if (existing) return existing;
  const job = (async () => {
    if (!(await canSearch())) return false;
    const params = new URLSearchParams({ title: song.title, artist: song.artist });
    const r = await fetch(`/api/yt/search?${params}`);
    if (!r.ok) return false;
    const { hits } = (await r.json()) as { hits: Hit[] };
    if (!hits?.length) return false;
    saveResolved(song.id, { yt: hits.map((h) => h.id), dur: hits[0].dur });
    return true;
  })()
    .catch(() => false)
    .finally(() => inflight.delete(song.id));
  inflight.set(song.id, job);
  return job;
}

/** Resolve a list with a small concurrency limit. Calls onProgress as it goes. */
export async function resolveMany(
  songs: Song[],
  onProgress?: (done: number, total: number) => void,
  concurrency = 4,
): Promise<void> {
  let done = 0;
  let next = 0;
  const total = songs.length;
  const worker = async () => {
    while (next < songs.length) {
      const song = songs[next++];
      await resolveSong(song);
      done += 1;
      onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, songs.length) }, worker));
}

export async function searchYouTube(q: string): Promise<{ hits: Hit[]; error?: string }> {
  const r = await fetch(`/api/yt/search?q=${encodeURIComponent(q)}`);
  const j = (await r.json().catch(() => ({}))) as { hits?: Hit[]; error?: string };
  if (!r.ok) return { hits: [], error: j.error ?? "error" };
  return { hits: j.hits ?? [] };
}

export async function videoInfo(id: string): Promise<{ hit?: Hit; error?: string }> {
  const r = await fetch(`/api/yt/info?id=${encodeURIComponent(id)}`);
  const j = (await r.json().catch(() => ({}))) as Hit & { error?: string };
  if (!r.ok) return { error: j.error ?? "not_found" };
  return { hit: j };
}

/** Turn a YouTube result into a song we can queue. */
export function hitToSong(hit: Hit): Song {
  const clean = hit.title
    .replace(/\(.*?(official|video|lyric|audio|full|song|4k|hd).*?\)|\[.*?\]/gi, "")
    .replace(/\|.*$/, "")
    .trim();
  const [maybeArtist, maybeTitle] = clean.includes(" - ") ? clean.split(" - ", 2) : [hit.channel, clean];
  return {
    id: `yt-${hit.id}`,
    title: (maybeTitle || clean || hit.title).slice(0, 80),
    artist: (maybeArtist || hit.channel).replace(/VEVO$/i, "").slice(0, 60),
    lang: "english",
    moods: [],
    energy: 4,
    yt: [hit.id],
    dur: hit.dur,
    custom: true,
  };
}
