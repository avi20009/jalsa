"use client";

import { useState } from "react";
import { fmt } from "@/lib/engine";
import { LANG_BY_ID, VIBES } from "@/lib/languages";
import { pickPeak } from "@/lib/peak";
import { isPlayable, toCue } from "@/lib/store";
import type { SetAnswers, Song } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { Cover, EnergyBars, GhostButton, GridBackdrop, Heading, Kicker, Label, PrimaryButton } from "./ui";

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

  const vibeLabel = VIBES.find((v) => v.id === answers.vibe)?.label ?? "";
  const startDisabled = playable.length === 0 || (busy && resolving!.done < Math.min(2, resolving!.total));

  return (
    <div className="relative min-h-screen">
      <GridBackdrop />
      <header className="relative z-10 border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-5 md:px-10">
          <button onClick={onBack} className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute transition hover:text-fg">
            ← Change answers
          </button>
          <div className="flex gap-2">
            <GhostButton onClick={onAdd}>＋ Add song</GhostButton>
            <GhostButton onClick={onRebuild}>↻ Reshuffle</GhostButton>
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto w-full max-w-6xl px-5 pb-36 pt-10 md:px-10 md:pt-14">
        <div className="rise">
          <Kicker>Ready to play</Kicker>
          <Heading className="mt-5">Tonight&apos;s set.</Heading>

          <div className="mt-8 grid grid-cols-2 overflow-hidden rounded-md border border-line bg-panel sm:grid-cols-4">
            <Stat value={String(playable.length)} label="Songs" />
            <Stat value={`~${minutes}`} label="Minutes" />
            <Stat value={String(tuned)} label="Chorus-mapped" accent />
            <Stat value={vibeLabel} label="Vibe" small />
          </div>

          <div className="mt-3 rounded-md border border-line bg-panel p-4 md:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <Label>Energy plan</Label>
              <div className="flex flex-wrap gap-3">
                {[...new Set(songs.map((s) => s.lang))].map((id) => (
                  <span key={id} className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-mute">
                    <span className="h-1.5 w-1.5 rounded-[1px]" style={{ background: LANG_BY_ID[id]?.color }} />
                    {LANG_BY_ID[id]?.label.split(" /")[0]}
                  </span>
                ))}
              </div>
            </div>
            <EnergyArc vibe={answers.vibe} crowd={answers.crowd} songs={songs} height={130} />
          </div>

          {busy && (
            <div className="relative mt-3 overflow-hidden rounded-md border border-blue/40 bg-blue/10 px-4 py-3">
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-blue/20 to-transparent" style={{ animation: "scan 1.4s linear infinite" }} />
              <span className="relative font-mono text-xs font-medium uppercase tracking-[0.08em] text-blue">
                Finding songs on YouTube · <span className="tnum">{resolving!.done}/{resolving!.total}</span>
              </span>
            </div>
          )}
          {missing > 0 && !busy && (
            <div className="mt-3 rounded-md border border-line bg-panel px-4 py-3 text-sm text-mute">
              {missing} song{missing > 1 ? "s" : ""} couldn&apos;t be found on YouTube and will be skipped.
            </div>
          )}

          <div className="mt-6 overflow-hidden rounded-md border border-line bg-panel">
            <div className="hidden grid-cols-[32px_minmax(0,1fr)_120px_64px_40px_112px] items-center gap-4 border-b border-line px-4 py-2.5 md:grid">
              <Label className="text-faint">#</Label>
              <Label className="text-faint">Track</Label>
              <Label className="text-right text-faint">Peak</Label>
              <Label className="text-right text-faint">BPM</Label>
              <Label className="text-faint">Nrg</Label>
              <span />
            </div>
            <ol className="divide-y divide-line">
              {songs.map((song, i) => {
                const cue = cues[i];
                const lang = LANG_BY_ID[song.lang];
                const ok = !!cue;
                const color = song.custom ? "#ededea" : (lang?.color ?? "#ededea");
                const peak = cue ? pickPeak(cue, answers.vibe) : null;
                const smart = peak?.kind === "chorus" || peak?.kind === "manual";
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
                    className="group grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 transition hover:bg-panel2 md:grid-cols-[32px_minmax(0,1fr)_120px_64px_40px_112px] md:gap-4"
                    style={{ opacity: ok ? (drag === i ? 0.4 : 1) : 0.4 }}
                  >
                    <span className="tnum font-mono text-xs text-faint">{String(i + 1).padStart(2, "0")}</span>
                    <div className="flex min-w-0 items-center gap-3">
                      <Cover id={cue?.yt[0]} color={color} className="h-10 w-10" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold tracking-[-0.02em] md:text-lg">{song.title}</div>
                        <div className="flex items-center gap-2 truncate text-sm text-mute">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-[1px]" style={{ background: color }} />
                          <span className="truncate">{song.artist}</span>
                          {!ok && <span className="text-signal">· not found</span>}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`tnum hidden text-right font-mono text-xs md:block ${smart ? "text-fg" : "text-faint"}`}
                      title={smart ? "The song's peak, found from its chorus" : "Estimated: this song isn't mapped yet"}
                    >
                      {peak ? (
                        <>
                          {smart && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-signal align-middle" />}
                          {fmt(peak.inS)}–{fmt(peak.outS)}
                        </>
                      ) : (
                        "—"
                      )}
                    </span>
                    <span className="tnum hidden text-right font-mono text-xs text-mute md:block">{cue?.bpm ? Math.round(cue.bpm) : "—"}</span>
                    <EnergyBars value={song.energy} className="max-md:hidden" />
                    <div className="flex shrink-0 justify-end gap-1 opacity-60 transition group-hover:opacity-100">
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
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 md:px-10">
          <div className="min-w-0">
            <Label className="text-faint">Tonight</Label>
            <div className="tnum mt-1 truncate text-sm font-semibold md:text-base">
              {playable.length} songs · ~{minutes} min · {vibeLabel}
            </div>
          </div>
          <PrimaryButton size="lg" onClick={onStart} disabled={startDisabled}>
            Start the party ▶
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function Stat({ value, label, accent, small }: { value: string; label: string; accent?: boolean; small?: boolean }) {
  return (
    <div className="border-line px-5 py-4 [&:not(:last-child)]:border-r max-sm:[&:nth-child(2)]:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b">
      <Label className="text-faint">{label}</Label>
      <div className={`tnum mt-2 truncate font-semibold leading-none tracking-[-0.04em] ${small ? "pt-1 text-xl md:text-2xl" : "text-4xl md:text-5xl"} ${accent ? "text-signal" : "text-fg"}`}>
        {value}
      </div>
    </div>
  );
}

function Icon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-8 w-8 place-items-center rounded-[4px] border border-line2 text-sm text-mute transition hover:border-fg/50 hover:text-fg"
    >
      {children}
    </button>
  );
}
