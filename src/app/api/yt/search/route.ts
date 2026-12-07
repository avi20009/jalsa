import { hasKey, rankForSong, searchVideos } from "@/lib/ytApi";

/**
 * GET /api/yt/search?q=...            free search (for the search box)
 * GET /api/yt/search?title=..&artist=..  find the best videos for a known song
 */
export async function GET(request: Request) {
  if (!hasKey()) {
    return Response.json({ error: "no_key" }, { status: 503 });
  }
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
  const title = (url.searchParams.get("title") ?? "").trim().slice(0, 120);
  const artist = (url.searchParams.get("artist") ?? "").trim().slice(0, 120);

  try {
    if (title) {
      const hits = await searchVideos(`${title} ${artist.split(",")[0]} song`, 8);
      return Response.json({ hits: rankForSong(hits, title, artist).slice(0, 3) });
    }
    if (q.length < 2) return Response.json({ hits: [] });
    const hits = await searchVideos(q, 10);
    return Response.json({ hits });
  } catch (err) {
    const message = err instanceof Error ? err.message : "error";
    const status = message === "quota" ? 429 : 502;
    return Response.json({ error: message }, { status });
  }
}
