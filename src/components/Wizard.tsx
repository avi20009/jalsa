"use client";

import { useState } from "react";
import { CROWDS, LANGUAGES, LENGTHS, STYLES, VIBES } from "@/lib/languages";
import type { Crowd, LanguageId, MixStyle, SetAnswers, Vibe } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { Glow, Heading, Label, Logo, PrimaryButton } from "./ui";

export function Wizard({
  counts,
  initial,
  onDone,
  onHome,
}: {
  counts: Record<LanguageId, number>;
  initial?: Partial<SetAnswers>;
  onDone: (answers: SetAnswers) => void;
  onHome: () => void;
}) {
  const [step, setStep] = useState(0);
  const [langs, setLangs] = useState<LanguageId[]>(initial?.langs ?? []);
  const [moods, setMoods] = useState<string[]>(
    (initial?.moods ?? []).flatMap((m) => LANGUAGES.filter((l) => l.moods.some((x) => x.id === m)).map((l) => `${l.id}:${m}`)),
  );
  const [vibe, setVibe] = useState<Vibe>(initial?.vibe ?? "peak");
  const [crowd, setCrowd] = useState<Crowd>(initial?.crowd ?? "medium");
  const [minutes, setMinutes] = useState<number | null>(initial?.minutes === undefined ? 60 : initial.minutes);
  const [style, setStyle] = useState<MixStyle>(initial?.style ?? "club");

  const toggleLang = (id: LanguageId) => setLangs((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const toggleMood = (key: string) => setMoods((m) => (m.includes(key) ? m.filter((x) => x !== key) : [...m, key]));

  const finish = () =>
    onDone({
      langs,
      moods: moods.filter((k) => langs.includes(k.split(":")[0] as LanguageId)).map((k) => k.split(":")[1]),
      vibe,
      crowd,
      minutes,
      style,
    });

  const titles = ["What are we playing?", "What's the vibe?", "Last thing"];
  const subs = [
    "Pick every language the room wants. Tap a picked one's moods to narrow it down.",
    "This shapes the energy of the whole set.",
    "How big is the party, and how should it mix?",
  ];

  return (
    <div className="relative flex min-h-screen flex-col bg-void">
      <Glow intensity={0.6} />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-40 pt-6 md:px-10">
        <header className="flex items-center justify-between">
          <Logo onClick={onHome} />
          <div className="font-display text-3xl font-black text-white/50 tabular-nums">
            <span className="text-white">{step + 1}</span> / 3
          </div>
        </header>

        <div key={step} className="rise mt-10 md:mt-14">
          {step > 0 && (
            <button onClick={() => setStep(step - 1)} className="mb-5 font-display text-2xl font-extrabold uppercase text-white/50 hover:text-white">
              ← Back
            </button>
          )}
          <Heading>{titles[step]}</Heading>
          <p className="mt-4 text-xl text-white/55">{subs[step]}</p>

          {step === 0 && (
            <div className="mt-10 grid gap-4 md:grid-cols-2">
              {LANGUAGES.map((lang) => {
                const on = langs.includes(lang.id);
                const count = counts[lang.id] ?? 0;
                const empty = count === 0;
                return (
                  <div
                    key={lang.id}
                    className="overflow-hidden rounded-[22px] border-2 transition"
                    style={{
                      borderColor: on ? "#ff2e93" : "rgb(255 255 255 / 0.14)",
                      background: on ? "rgb(255 46 147 / 0.08)" : "#0e0e11",
                      boxShadow: on ? "0 0 0 1px rgba(255,46,147,0.5), 0 20px 60px -30px rgba(255,46,147,0.9)" : undefined,
                    }}
                  >
                    <button
                      onClick={() => toggleLang(lang.id)}
                      aria-pressed={on}
                      disabled={empty && !on}
                      className="flex w-full items-center justify-between gap-4 px-6 py-6 text-left disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span>
                        <span className="block font-display text-5xl font-black uppercase leading-none">{lang.label}</span>
                        <span className="mt-2 flex items-center gap-2 text-base text-white/55">
                          <span className="h-2 w-2 rounded-full" style={{ background: lang.color }} />
                          {empty ? "Needs YouTube search" : `${count} songs ready`}
                        </span>
                      </span>
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 text-xl font-black transition"
                        style={{
                          borderColor: on ? "#ff2e93" : "rgb(255 255 255 / 0.25)",
                          background: on ? "#ff2e93" : "transparent",
                          color: "#050505",
                        }}
                      >
                        {on ? "✓" : ""}
                      </span>
                    </button>
                    {on && lang.moods.length > 1 && (
                      <div className="flex flex-wrap gap-2 px-6 pb-6">
                        {lang.moods.map((m) => {
                          const key = `${lang.id}:${m.id}`;
                          const mOn = moods.includes(key);
                          return (
                            <button
                              key={m.id}
                              onClick={() => toggleMood(key)}
                              aria-pressed={mOn}
                              className="rounded-full border-2 px-4 py-1.5 text-sm font-bold uppercase tracking-wider transition"
                              style={{
                                borderColor: mOn ? "#ff2e93" : "rgb(255 255 255 / 0.18)",
                                background: mOn ? "#ff2e93" : "transparent",
                                color: mOn ? "#050505" : "rgb(255 255 255 / 0.75)",
                              }}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {step === 1 && (
            <div className="mt-10 grid gap-4 md:grid-cols-2">
              {VIBES.map((v) => {
                const on = vibe === v.id;
                return (
                  <button
                    key={v.id}
                    onClick={() => {
                      setVibe(v.id);
                      setStep(2);
                    }}
                    aria-pressed={on}
                    className="overflow-hidden rounded-[22px] border-2 p-6 text-left transition hover:border-white/50"
                    style={{
                      borderColor: on ? "#ff2e93" : "rgb(255 255 255 / 0.14)",
                      background: on ? "rgb(255 46 147 / 0.08)" : "#0e0e11",
                    }}
                  >
                    <EnergyArc vibe={v.id} crowd={crowd} compact height={64} />
                    <span className="mt-5 block font-display text-5xl font-black uppercase leading-none">{v.label}</span>
                    <span className="mt-2 block text-lg text-white/55">{v.hint}</span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="mt-10 space-y-10">
              <Group label="How many people?">
                {CROWDS.map((c) => (
                  <Choice key={c.id} on={crowd === c.id} onClick={() => setCrowd(c.id)} label={c.label} hint={c.hint} />
                ))}
              </Group>
              <Group label="How long?" cols={4}>
                {LENGTHS.map((l) => (
                  <Choice key={l.label} on={minutes === l.minutes} onClick={() => setMinutes(l.minutes)} label={l.label} />
                ))}
              </Group>
              <Group label="Mixing style">
                {STYLES.map((s) => (
                  <Choice key={s.id} on={style === s.id} onClick={() => setStyle(s.id)} label={s.label} hint={s.hint} />
                ))}
              </Group>
            </div>
          )}
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-void via-void/95 to-transparent px-5 pb-6 pt-16 md:px-10">
        <div className="pointer-events-auto mx-auto max-w-6xl">
          <PrimaryButton
            size="xl"
            className="w-full"
            disabled={step === 0 && langs.length === 0}
            onClick={() => (step === 2 ? finish() : setStep(step + 1))}
          >
            {step === 0 && langs.length === 0 ? "Pick at least one" : step === 2 ? "Build my set →" : "Next →"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function Group({ label, children, cols = 3 }: { label: string; children: React.ReactNode; cols?: 3 | 4 }) {
  return (
    <section>
      <Label className="mb-3">{label}</Label>
      <div className={`grid gap-3 sm:grid-cols-2 ${cols === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>{children}</div>
    </section>
  );
}

function Choice({ on, onClick, label, hint }: { on: boolean; onClick: () => void; label: string; hint?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className="rounded-[18px] border-2 px-5 py-5 text-left transition hover:border-white/50"
      style={{
        borderColor: on ? "#ff2e93" : "rgb(255 255 255 / 0.14)",
        background: on ? "rgb(255 46 147 / 0.1)" : "#0e0e11",
      }}
    >
      <span className="block font-display text-4xl font-black uppercase leading-none">{label}</span>
      {hint && <span className="mt-2 block text-base text-white/55">{hint}</span>}
    </button>
  );
}
