"use client";

import { useState } from "react";
import { fmt } from "@/lib/engine";
import { LANG_BY_ID, VIBES } from "@/lib/languages";
import { pickPeak } from "@/lib/peak";
import { isPlayable, toCue } from "@/lib/store";
import type { SetAnswers, Song } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { EnergyBars, GhostButton, Glow, Heading, Label, PrimaryButton } from "./ui";

export function SetPreview({
  answers,
  songs,
  resolving,
  onChange,
  onRebuild,
  onBack,
  onStart,
  onAdd,
}: {
  answers: SetAnswers;
  songs: Song[];
  resolving: { done: number; total: number } | null;
  onChange: (songs: Song[]) => void;
  onRebuild: () => void;
  onBack: () => void;
  onStart: () => void;
  onAdd: () => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const cues = songs.map((s) => toCue(s));
  const playable = songs.filter(isPlayable);
  const tuned = cues.filter((c) => c?.src === "lrclib" || c?.src === "manual").length;
  const missing = songs.length - playable.length;
  // Real running time: the sum of every song's peak, minus the overlap of each blend.
  const minutes = Math.round(
    cues.reduce((sum, c) => {
      if (!c) return sum;
      const p = pickPeak(c, answers.vibe);
      return sum + Math.max(0, p.outS - p.inS - 3);
    }, 0) / 60,
  );
  const busy = !!resolving && resolving.done < resolving.total;

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= songs.length) return;
    const next = songs.slice();
    const [s] = next.splice(from, 1);
    next.splice(to, 0, s);
    onChange(next);
  };

  return (
    <div className="relative min-h-screen bg-void">
      <Glow intensity={0.5} />
      <div className="relative z-10 mx-auto w-full max-w-6xl px-5 pb-44 pt-6 md:px-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <button onClick={onBack} className="font-display text-2xl font-extrabold uppercase text-white/50 hover:text-white">
            ← Change answers
          </button>
          <div className="flex gap-2">
            <GhostButton onClick={onAdd}>＋ Add song</GhostButton>
            <GhostButton onClick={onRebuild}>↻ Reshuffle</GhostButton>
          </div>
        </header>

        <div className="rise mt-10">
          <Heading>Tonight&apos;s set</Heading>
          <div className="mt-6 flex flex-wrap gap-x-10 gap-y-3">
            <Stat value={String(playable.length)} label="songs" />
            <Stat value={`~${minutes}`} label="minutes" />
            <Stat value={`${tuned}`} label="chorus-mapped" accent />
            <Stat value={VIBES.find((v) => v.id === answers.vibe)?.label ?? ""} label="vibe" />
          </div>

          <div className="mt-8 rounded-[22px] border-2 border-white/10 bg-panel p-5">
            <Label className="mb-3">Energy plan</Label>
            <EnergyArc vibe={answers.vibe} crowd={answers.crowd} songs={songs} height={130} />
          </div>

          {busy && (
            <div className="mt-5 flex items-center gap-3 rounded-2xl border-2 border-ice/40 bg-ice/10 px-5 py-4 text-lg font-bold text-ice">
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-ice" />
              Finding the songs on YouTube… {resolving!.done}/{resolving!.total}
            </div>
          )}
          {missing > 0 && !busy && (
            <div className="mt-5 rounded-2xl border-2 border-white/12 px-5 py-4 text-white/65">
              {missing} song{missing > 1 ? "s" : ""} couldn&apos;t be found on YouTube and will be skipped.
            </div>
          )}

          <ol className="mt-6 space-y-2">
            {songs.map((song, i) => {
              const cue = cues[i];
              const lang = LANG_BY_ID[song.lang];
              const ok = !!cue;
                      return (
                <li
                  key={song.id}
                  draggable
                  onDragStart={() => setDrag(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (drag !== null) move(drag, i);
                    setDrag(null);
                  }}
                  onDragEnd={() => setDrag(null)}
                  className="group flex items-center gap-3 rounded-2xl border-2 border-white/8 bg-panel px-4 py-3 transition hover:border-white/25 md:gap-5"
                  style={{ opacity: ok ? (drag === i ? 0.4 : 1) : 0.4 }}
                >
                  <span className="w-8 shrink-0 text-right font-display text-3xl font-black text-white/25 tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-display text-3xl font-black uppercase leading-tight">{song.title}</div>
                    <div className="flex items-center gap-2 truncate text-sm text-white/55">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: song.custom ? "#fff" : lang?.color }} />
                      <span className="truncate">{song.artist}</span>
                      {!ok && <span className="text-hot">· not found</span>}
                    </div>
                  </div>
                  <div className="hidden shrink-0 flex-col items-end gap-1 md:flex">
                    {cue &&
                      (() => {
                        const p = pickPeak(cue, answers.vibe);
                        const smart = p.kind === "chorus" || p.kind === "manual";
                        return (
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-bold uppercase tracking-wider tabular-nums ${smart ? "bg-hot/15 text-hot" : "bg-white/5 text-white/40"}`}
                            title={smart ? "The song's peak, found from its chorus" : "Estimated: this song isn't mapped yet"}
                          >
                            {smart ? "Peak" : "Auto"} {fmt(p.inS)}–{fmt(p.outS)}
                          </span>
                        );
                      })()}
                    {cue?.bpm ? <span className="text-xs font-bold tabular-nums text-white/40">{Math.round(cue.bpm)} BPM</span> : null}
                  </div>
                  <EnergyBars value={song.energy} />
                  <div className="flex shrink-0 gap-1 opacity-50 transition group-hover:opacity-100">
                    <Icon label="Move up" onClick={() => move(i, i - 1)}>↑</Icon>
                    <Icon label="Move down" onClick={() => move(i, i + 1)}>↓</Icon>
                    <Icon label={`Remove ${song.title}`} onClick={() => onChange(songs.filter((s) => s.id !== song.id))}>✕</Icon>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-void via-void/95 to-transparent px-5 pb-6 pt-16 md:px-10">
        <div className="pointer-events-auto mx-auto max-w-6xl">
          <PrimaryButton
            size="xl"
            className="w-full"
            onClick={onStart}
            disabled={playable.length === 0 || (busy && resolving!.done < Math.min(2, resolving!.total))}
          >
            Start the party ▶
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function Stat({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
  return (
    <div>
      <div className={`font-display text-5xl font-black uppercase leading-none ${accent ? "text-hot" : "text-white"}`}>{value}</div>
      <div className="mt-1 text-xs font-bold uppercase tracking-[0.25em] text-white/45">{label}</div>
    </div>
  );
}

function Icon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-10 w-10 place-items-center rounded-xl border-2 border-white/12 text-white/70 hover:border-white/50 hover:text-white"
    >
      {children}
    </button>
  );
}
