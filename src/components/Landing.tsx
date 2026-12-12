"use client";

import { LANGUAGES } from "@/lib/languages";
import type { SavedSet } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { BeatCounter, Sequencer } from "./Sequencer";
import { GhostButton, GridBackdrop, Kicker, Label, Logo, PrimaryButton } from "./ui";

const REPO = "https://github.com/avi20009/jalsa";

export function Landing({
  onStart,
  sets,
  onPlaySet,
  onDeleteSet,
  totalSongs,
}: {
  onStart: () => void;
  sets: SavedSet[];
  onPlaySet: (set: SavedSet) => void;
  onDeleteSet: (id: string) => void;
  totalSongs: number;
}) {
  return (
    <div className="relative flex min-h-screen flex-col">
      <GridBackdrop />

      <header className="relative z-10 border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-5 md:px-10">
          <Logo />
          <div className="hidden items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute md:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-green" />
            <span className="tnum">{totalSongs} songs ready</span>
            <span className="text-faint">/</span>
            <span>{LANGUAGES.length} languages</span>
          </div>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute transition hover:text-fg"
          >
            Source ↗
          </a>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-5 py-14 md:px-10 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:gap-16">
        <div className="rise">
          <Kicker>Auto-DJ for desi parties</Kicker>
          <h1 className="mt-6 text-[clamp(52px,7vw,104px)] font-bold leading-[0.92] tracking-[-0.05em]">
            The party
            <br />
            plays itself
            <span className="ml-[0.06em] inline-block h-[0.16em] w-[0.16em] bg-signal align-baseline" style={{ animation: "blink 1.1s steps(1) infinite" }} />
          </h1>
          <p className="mt-7 max-w-[34rem] text-lg leading-relaxed text-mute md:text-xl">
            Pick the languages and the vibe. JALSA starts every song at its chorus and drops the next one exactly on the beat. No DJ, no fights over the aux.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <PrimaryButton size="xl" arrow onClick={onStart}>
              Start a party
            </PrimaryButton>
            <GhostButton size="xl" onClick={() => document.getElementById("how")?.scrollIntoView({ behavior: "smooth" })}>
              How it works
            </GhostButton>
          </div>
          <div className="mt-8 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-faint">Free · No sign-up · Plays from YouTube</div>
        </div>

        <div className="rise overflow-hidden rounded-md border border-line bg-panel/90 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]" style={{ animationDelay: "120ms" }}>
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <Label>Pattern 01 · Tonight</Label>
            <span className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute">
              <span className="h-1.5 w-1.5 rounded-full bg-signal" style={{ animation: "blink 1s steps(1) infinite" }} />
              Demo
            </span>
          </div>
          <div className="p-4 md:p-5">
            <Sequencer rows={LANGUAGES.map((l) => ({ color: l.color, label: l.label.split(" /")[0] }))} bpm={124} labels gap={5} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
            <BeatCounter bpm={124} />
            <Label className="text-faint">Club blend → chorus</Label>
          </div>
        </div>
      </main>

      <section id="how" className="relative z-10 border-y border-line bg-bg">
        <div className="mx-auto grid w-full max-w-7xl md:grid-cols-3">
          <Feature n="01" title="Hits the hook" text="Every song starts at its chorus, found from the song's own structure. Not a random 30%.">
            <HookDiagram />
          </Feature>
          <Feature n="02" title="Mixes on the beat" text="Waits for a gap in the vocals, then lands the next chorus exactly on the downbeat. No clashing singers.">
            <BeatDiagram />
          </Feature>
          <Feature n="03" title="Reads the room" text="Plans the energy of your night: slow build, party waves, or nonstop bangers." last>
            <EnergyArc vibe="peak" crowd="medium" compact height={64} />
          </Feature>
        </div>
      </section>

      {sets.length > 0 && (
        <section className="relative z-10 mx-auto w-full max-w-7xl px-5 py-12 md:px-10">
          <Label>Your saved sets</Label>
          <div className="mt-4 divide-y divide-line overflow-hidden rounded-md border border-line bg-panel">
            {sets.map((set, i) => (
              <div key={set.id} className="flex items-center gap-4 px-4 py-3 transition hover:bg-panel2">
                <span className="tnum w-6 font-mono text-xs text-faint">{String(i + 1).padStart(2, "0")}</span>
                <button onClick={() => onPlaySet(set)} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-lg font-semibold tracking-[-0.02em]">{set.name}</div>
                  <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-mute">{set.songIds.length} songs</div>
                </button>
                <PrimaryButton size="md" onClick={() => onPlaySet(set)}>
                  Play
                </PrimaryButton>
                <button
                  onClick={() => onDeleteSet(set.id)}
                  aria-label={`Delete ${set.name}`}
                  className="grid h-10 w-10 place-items-center rounded-md text-faint transition hover:bg-signal/10 hover:text-signal"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="relative z-10">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-6 font-mono text-[11px] uppercase tracking-[0.06em] text-faint md:px-10">
          <span>JALSA · Auto-DJ</span>
          <span>Plays through YouTube (Premium = no ads) · Best on a laptop plugged into a speaker</span>
        </div>
      </footer>
    </div>
  );
}

function Feature({ n, title, text, children, last }: { n: string; title: string; text: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`border-line px-5 py-10 md:px-8 md:py-12 ${last ? "" : "border-b md:border-b-0 md:border-r"}`}>
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs font-medium text-signal">{n}</span>
        <span className="h-px flex-1 translate-y-px bg-line" style={{ marginLeft: 12 }} />
      </div>
      <div className="mt-6 h-16">{children}</div>
      <h3 className="mt-7 text-2xl font-semibold tracking-[-0.03em]">{title}</h3>
      <p className="mt-2 leading-relaxed text-mute">{text}</p>
    </div>
  );
}

/** A little waveform with its chorus lit up and the start marker on it. */
function HookDiagram() {
  const bars = 44;
  return (
    <div className="relative flex h-full items-center gap-[2px]">
      {Array.from({ length: bars }, (_, i) => {
        const chorus = i >= 17 && i <= 30;
        const r = ((i * 73 + 41) % 97) / 97;
        const h = (0.3 + r * 0.45 + (chorus ? 0.25 : 0)) * Math.min(1, i / 4 + 0.3, (bars - i) / 4 + 0.3);
        return (
          <span key={i} className="flex-1 rounded-[1px]" style={{ height: `${Math.min(100, h * 100)}%`, background: chorus ? "#ff5b1f" : "#303035" }} />
        );
      })}
      <span className="absolute inset-y-[-6px] w-px bg-fg" style={{ left: `${(17 / bars) * 100}%` }} />
      <span className="absolute -top-3 font-mono text-[9px] uppercase tracking-[0.08em] text-fg" style={{ left: `calc(${(17 / bars) * 100}% + 5px)` }}>
        Start
      </span>
    </div>
  );
}

/** Two decks' beats, one fading out while the other lands on the same downbeat. */
function BeatDiagram() {
  const n = 16;
  const drop = 8;
  return (
    <div className="relative flex h-full flex-col justify-center gap-3">
      {[0, 1].map((deck) => (
        <div key={deck} className="flex items-center gap-2">
          <span className="w-3 font-mono text-[9px] text-mute">{deck ? "B" : "A"}</span>
          <div className="flex flex-1 gap-[3px]">
            {Array.from({ length: n }, (_, i) => {
              const level = deck === 0 ? (i < drop ? 1 : Math.max(0.12, 1 - (i - drop + 1) * 0.3)) : i < drop - 2 ? 0 : i < drop ? 0.25 : 1;
              return (
                <span
                  key={i}
                  className="h-3 flex-1 rounded-[1px]"
                  style={{ background: deck ? "#ff5b1f" : "#4a7dff", opacity: level ? level * (i % 4 === 0 ? 1 : 0.55) : 0.08 }}
                />
              );
            })}
          </div>
        </div>
      ))}
      <span className="absolute inset-y-0 w-px bg-fg" style={{ left: `calc(20px + (100% - 20px) * ${drop / n})` }} />
    </div>
  );
}
