"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CATALOG } from "@/data/catalog";
import { fmt } from "@/lib/engine";
import { LANG_BY_ID } from "@/lib/languages";
import { canSearch, hitToSong, type Hit, resolveSong, searchYouTube, videoInfo } from "@/lib/resolve";
import { isPlayable, saveCustomSong } from "@/lib/store";
import type { Song } from "@/lib/types";
import { parseYouTubeId } from "@/lib/youtube";

export function SearchSheet({
  open,
  onClose,
  onPick,
  playNextLabel = "Play next",
}: {
  open: boolean;
  onClose: () => void;
  onPick: (song: Song, how: "next" | "end") => void;
  playNextLabel?: string;
}) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<boolean | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    canSearch().then(setSearch);
    const t = setTimeout(() => input.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const local = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    return CATALOG.filter(
      (s) => s.title.toLowerCase().includes(term) || s.artist.toLowerCase().includes(term),
    ).slice(0, 6);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    const id = parseYouTubeId(term);
    if (!id && (!search || term.length < 3)) return;
    let cancelled = false;
    const t = setTimeout(
      async () => {
        setBusy(true);
        if (id) {
          const { hit, error: err } = await videoInfo(id);
          if (cancelled) return;
          setResult({ q: term, hits: hit ? [hit] : [] });
          if (!hit)
            setError(
              err === "embed_blocked"
                ? "The owner blocked this video from playing on other sites. Try another upload."
                : "Couldn't find that video.",
            );
        } else {
          const res = await searchYouTube(term);
          if (cancelled) return;
          setResult({ q: term, hits: res.hits });
          if (res.error === "quota") setError("YouTube's daily search limit is used up. It resets tomorrow. Pasting links still works.");
          else if (res.error) setError("Search failed. Try again in a moment.");
        }
        setBusy(false);
      },
      id ? 0 : 450,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, search, open]);

  if (!open) return null;
  const hits = result.q === q.trim() ? result.hits : [];

  const pickHit = (hit: Hit, how: "next" | "end") => {
    const song = hitToSong(hit);
    saveCustomSong(song);
    onPick(song, how);
    setAdded(song.id);
    setTimeout(() => setAdded(null), 1600);
  };

  const pickLocal = async (song: Song, how: "next" | "end") => {
    if (!isPlayable(song)) {
      setBusy(true);
      const ok = await resolveSong(song);
      setBusy(false);
      if (!ok) {
        setError(search ? "Couldn't find a playable video for that one." : "That song needs YouTube search, which isn't set up yet.");
        return;
      }
    }
    onPick(song, how);
    setAdded(song.id);
    setTimeout(() => setAdded(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-void/70 backdrop-blur-sm md:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Add a song"
        onClick={(e) => e.stopPropagation()}
        className="rise flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-panel shadow-2xl md:rounded-3xl"
      >
        <div className="flex items-center gap-3 border-b border-white/10 p-4">
          <span className="text-2xl">🔎</span>
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setError(null);
            }}
            placeholder={search === false ? "Paste a YouTube link, or search JALSA's list" : "Search any song, or paste a YouTube link"}
            className="h-12 flex-1 bg-transparent text-lg text-white placeholder:text-white/35 focus:outline-none"
          />
          <button onClick={onClose} className="rounded-xl px-3 py-2 text-white/60 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="scrollbar-thin flex-1 overflow-y-auto p-3">
          {search === false && (
            <p className="mb-3 rounded-2xl bg-white/5 px-4 py-3 text-sm text-white/60">
              YouTube search isn&apos;t set up yet (no API key), so you can paste YouTube links or pick from JALSA&apos;s list.
            </p>
          )}
          {error && <p className="mb-3 rounded-2xl bg-hot/15 px-4 py-3 text-sm text-hot">{error}</p>}

          {local.length > 0 && (
            <>
              <Label>In JALSA&apos;s list</Label>
              {local.map((s) => (
                <Row
                  key={s.id}
                  title={s.title}
                  sub={s.artist}
                  color={LANG_BY_ID[s.lang].color}
                  added={added === s.id}
                  onNext={() => pickLocal(s, "next")}
                  onEnd={() => pickLocal(s, "end")}
                  nextLabel={playNextLabel}
                />
              ))}
            </>
          )}

          {(hits.length > 0 || busy) && <Label>{busy ? "Searching…" : "From YouTube"}</Label>}
          {hits.map((h) => (
            <Row
              key={h.id}
              title={h.title}
              sub={`${h.channel}${h.dur ? ` · ${fmt(h.dur)}` : ""}`}
              thumb={h.thumb}
              added={added === `yt-${h.id}`}
              onNext={() => pickHit(h, "next")}
              onEnd={() => pickHit(h, "end")}
              nextLabel={playNextLabel}
            />
          ))}

          {!busy && q.trim().length >= 3 && !local.length && !hits.length && !error && search && (
            <p className="px-4 py-8 text-center text-white/50">Nothing found. Try the song name plus the singer.</p>
          )}
          {q.trim().length < 2 && (
            <p className="px-4 py-8 text-center text-white/40">Try “Tauba Tauba”, “Chogada”, or paste youtube.com/watch?v=…</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="px-2 pb-2 pt-3 font-display text-[10px] uppercase tracking-[0.25em] text-white/40">{children}</div>;
}

function Row({
  title,
  sub,
  thumb,
  color,
  added,
  onNext,
  onEnd,
  nextLabel,
}: {
  title: string;
  sub: string;
  thumb?: string;
  color?: string;
  added: boolean;
  onNext: () => void;
  onEnd: () => void;
  nextLabel: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-white/5">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="h-12 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{title}</div>
        <div className="truncate text-sm text-white/50">{sub}</div>
      </div>
      {added ? (
        <span className="px-3 text-sm font-bold text-ice">Added ✓</span>
      ) : (
        <div className="flex shrink-0 gap-2">
          <button onClick={onNext} className="rounded-xl bg-hot px-3 py-2 text-sm font-bold text-ink hover:brightness-110">
            {nextLabel}
          </button>
          <button onClick={onEnd} className="rounded-xl border border-white/20 px-3 py-2 text-sm font-semibold text-white/80 hover:border-white/50">
            Add
          </button>
        </div>
      )}
    </div>
  );
}
