/**
 * GET /api/yt/info?id=VIDEO_ID
 * Looks up a video's title through YouTube's public oEmbed endpoint. No API key
 * needed, so pasting a link works even before search is set up. A 401 from
 * oEmbed means the owner blocked embedding.
 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    return Response.json({ error: "bad_id" }, { status: 400 });
  }
  const target = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${id}`,
  )}`;
  const r = await fetch(target, { cache: "no-store" });
  if (r.status === 401 || r.status === 403) {
    return Response.json({ error: "embed_blocked" }, { status: 422 });
  }
  if (!r.ok) return Response.json({ error: "not_found" }, { status: 404 });
  const j = JSON.parse(await r.text()) as { title: string; author_name: string };
  return Response.json({
    id,
    title: j.title,
    channel: j.author_name,
    thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
  });
}
