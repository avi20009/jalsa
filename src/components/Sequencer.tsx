"use client";

import { useEffect, useState } from "react";

export type SeqRow = { color: string; label?: string };

/** Classic drum-machine parts, so the grid reads like a real beat. */
const PARTS: ((s: number) => boolean)[] = [
  (s) => s % 4 === 0, // kick
  (s) => s % 8 === 4, // clap
  (s) => s % 2 === 1, // hats
  (s) => [0, 3, 6, 10, 11].includes(s), // bass
  (s) => [2, 7, 9, 14].includes(s), // perc
  (s) => [0, 5, 8, 13].includes(s), // vocal chops
];

function isOn(row: number, step: number, seed: number) {
  const part = PARTS[(row + seed) % PARTS.length];
  // A little deterministic variation so no two grids look the same.
  const flip = (row * 31 + step * 17 + seed * 7) % 23 === 0;
  return part(step) !== flip;
}

const clampBpm = (bpm: number) => Math.min(180, Math.max(70, bpm));

/**
 * A step sequencer: pads light up as the playhead walks across them, in time with the tempo.
 * It's a picture of the beat (YouTube keeps the audio locked away), but the timing is the song's real BPM.
 */
export function Sequencer({
  rows,
  steps = 16,
  bpm = 124,
  active = true,
  seed = 0,
  labels = false,
  gap = 6,
  className = "",
}: {
  rows: SeqRow[];
  steps?: number;
  bpm?: number;
  active?: boolean;
  seed?: number;
  labels?: boolean;
  gap?: number;
  className?: string;
}) {
  const step = 60 / clampBpm(bpm) / 4; // one 16th note
  const cycle = step * steps;
  const run = active ? "running" : "paused";

  return (
    <div className={`flex ${className}`} aria-hidden>
      {labels && (
        <div className="flex shrink-0 flex-col pr-4" style={{ gap }}>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-1 items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-mute">
              <span className="h-1.5 w-1.5 rounded-[1px]" style={{ background: r.color }} />
              {r.label}
            </div>
          ))}
        </div>
      )}
      <div className="relative min-w-0 flex-1">
        {/* Playhead column, one step at a time */}
        <div
          className="absolute inset-y-0 left-0"
          style={{
            width: `calc((100% + ${gap}px) / ${steps})`,
            paddingRight: gap,
            ["--steps" as string]: steps,
            animation: `walk ${cycle.toFixed(3)}s steps(${steps}, end) infinite`,
            animationPlayState: run,
          }}
        >
          <div className="h-full rounded-[3px] bg-fg/[0.07] ring-1 ring-fg/15" />
        </div>
        <div className="relative grid" style={{ gridTemplateColumns: `repeat(${steps}, minmax(0, 1fr))`, gap }}>
          {rows.map((row, r) =>
            Array.from({ length: steps }, (_, s) => {
              const on = isOn(r, s, seed);
              return (
                <span
                  key={`${r}-${s}`}
                  className="aspect-square rounded-[3px]"
                  style={
                    on
                      ? {
                          background: row.color,
                          opacity: 0.28,
                          boxShadow: `0 0 18px -4px ${row.color}`,
                          animation: `hit ${cycle.toFixed(3)}s linear ${(s * step).toFixed(3)}s infinite`,
                          animationPlayState: run,
                        }
                      : { background: "rgb(255 255 255 / 0.035)", boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.05)" }
                  }
                />
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

/** Four beat lights and a bar counter, for under a sequencer. */
export function BeatCounter({ bpm = 124, active = true, className = "" }: { bpm?: number; active?: boolean; className?: string }) {
  const beat = 60 / clampBpm(bpm);
  const [bar, setBar] = useState(1);
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setBar((b) => (b % 999) + 1), beat * 4 * 1000);
    return () => window.clearInterval(t);
  }, [beat, active]);
  return (
    <div className={`flex items-center gap-4 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute ${className}`}>
      <span className="tnum text-fg">{Math.round(clampBpm(bpm))} BPM</span>
      <span className="flex gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="h-2 w-2 rounded-[1px]"
            style={{
              background: i === 0 ? "#ff5b1f" : "#ededea",
              opacity: 0.2,
              ["--rest" as string]: 0.2,
              animation: `hit ${(beat * 4).toFixed(3)}s linear ${(i * beat).toFixed(3)}s infinite`,
              animationPlayState: active ? "running" : "paused",
            }}
          />
        ))}
      </span>
      <span className="tnum">Bar {String(bar).padStart(3, "0")}</span>
    </div>
  );
}
