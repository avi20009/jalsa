"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { lyricGrid } from "@/lib/beat";
import { fmt, type Position } from "@/lib/engine";
import type { Cue } from "@/lib/types";
import { Label } from "./ui";

/**
 * The song's real beat grid, a page of bars at a time. Every column is one beat of the
 * song that's playing, timed from the player's clock each frame, so it pauses, seeks and
 * changes song with the music. The rows are real data, not decoration:
 *   Beat   – every beat, bar lines brighter
 *   Vocals – someone is singing on this beat
 *   Chorus – this beat is inside a chorus
 *   Mix    – the blend into the next song, and the beat it drops on
 * Click any beat to jump there.
 */

type Lock = "bar" | "beat" | "tempo";

interface SongGrid {
  beat: number;
  bar: number;
  /** A bar line at or before 0s, so bar 1 holds the start of the song. */
  origin: number;
  bpm: number;
  lock: Lock;
}

const LOCK_TEXT: Record<Lock, [string, string, string]> = {
  bar: ["Bar-locked", "#2fd48a", "Bars line up with the song, worked out from when the singer's lines start."],
  beat: ["Beat-locked", "#2fd48a", "The beats line up with the song. Which beat is “1” is a best guess."],
  tempo: ["Tempo only", "#ffc21a", "The tempo is known, but exactly where each beat lands is a guess for this song."],
};

/** Work out the song's beat grid: tempo, plus where the bars fall (from when sung lines start). */
function songGrid(cue: Cue | null): SongGrid | null {
  if (!cue?.bpm) return null;
  const starts = (cue.vocals ?? []).map((v) => v[0]);
  // Trust a fit when it's far stronger than random line timings would give (a Rayleigh test:
  // n·R² ≥ 6 happens by chance for about 1 song in 100, checked against shuffled timings).
  const trusted = (fit: { R: number } | null) => !!fit && starts.length * fit.R * fit.R >= 6;
  const barFit = lyricGrid(starts, cue.bpm);
  // The same fit at four times the tempo measures how well lines sit on single beats.
  const beatFit = trusted(barFit) ? null : lyricGrid(starts, cue.bpm * 4);
  let beat = 60 / cue.bpm;
  let phase = barFit?.phase ?? 0;
  let lock: Lock = "tempo";
  if (barFit && trusted(barFit)) {
    beat = barFit.beat;
    lock = "bar";
  } else if (beatFit && trusted(beatFit)) {
    beat = beatFit.bar;
    phase = beatFit.phase;
    lock = "beat";
  }
  const bar = beat * 4;
  const m = ((phase % bar) + bar) % bar;
  return { beat, bar, origin: m > 0.001 ? m - bar : 0, bpm: 60 / beat, lock };
}

function subscribeWide(cb: () => void) {
  const m = window.matchMedia("(min-width: 768px)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

type Mix = "blend" | "drop" | "gone" | null;
interface Col {
  g: number;
  t0: number;
  bar: number;
  inBar: number;
  vocal: boolean;
  chorus: boolean;
  mix: Mix;
  out: boolean;
}

export function BeatGrid({
  cue,
  getPos,
  color,
  playing,
  fading,
  full,
  onSeek,
}: {
  cue: Cue | null;
  getPos: () => Position | null;
  color: string;
  playing: boolean;
  fading: boolean;
  full: boolean;
  onSeek: (t: number) => void;
}) {
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 768px)").matches, () => true);
  const bars = wide ? 8 : 4;
  const grid = useMemo(() => songGrid(cue), [cue]);

  // Follow the player every frame, but only re-render when the beat (or the mix plan) changes.
  const [now, setNow] = useState<{ g: number; pos: Position } | null>(null);
  useEffect(() => {
    if (!grid) return;
    let raf = 0;
    let last = "";
    const loop = () => {
      const p = getPos();
      if (p) {
        const g = Math.floor((p.t - grid.origin) / grid.beat);
        const key = `${g}|${p.mixAt?.toFixed(2)}|${p.plan?.landAtOut.toFixed(2)}|${Number.isFinite(p.cut) ? p.cut.toFixed(1) : "-"}|${Math.round(p.dur)}`;
        if (key !== last) {
          last = key;
          setNow({ g, pos: p });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [grid, getPos]);

  const g = now && grid ? now.g : -1;
  const page = Math.floor(Math.max(0, g) / (bars * 4));
  const pos = now?.pos ?? null;
  const landAt = pos?.plan?.landAtOut;
  const mixAt = pos?.mixAt;
  const cut = pos?.cut;
  const dur = pos?.dur ?? 0;

  const cols = useMemo<Col[]>(() => {
    if (!grid || !cue) return [];
    const first = page * bars * 4;
    const over = (spans: [number, number][] | undefined, t0: number, t1: number) =>
      !!spans?.some(([s, e]) => Math.min(e, t1) - Math.max(s, t0) >= grid.beat * 0.3);
    return Array.from({ length: bars * 4 }, (_, k) => {
      const gi = first + k;
      const t0 = grid.origin + gi * grid.beat;
      const t1 = t0 + grid.beat;
      let mix: Mix = null;
      if (!full && landAt != null && mixAt != null) {
        if (landAt >= t0 && landAt < t1) mix = "drop";
        else if (t1 > mixAt && t0 < landAt) mix = "blend";
        else if (t0 >= landAt) mix = "gone";
      } else if (!full && cut != null && Number.isFinite(cut) && t0 >= cut) mix = "gone";
      return {
        g: gi,
        t0,
        bar: Math.floor(gi / 4) + 1,
        inBar: gi % 4,
        vocal: over(cue.vocals, t0, t1),
        chorus: over(cue.chorus, t0, t1),
        mix,
        out: t1 <= 0 || (dur > 0 && t0 >= dur),
      };
    });
  }, [grid, cue, page, bars, landAt, mixAt, cut, dur, full]);

  // "Mix in 6 bars" / "Mix in 3 beats", the way a DJ counts it.
  let countdown = "";
  if (fading) countdown = "Mixing now";
  else if (full) countdown = "Playing to the end";
  else if (grid && pos && mixAt != null && mixAt > pos.t) {
    const beatsLeft = Math.ceil((mixAt - pos.t) / grid.beat);
    countdown = beatsLeft > 4 ? `Mix in ${Math.ceil(beatsLeft / 4)} bars` : `Mix in ${beatsLeft} beat${beatsLeft > 1 ? "s" : ""}`;
  }

  const template = `auto ${Array.from({ length: bars }, () => "repeat(4, minmax(0, 1fr))").join(" 5px ")}`;
  const col = (c: Col) => 2 + Math.floor((c.g - page * bars * 4) / 4) * 5 + c.inBar;
  const ROWS = ["Beat", "Vocals", "Chorus", "Mix"] as const;
  const lock = grid ? LOCK_TEXT[grid.lock] : null;
  const curBeat = g >= 0 ? (g % 4) + 1 : 0;

  return (
    <div className="mt-6 overflow-hidden rounded-md border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Label>Beat grid</Label>
          {lock ? (
            <span className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: lock[1] }} title={lock[2]}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: lock[1] }} />
              {lock[0]}
            </span>
          ) : (
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-faint">No beat data</span>
          )}
        </div>
        {grid && (
          <div className="flex items-center gap-4 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute">
            <span className="tnum text-fg">{Math.round(grid.bpm)} BPM</span>
            <span className="tnum">
              Bar {String(g >= 0 ? Math.floor(g / 4) + 1 : 1).padStart(3, "0")}
            </span>
            <span className="flex gap-1" aria-label={`Beat ${curBeat} of 4`}>
              {[1, 2, 3, 4].map((b) => (
                <span
                  key={b}
                  className="h-2 w-2 rounded-[1px] transition-colors duration-75"
                  style={{ background: b === curBeat && playing ? (b === 1 ? "#ff5b1f" : "#ededea") : "#303035" }}
                />
              ))}
            </span>
            {countdown && <span className={`tnum ${fading ? "text-blue" : "text-signal"}`}>{countdown}</span>}
          </div>
        )}
      </div>

      {!grid ? (
        <div className="px-4 py-8 text-center text-sm text-mute">
          No tempo data for this song, so there&apos;s no beat grid. It still mixes, just by time.
        </div>
      ) : (
        <div
          className="grid gap-x-[3px] gap-y-[3px] p-3 md:p-4"
          style={{ gridTemplateColumns: template }}
          onClick={(e) => {
            const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
            if (t != null) onSeek(Math.max(0, Number(t)));
          }}
        >
          {/* Bar numbers */}
          {cols
            .filter((c) => c.inBar === 0)
            .map((c) => (
              <span
                key={`n${c.g}`}
                className={`pb-1 font-mono text-[9px] font-medium tnum ${g >= c.g && g < c.g + 4 ? "text-fg" : "text-faint"}`}
                style={{ gridRow: 1, gridColumn: `${col(c)} / span 4` }}
              >
                {c.bar}
              </span>
            ))}
          {/* Row labels */}
          {ROWS.map((r, i) => (
            <span
              key={r}
              className="flex items-center pr-3 font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-mute md:text-[10px]"
              style={{ gridRow: i + 2, gridColumn: 1 }}
            >
              {r}
            </span>
          ))}
          {/* Pads */}
          {cols.map((c) => {
            const cur = c.g === g;
            const past = c.g < g;
            return ROWS.map((r, i) => {
              let bg = "rgb(255 255 255 / 0.035)";
              let op = 1;
              let lit = false;
              let hatch = false;
              if (r === "Beat") {
                bg = cur ? (c.inBar === 0 ? "#ff5b1f" : "#ededea") : c.inBar === 0 ? "rgb(237 237 234 / 0.32)" : "rgb(237 237 234 / 0.12)";
                lit = cur;
              } else if (r === "Vocals" && c.vocal) {
                bg = color;
                op = cur ? 1 : past ? 0.28 : 0.55;
                lit = cur;
              } else if (r === "Chorus" && c.chorus) {
                bg = "#ffc21a";
                op = cur ? 1 : past ? 0.28 : 0.55;
                lit = cur;
              } else if (r === "Mix" && c.mix === "drop") {
                bg = "#ff5b1f";
                lit = true;
              } else if (r === "Mix" && c.mix === "blend") {
                bg = "#4a7dff";
                op = cur ? 1 : past ? 0.35 : 0.6;
                lit = cur;
              } else if (r === "Mix" && c.mix === "gone") {
                hatch = true;
              }
              return (
                <button
                  key={`${r}${c.g}`}
                  type="button"
                  data-t={c.t0.toFixed(3)}
                  tabIndex={-1}
                  aria-label={`Jump to bar ${c.bar}, beat ${c.inBar + 1} (${fmt(Math.max(0, c.t0))})`}
                  title={`Bar ${c.bar} · beat ${c.inBar + 1} · ${fmt(Math.max(0, c.t0))}`}
                  className="relative aspect-square cursor-pointer rounded-[3px] transition-[opacity,box-shadow] duration-100 hover:ring-1 hover:ring-fg/60"
                  style={{
                    gridRow: i + 2,
                    gridColumn: col(c),
                    background: hatch ? "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.07) 0 2px, transparent 2px 5px)" : bg,
                    opacity: c.out ? 0.2 : op,
                    boxShadow: lit
                      ? `0 0 16px -2px ${bg}`
                      : cur
                        ? "inset 0 0 0 1px rgb(237 237 234 / 0.45)"
                        : "inset 0 0 0 1px rgb(255 255 255 / 0.05)",
                  }}
                >
                  {r === "Mix" && c.mix === "drop" && <span className="absolute inset-[3px] rounded-[2px] ring-1 ring-ink/60" />}
                </button>
              );
            });
          })}
        </div>
      )}
    </div>
  );
}
