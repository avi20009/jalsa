"use client";

import { useState } from "react";
import { CROWDS, LANGUAGES, LENGTHS, STYLES, VIBES } from "@/lib/languages";
import type { Crowd, LanguageId, MixStyle, SetAnswers, Vibe } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { GridBackdrop, Heading, Kicker, Label, Logo, PrimaryButton } from "./ui";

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

  const titles = ["What are we playing?", "What's the vibe?", "Last thing."];
  const subs = [
    "Pick every language the room wants. Tap a picked one's moods to narrow it down.",
    "This shapes the energy of the whole set.",
    "How big is the party, and how should it mix?",
  ];
  const summary = [
    langs.length ? `${langs.length} selected` : "None selected",
    VIBES.find((v) => v.id === vibe)?.label ?? "",
    [CROWDS.find((c) => c.id === crowd)?.label, LENGTHS.find((l) => l.minutes === minutes)?.label, STYLES.find((s) => s.id === style)?.label].join(" · "),
  ];

  return (
    <div className="relative flex min-h-screen flex-col">
      <GridBackdrop />
      <header className="relative z-10 border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 md:px-10">
          <Logo onClick={onHome} />
          <ol className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.08em]" aria-label={`Step ${step + 1} of 3`}>
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex items-center gap-2">
                <span className={i === step ? "text-fg" : i < step ? "text-signal" : "text-faint"}>{String(i + 1).padStart(2, "0")}</span>
                {i < 2 && <span className={`h-px w-5 md:w-8 ${i < step ? "bg-signal" : "bg-line2"}`} />}
              </li>
            ))}
          </ol>
        </div>
      </header>

      <div className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-5 pb-36 pt-10 md:px-10 md:pt-14">
        <div key={step} className="rise">
          <div className="flex items-center justify-between gap-4">
            <Kicker>Step {step + 1} of 3</Kicker>
            {step > 0 && (
              <button onClick={() => setStep(step - 1)} className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute transition hover:text-fg">
                ← Back
              </button>
            )}
          </div>
          <Heading className="mt-5">{titles[step]}</Heading>
          <p className="mt-4 max-w-2xl text-lg text-mute">{subs[step]}</p>

          {step === 0 && (
            <div className="mt-10 grid gap-3 md:grid-cols-2">
              {LANGUAGES.map((lang) => {
                const on = langs.includes(lang.id);
                const count = counts[lang.id] ?? 0;
                const empty = count === 0;
                return (
                  <div
                    key={lang.id}
                    className="relative overflow-hidden rounded-md border bg-panel transition-colors"
                    style={{ borderColor: on ? lang.color : "var(--color-line)", background: on ? "var(--color-panel2)" : undefined }}
                  >
                    <span className="absolute inset-y-0 left-0 w-[3px] transition-opacity" style={{ background: lang.color, opacity: on ? 1 : 0 }} />
                    <button
                      onClick={() => toggleLang(lang.id)}
                      aria-pressed={on}
                      disabled={empty && !on}
                      className="flex w-full items-start justify-between gap-4 px-5 py-5 text-left transition hover:bg-white/[0.015] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span>
                        <span className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute">
                          <span className="h-2 w-2 rounded-[1px]" style={{ background: lang.color }} />
                          <span className="tnum">{empty ? "Needs YouTube search" : `${count} songs`}</span>
                        </span>
                        <span className="mt-3 block text-[28px] font-semibold leading-none tracking-[-0.035em] md:text-[32px]">{lang.label}</span>
                      </span>
                      <span
                        className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[3px] border text-[11px] font-black text-ink transition"
                        style={{ borderColor: on ? lang.color : "var(--color-line2)", background: on ? lang.color : "transparent" }}
                      >
                        {on ? "✓" : ""}
                      </span>
                    </button>
                    {on && lang.moods.length > 1 && (
                      <div className="flex flex-wrap gap-1.5 px-5 pb-5">
                        {lang.moods.map((m) => {
                          const key = `${lang.id}:${m.id}`;
                          const mOn = moods.includes(key);
                          return (
                            <button
                              key={m.id}
                              onClick={() => toggleMood(key)}
                              aria-pressed={mOn}
                              className={`rounded-[4px] border px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] transition ${mOn ? "border-fg bg-fg text-ink" : "border-line2 text-mute hover:border-fg/50 hover:text-fg"}`}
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
            <div className="mt-10 grid gap-3 md:grid-cols-2">
              {VIBES.map((v, i) => {
                const on = vibe === v.id;
                return (
                  <button
                    key={v.id}
                    onClick={() => {
                      setVibe(v.id);
                      setStep(2);
                    }}
                    aria-pressed={on}
                    className={`rounded-md border bg-panel p-5 text-left transition hover:border-fg/40 ${on ? "border-signal bg-panel2" : "border-line"}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-medium text-faint">{String(i + 1).padStart(2, "0")}</span>
                      {on && <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-signal">Selected</span>}
                    </div>
                    <EnergyArc vibe={v.id} crowd={crowd} compact height={56} className="mt-3" />
                    <span className="mt-5 block text-[28px] font-semibold leading-none tracking-[-0.035em]">{v.label}</span>
                    <span className="mt-2 block text-mute">{v.hint}</span>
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

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 md:px-10">
          <div className="min-w-0">
            <Label className="text-faint">Your set</Label>
            <div className="mt-1 truncate text-sm font-semibold text-fg md:text-base">{summary[step]}</div>
          </div>
          <PrimaryButton
            size="lg"
            arrow={!(step === 0 && langs.length === 0)}
            disabled={step === 0 && langs.length === 0}
            onClick={() => (step === 2 ? finish() : setStep(step + 1))}
          >
            {step === 0 && langs.length === 0 ? "Pick at least one" : step === 2 ? "Build my set" : "Next"}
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
      className={`relative rounded-md border bg-panel px-5 py-5 text-left transition hover:border-fg/40 ${on ? "border-signal bg-panel2" : "border-line"}`}
    >
      <span
        className="absolute right-4 top-4 h-2.5 w-2.5 rounded-full border transition"
        style={{ borderColor: on ? "#ff5b1f" : "var(--color-line2)", background: on ? "#ff5b1f" : "transparent" }}
      />
      <span className="block text-[26px] font-semibold leading-none tracking-[-0.035em]">{label}</span>
      {hint && <span className="mt-2 block text-sm text-mute">{hint}</span>}
    </button>
  );
}
