"use client";

import { LANGUAGES } from "@/lib/languages";
import type { SavedSet } from "@/lib/types";
import { Equalizer } from "./Equalizer";
import { Chip, Glow, Label, Logo, PrimaryButton } from "./ui";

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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-void">
      <Glow />
      {/* Laser beams */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[70vh] overflow-hidden opacity-40" aria-hidden>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="absolute left-1/2 top-[-10%] h-[140%] w-[2px] origin-top"
            style={{
              background: `linear-gradient(to bottom, ${i === 1 ? "#29e7ff" : "#ff2e93"}, transparent 80%)`,
              animation: `sweep ${6 + i * 1.7}s ease-in-out ${-i * 1.3}s infinite alternate`,
            }}
          />
        ))}
      </div>

      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 pt-6 md:px-10">
        <Logo />
        <Chip>{totalSongs} songs ready</Chip>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-5 py-10 md:px-10">
        <div className="rise">
          <Label>Auto-DJ for desi parties</Label>
          <h1 className="mt-4 font-display text-[clamp(72px,15vw,220px)] font-black uppercase leading-[0.8] tracking-tight">
            The party
            <br />
            plays <span className="text-hot glow-hot">itself.</span>
          </h1>
          <p className="mt-8 max-w-2xl text-xl leading-relaxed text-white/65 md:text-2xl">
            Pick the languages and the vibe. JALSA jumps every song to its chorus and drops the next one right on the beat. No DJ, no fights over the aux.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            <PrimaryButton size="xl" onClick={onStart}>
              Start the party →
            </PrimaryButton>
          </div>
          <div className="mt-8 flex flex-wrap gap-2">
            {LANGUAGES.map((l) => (
              <Chip key={l.id} color={l.color}>
                {l.label}
              </Chip>
            ))}
          </div>
        </div>
      </main>

      <Equalizer className="relative z-0 h-28 w-full px-2 opacity-80 md:h-36" bars={72} bpm={124} energy={5} />

      <section className="relative z-10 border-t border-white/10 bg-void">
        <div className="mx-auto grid w-full max-w-7xl gap-px bg-white/10 md:grid-cols-3">
          <Feature n="01" title="Hits the hook" text="Every song starts at its chorus, found from the song's own structure. Not a random 30%." />
          <Feature n="02" title="Mixes on the beat" text="Waits for a gap in the vocals, then lands the next chorus exactly on the downbeat. No clashing singers." />
          <Feature n="03" title="Reads the room" text="Plans the energy of your night: slow build, peak waves, or nonstop bangers." />
        </div>
      </section>

      {sets.length > 0 && (
        <section className="relative z-10 mx-auto w-full max-w-7xl px-5 py-12 md:px-10">
          <Label>Your saved sets</Label>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sets.map((set) => (
              <div key={set.id} className="flex items-center gap-3 rounded-2xl border-2 border-white/12 bg-panel p-4">
                <button onClick={() => onPlaySet(set)} className="min-w-0 flex-1 text-left">
                  <div className="truncate font-display text-2xl font-black uppercase">{set.name}</div>
                  <div className="text-sm text-white/50">{set.songIds.length} songs</div>
                </button>
                <button onClick={() => onPlaySet(set)} className="rounded-xl bg-hot px-4 py-2 font-display text-lg font-black uppercase text-ink">
                  Play
                </button>
                <button onClick={() => onDeleteSet(set.id)} aria-label={`Delete ${set.name}`} className="rounded-xl px-2 py-2 text-white/40 hover:text-hot">
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="relative z-10 px-5 py-6 text-center text-sm text-white/35">
        Plays through YouTube (Premium means no ads). Best on a laptop plugged into a speaker.
      </footer>
    </div>
  );
}

function Feature({ n, title, text }: { n: string; title: string; text: string }) {
  return (
    <div className="bg-void p-8">
      <div className="font-display text-5xl font-black text-hot/90">{n}</div>
      <h3 className="mt-3 font-display text-4xl font-black uppercase leading-none">{title}</h3>
      <p className="mt-3 text-lg text-white/55">{text}</p>
    </div>
  );
}
