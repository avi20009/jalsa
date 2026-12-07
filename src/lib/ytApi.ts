/** Server-only helpers for the YouTube Data API v3. The key never reaches the browser. */

export interface VideoHit {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  dur: number;
  views: number;
}

const API = "https://www.googleapis.com/youtube/v3";

export function hasKey(): boolean {
  return !!process.env.YOUTUBE_API_KEY;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** ISO 8601 duration (PT3M45S) to seconds. */
function isoToSeconds(iso: string): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

const cache = new Map<string, { at: number; hits: VideoHit[] }>();
const TTL = 1000 * 60 * 60 * 12;

export async function searchVideos(q: string, max = 8): Promise<VideoHit[]> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("no_key");
  const cacheKey = `${max}:${q.toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL) return hit.hits;

  const search = new URL(`${API}/search`);
  search.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    videoSyndicated: "true",
    maxResults: String(Math.min(15, max)),
    q,
    key,
  }).toString();
  const sr = await fetch(search, { cache: "no-store" });
  if (!sr.ok) throw new Error(sr.status === 403 ? "quota" : `search_${sr.status}`);
  const sj = (await sr.json()) as {
    items?: { id: { videoId: string }; snippet: { title: string; channelTitle: string; thumbnails: { medium?: { url: string } } } }[];
  };
  const items = sj.items ?? [];
  if (!items.length) return [];

  const ids = items.map((i) => i.id.videoId).join(",");
  const details = new URL(`${API}/videos`);
  details.search = new URLSearchParams({ part: "contentDetails,statistics,status", id: ids, key }).toString();
  const dr = await fetch(details, { cache: "no-store" });
  const dj = dr.ok
    ? ((await dr.json()) as {
        items?: { id: string; contentDetails: { duration: string }; statistics?: { viewCount?: string }; status?: { embeddable?: boolean } }[];
      })
    : { items: [] };
  const byId = new Map((dj.items ?? []).map((d) => [d.id, d]));

  const hits: VideoHit[] = items
    .filter((i) => byId.get(i.id.videoId)?.status?.embeddable !== false)
    .map((i) => {
      const d = byId.get(i.id.videoId);
      return {
        id: i.id.videoId,
        title: decodeEntities(i.snippet.title),
        channel: decodeEntities(i.snippet.channelTitle),
        thumb: i.snippet.thumbnails.medium?.url ?? `https://i.ytimg.com/vi/${i.id.videoId}/mqdefault.jpg`,
        dur: d ? isoToSeconds(d.contentDetails.duration) : 0,
        views: Number(d?.statistics?.viewCount ?? 0),
      };
    });

  cache.set(cacheKey, { at: Date.now(), hits });
  return hits;
}

const JUNK = /\b(slowed|reverb|8d|lofi|lo-fi|karaoke|instrumental|cover|teaser|trailer|making|reaction|status|whatsapp|1 hour|jukebox|mashup|ringtone|shorts?)\b/i;

/** Pick the best videos for a known song: real versions, sensible length, popular. */
export function rankForSong(hits: VideoHit[], title: string, artist: string): VideoHit[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const t = norm(title);
  // The song name has to appear as whole words ("Softly" must not match "Softly-ish").
  const titleRe = new RegExp(`(^| )${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`);
  const firstArtist = norm(artist.split(",")[0]);
  const oneWord = !t.includes(" ");
  const wantsRemix = /remix/i.test(title);
  return hits
    .map((h) => {
      const ht = h.title.toLowerCase();
      const hasArtist = norm(h.title).includes(firstArtist) || norm(h.channel).includes(firstArtist);
      let score = Math.log10(h.views + 10);
      if (titleRe.test(norm(h.title))) score += 4;
      else score -= 10;
      if (hasArtist) score += 1;
      else if (oneWord) score -= 4;
      if (JUNK.test(ht)) score -= 6;
      if (!wantsRemix && /remix/.test(ht)) score -= 3;
      if (/official|full video|video song|lyrical|audio/.test(ht)) score += 1;
      if (h.dur < 100 || h.dur > 540) score -= 4;
      return { h, score };
    })
    .sort((a, b) => b.score - a.score)
    .filter((x) => x.score > 0)
    .map((x) => x.h);
}
