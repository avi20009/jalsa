"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeckEngine, type EngineEvent, type EngineState, fmt, type Position } from "@/lib/engine";
import { LANG_BY_ID, MIX_LABEL, STYLES, VIBES } from "@/lib/languages";
import { resolveMany } from "@/lib/resolve";
import { buildSet, ENDLESS_SHAPE_SONGS, intensity, songCountFor } from "@/lib/setBuilder";
import { allTempos, isPlayable, learnFromSeek, learnFromSkip, saveSet, saveTune, skipPenalties, toCue, tuneKey } from "@/lib/store";
import type { Cue, MixStyle, SetAnswers, Song, Vibe } from "@/lib/types";
import { EnergyArc } from "./EnergyArc";
import { Equalizer } from "./Equalizer";
import { SearchSheet } from "./SearchSheet";
import { Chip, GhostButton, Glow, Label, Logo, PrimaryButton } from "./ui";

/** Header buttons: compact on phones so they fit on one row. */
const topBtn = "h-10 px-3 text-base md:h-12 md:px-5 md:text-lg";

function canFadeHere(): boolean {
  if (typeof navigator === "undefined") return true;
  const ua = navigator.userAgent;
  return !(/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
}

export function Party({
  answers: initialAnswers,
  songs,
  catalog,
  onExit,
}: {
  answers: SetAnswers;
  songs: Song[];
  catalog: Song[];
  onExit: () => void;
}) {
  const hostA = useRef<HTMLDivElement>(null);
  const hostB = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const engineRef = useRef<DeckEngine | null>(null);
  const answersRef = useRef(initialAnswers);

  const [answers, setAnswers] = useState(initialAnswers);
  const [state, setState] = useState<EngineState | null>(null);
  const [pos, setPos] = useState<Position | null>(null);
  const [mix, setMix] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [stuck, setStuck] = useState(false);
  const [volume, setVolume] = useState(1);
  const [tab, setTab] = useState<"next" | "played">("next");
  const [showSearch, setShowSearch] = useState(false);
  const [showVibe, setShowVibe] = useState(false);
  const [partyMode, setPartyMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [flashKey, setFlashKey] = useState(0);
  const canFade = useMemo(() => canFadeHere(), []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3200);
  }, []);

  // Where the night's shape (slope, waves…) started, so new songs keep following it.
  const shapeRef = useRef<{ from?: number; offset: number; total: number }>({
    offset: 0,
    total: initialAnswers.minutes ? songCountFor(initialAnswers.minutes) : ENDLESS_SHAPE_SONGS,
  });

  const moreSongs = useCallback(
    async (count: number, a: SetAnswers, replacing = false): Promise<Cue[]> => {
      const st = engineRef.current?.getState();
      const queue = replacing ? [] : (st?.queue ?? []);
      const used = new Set<string>([
        ...(st?.history.map((h) => h.cue.id) ?? []),
        ...queue.map((c) => c.id),
        ...(st?.live ? [st.live.cue.id] : []),
      ]);
      const recent = [...(st?.history ?? []).map((h) => h.cue as Song), ...queue].slice(-4);
      const sofar = (st?.history.length ?? 0) + queue.length;
      const shape = shapeRef.current;
      const opts = {
        count,
        recent,
        startIndex: Math.max(0, sofar - shape.offset),
        total: shape.total,
        from: shape.from,
        penalty: skipPenalties(),
        tempos: allTempos(),
      };
      let picks = buildSet(catalog, a, { ...opts, exclude: used });
      if (!picks.length) {
        const lastFew = new Set([...(st?.history.slice(-6).map((h) => h.cue.id) ?? []), ...(st?.queue.map((c) => c.id) ?? [])]);
        picks = buildSet(catalog, a, { ...opts, exclude: lastFew });
      }
      await resolveMany(picks.filter((s) => !isPlayable(s)));
      return picks.map(toCue).filter((c): c is Cue => !!c);
    },
    [catalog],
  );

  const onEvent = useCallback(
    async (e: EngineEvent) => {
      switch (e.type) {
        case "drop":
          setFlashKey((k) => k + 1);
          break;
        case "unavailable":
          flash(`Skipped “${e.cue.title}”: that video can't play here.`);
          break;
        case "skip":
          learnFromSkip(e.cue.id, e.sinceStart);
          break;
        case "seek":
          if (learnFromSeek(tuneKey(e.cue.id, e.cue.yt[0]), e.from, e.to, e.sinceStart))
            flash(`Got it. “${e.cue.title}” starts at ${fmt(e.to)} next time.`);
          break;
        case "low-queue":
          if (answersRef.current.minutes === null) engineRef.current?.append(await moreSongs(8, answersRef.current));
          break;
      }
    },
    [flash, moreSongs],
  );

  // Boot the decks.
  useEffect(() => {
    if (!hostA.current || !hostB.current) return;
    const engine = new DeckEngine(
      { A: hostA.current, B: hostB.current },
      {
        style: answersRef.current.style,
        vibe: answersRef.current.vibe,
        canFade,
        onState: setState,
        onEvent: (e) => void onEvent(e),
        onLog: (m) => console.debug("[jalsa]", m),
      },
    );
    engineRef.current = engine;
    if (process.env.NODE_ENV !== "production") (window as unknown as { __jalsa?: DeckEngine }).__jalsa = engine;
    let cancelled = false;
    engine
      .init()
      .then(() => {
        if (!cancelled) engine.start(songs.map(toCue).filter((c): c is Cue => !!c));
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    const poll = window.setInterval(() => {
      setPos(engine.getPosition());
      setMix(engine.getMix());
    }, 100);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (!state?.started || state.live?.playing) return;
    const t = window.setTimeout(() => setStuck(true), 5000);
    return () => window.clearTimeout(t);
  }, [state?.started, state?.live?.playing]);
  const showStuck = stuck && !!state?.started && !state.live?.playing;

  // Keep the screen awake; warn before closing mid-party.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const grab = () => nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    grab();
    const onVis = () => document.visibilityState === "visible" && grab();
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("beforeunload", onUnload);
      lock?.release().catch(() => {});
    };
  }, []);

  const live = state?.live ?? null;
  const cue = live?.cue ?? null;
  const next = state?.queue[0] ?? null;
  const color = cue ? (cue.custom ? "#ffffff" : (LANG_BY_ID[cue.lang]?.color ?? "#ff2e93")) : "#ff2e93";
  const paused = !!state?.paused;
  const playing = !!live?.playing && !paused;

  const markStart = useCallback(() => {
    if (!cue || !pos) return;
    saveTune(tuneKey(cue.id, cue.yt[0]), { inS: Math.round(pos.t * 10) / 10, source: "manual" });
    flash(`Saved: “${cue.title}” starts at ${fmt(pos.t)} from now on.`);
  }, [cue, pos, flash]);

  const markEnd = useCallback(() => {
    if (!cue || !pos) return;
    const t = Math.round(pos.t * 10) / 10;
    saveTune(tuneKey(cue.id, cue.yt[0]), { outS: t, source: "manual" });
    engineRef.current?.setLiveCut(t);
    flash(`Saved: “${cue.title}” mixes out at ${fmt(t)}.`);
  }, [cue, pos, flash]);

  const togglePartyMode = useCallback(() => {
    setPartyMode((on) => {
      const nextOn = !on;
      if (nextOn) root.current?.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      return nextOn;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showSearch || showVibe) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const engine = engineRef.current;
      if (!engine) return;
      const k = e.key.toLowerCase();
      if (e.key === " ") {
        e.preventDefault();
        engine.togglePause();
      } else if (e.key === "ArrowRight") engine.skip();
      else if (k === "e") engine.extend(30);
      else if (k === "f") engine.playFull();
      else if (k === "s") markStart();
      else if (k === "d") markEnd();
      else if (k === "p") togglePartyMode();
      else if (e.key === "/") {
        e.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSearch, showVibe, markStart, markEnd, togglePartyMode]);

  useEffect(() => {
    const onFs = () => !document.fullscreenElement && setPartyMode(false);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(() => {
    engineRef.current?.setMaster(volume);
  }, [volume]);

  const applyVibe = async (vibe: Vibe, style: MixStyle) => {
    const a = { ...answersRef.current, vibe, style };
    answersRef.current = a;
    setAnswers(a);
    setShowVibe(false);
    engineRef.current?.setOptions({ vibe, style });
    flash("Switching it up…");
    // The new shape starts from where the room is right now, so it never jumps.
    const st = engineRef.current?.getState();
    const liveCue = st?.live?.cue;
    const remaining = Math.max(8, st?.queue.length ?? 8);
    shapeRef.current = {
      from: liveCue ? intensity(liveCue, liveCue.bpm) : undefined,
      offset: st?.history.length ?? 0,
      total: a.minutes ? remaining : ENDLESS_SHAPE_SONGS,
    };
    const cues = await moreSongs(remaining, a, true);
    if (cues.length) {
      engineRef.current?.setQueue(cues);
      flash(`New vibe: ${VIBES.find((v) => v.id === vibe)?.label}.`);
    }
  };

  const keepGoing = async () => {
    const a = { ...answersRef.current, minutes: null };
    answersRef.current = a;
    setAnswers(a);
    const cues = await moreSongs(10, a);
    if (cues.length) {
      engineRef.current?.playNext(cues[0]);
      engineRef.current?.append(cues.slice(1));
    }
  };

  const doSave = () => {
    const all: Song[] = [...(state?.history.map((h) => h.cue) ?? []), ...(state?.queue ?? [])];
    saveSet({
      id: `set-${Date.now()}`,
      name: `${VIBES.find((v) => v.id === answers.vibe)?.label} · ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" })}`,
      createdAt: new Date().toISOString(),
      answers,
      songIds: all.map((s) => s.id),
      custom: all.filter((s) => s.custom),
    });
    setSaved(true);
    flash("Set saved. It's on the home screen.");
  };

  const allSongs = useMemo(() => [...(state?.history.map((h) => h.cue) ?? []), ...(state?.queue ?? [])], [state?.history, state?.queue]);
  const nowIndex = Math.max(0, (state?.history.length ?? 1) - 1);
  const mixIn = pos?.mixAt != null ? pos.mixAt - pos.t : null;
  const planText = pos?.plan
    ? [
        MIX_LABEL[pos.plan.kind],
        pos.plan.tempo === "match" ? "tempos matched" : null,
        pos.plan.bars ? "on the bar" : pos.plan.phrase ? "on the phrase" : null,
        pos.plan.chorus ? "into the chorus" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <div ref={root} className="relative min-h-screen overflow-hidden bg-void">
      <Glow hue={color} intensity={playing ? 1 : 0.45} />
      {/* The two YouTube decks play invisibly; the screen shows JALSA's own visuals. */}
      <div className="pointer-events-none fixed bottom-0 left-0 -z-10 h-[180px] w-[320px] overflow-hidden opacity-0" aria-hidden>
        <div ref={hostA} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
        <div ref={hostB} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
      </div>
      {showStuck && !error && (
        <button
          onClick={() => {
            engineRef.current?.kick();
            setStuck(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-void/85 font-display text-6xl font-black uppercase text-hot backdrop-blur"
        >
          Tap to start the music ▶
        </button>
      )}
      {error && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-void/90 p-6 text-center backdrop-blur">
          <div>
            <p className="font-display text-6xl font-black uppercase">Can&apos;t reach YouTube</p>
            <p className="mt-3 text-lg text-white/60">{error}</p>
            <PrimaryButton className="mt-6" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </PrimaryButton>
          </div>
        </div>
      )}
      {flashKey > 0 && (
        <div
          key={flashKey}
          className="pointer-events-none fixed inset-0 z-40"
          style={{ background: `radial-gradient(circle at 50% 40%, ${color}, transparent 70%)`, animation: "flash 0.7s ease-out forwards" }}
        />
      )}

      <header className={`relative z-20 mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-5 pt-5 md:px-8 ${partyMode ? "opacity-0 transition-opacity hover:opacity-100" : ""}`}>
        <Logo onClick={onExit} />
        <div className="flex flex-wrap justify-end gap-2">
          <GhostButton className={topBtn} onClick={() => setShowSearch(true)}>
            ＋ Song
          </GhostButton>
          <GhostButton className={topBtn} onClick={() => setShowVibe(true)}>
            Vibe
          </GhostButton>
          <GhostButton className={`${topBtn} hidden sm:inline-block`} onClick={togglePartyMode}>
            {partyMode ? "Exit full" : "Full screen"}
          </GhostButton>
          <GhostButton className={topBtn} onClick={doSave} disabled={saved}>
            {saved ? "Saved ✓" : "Save"}
          </GhostButton>
        </div>
      </header>

      <main className={`relative z-10 mx-auto grid max-w-[1500px] gap-8 px-5 pb-10 pt-6 md:px-8 ${partyMode ? "" : "lg:grid-cols-[minmax(0,1fr)_400px]"}`}>
        <section className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 rounded-full bg-hot px-3 py-1 font-display text-lg font-black uppercase text-ink">
              <span className={`h-2 w-2 rounded-full bg-ink ${playing ? "animate-pulse" : ""}`} />
              {paused ? "Paused" : live?.playing ? "Live" : "Loading"}
            </span>
            {live?.playing && <Label>Deck {live.deck}</Label>}
            {state?.fading && <span className="font-display text-xl font-black uppercase text-ice glow-ice">Mixing</span>}
          </div>

          <h2 key={cue?.id ?? "none"} className="rise mt-5 font-display font-black uppercase leading-[0.84] tracking-tight" style={{ fontSize: partyMode ? "clamp(72px,11vw,200px)" : "clamp(60px,8.5vw,150px)" }}>
            {cue?.title ?? (error ? "No signal" : "Getting the decks ready")}
          </h2>
          <p className="mt-3 truncate text-2xl text-white/60 md:text-3xl">{cue?.artist ?? " "}</p>

          <div className="mt-5 flex flex-wrap gap-2">
            {cue && <Chip color={color}>{cue.custom ? "Added by you" : LANG_BY_ID[cue.lang]?.label}</Chip>}
            {cue?.bpm ? <Chip>{Math.round(cue.bpm)} BPM</Chip> : null}
            {cue?.src === "lrclib" && <Chip color="#29e7ff">Chorus mapped</Chip>}
            {cue?.src === "manual" && <Chip color="#29e7ff">Tuned by you</Chip>}
          </div>

          <Equalizer className={`mt-8 w-full ${partyMode ? "h-56" : "h-36"}`} bars={partyMode ? 80 : 56} bpm={cue?.bpm ?? 118} energy={cue?.energy ?? 3} active={playing} colors={[color, "#29e7ff"]} />

          <Timeline pos={pos} cue={cue} full={!!live?.full} color={color} onSeek={(t) => engineRef.current?.seek(t)} />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-base">
            <span className="font-display text-2xl font-extrabold tabular-nums text-white/70">
              {fmt(pos?.t ?? 0)} <span className="text-white/30">/ {fmt(pos?.dur ?? 0)}</span>
            </span>
            <span className="font-display text-2xl font-extrabold uppercase text-white/70">
              {state?.fading ? (
                <span className="text-ice">Mixing now</span>
              ) : live?.full ? (
                "Playing to the end"
              ) : mixIn != null ? (
                <>
                  Next mix in <span className="text-hot tabular-nums">{fmt(Math.max(0, mixIn))}</span>
                </>
              ) : next ? (
                "Lining up the next song…"
              ) : (
                ""
              )}
            </span>
          </div>
          {planText && !state?.fading && <p className="mt-1 text-right text-sm font-bold uppercase tracking-[0.2em] text-white/40">{planText}</p>}

          {!partyMode && (
            <>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  onClick={() => engineRef.current?.togglePause()}
                  aria-label={paused ? "Play" : "Pause"}
                  className="grid h-20 w-20 place-items-center rounded-full bg-hot text-3xl text-ink shadow-[0_0_40px_rgba(255,46,147,0.6)] transition hover:scale-105 active:scale-95"
                >
                  {paused ? "▶" : "❚❚"}
                </button>
                <GhostButton size="lg" onClick={() => engineRef.current?.skip()} title="Shortcut: →">
                  Skip ⏭
                </GhostButton>
                <GhostButton size="lg" onClick={() => engineRef.current?.extend(30)} disabled={!!live?.full} title="Shortcut: E">
                  +30s
                </GhostButton>
                <GhostButton size="lg" onClick={() => engineRef.current?.playFull()} disabled={!!live?.full} title="Shortcut: F">
                  {live?.full ? "Full ✓" : "Full song"}
                </GhostButton>
                <label className="ml-auto flex items-center gap-3 text-white/60">
                  <span className="text-xs font-bold uppercase tracking-[0.25em]">Vol</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-32 accent-[#ff2e93]"
                    aria-label="Volume"
                  />
                </label>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-xs font-bold uppercase tracking-[0.25em] text-white/40">Fix this song</span>
                <button onClick={markStart} className="rounded-xl border-2 border-white/12 px-3 py-2 text-sm font-bold text-white/70 hover:border-white/50" title="Shortcut: S">
                  Good part starts here
                </button>
                <button onClick={markEnd} className="rounded-xl border-2 border-white/12 px-3 py-2 text-sm font-bold text-white/70 hover:border-white/50" title="Shortcut: D">
                  Mix out here
                </button>
              </div>
              {!canFade && (
                <p className="mt-3 text-sm text-white/50">On iPhone and iPad, YouTube can&apos;t blend volume, so mixes become clean cuts on the beat. A laptop gives the full blend.</p>
              )}
              <p className="mt-4 text-xs text-white/30">Space pause · → skip · E +30s · F full song · S/D fix the song · / search · P full screen</p>
            </>
          )}
        </section>

        <aside className={partyMode ? "hidden" : "min-w-0 space-y-5"}>
          {!partyMode && (
            <>
              <div className="rounded-[22px] border-2 border-white/10 bg-panel p-5">
                <div className="flex items-center justify-between">
                  <Label>Up next</Label>
                  <Crossfader mix={mix} fading={!!state?.fading} />
                </div>
                {next ? (
                  <>
                    <div className="mt-3 truncate font-display text-4xl font-black uppercase leading-none">{next.title}</div>
                    <div className="mt-1 truncate text-white/55">{next.artist}</div>
                    <div className="mt-3 text-xs font-bold uppercase tracking-[0.2em]">
                      {state?.next?.cue.id === next.id && (state.next.status === "ready" || state.next.status === "armed") ? (
                        <span className="text-ice">Loaded on the other deck</span>
                      ) : (
                        <span className="text-white/40">Loading…</span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-3 text-white/45">{answers.minutes === null ? "Picking more songs…" : "That's the last one. Add more with ＋ Song."}</div>
                )}
              </div>

              <div className="rounded-[22px] border-2 border-white/10 bg-panel p-4">
                <EnergyArc vibe={answers.vibe} crowd={answers.crowd} songs={allSongs} current={nowIndex} height={64} compact />
                <div className="mt-3 flex gap-1 rounded-xl bg-void p-1">
                  {(["next", "played"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      className="flex-1 rounded-lg py-2 font-display text-lg font-black uppercase transition"
                      style={{ background: tab === t ? "#ff2e93" : "transparent", color: tab === t ? "#050505" : "rgb(255 255 255 / 0.55)" }}
                    >
                      {t === "next" ? `Queue · ${Math.max(0, (state?.queue.length ?? 1) - 1)}` : `Played · ${state?.history.length ?? 0}`}
                    </button>
                  ))}
                </div>
                <ol className="scrollbar-thin mt-2 max-h-[44vh] space-y-1 overflow-y-auto pr-1">
                  {tab === "next" &&
                    state?.queue.slice(1).map((c, j) => {
                      const i = j + 1;
                      return (
                        <li
                          key={c.id}
                          draggable
                          onDragStart={() => setDrag(i)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (drag !== null) engineRef.current?.move(drag, i);
                            setDrag(null);
                          }}
                          className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5"
                          style={{ opacity: drag === i ? 0.4 : 1 }}
                        >
                          <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: c.custom ? "#fff" : LANG_BY_ID[c.lang].color }} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-display text-xl font-extrabold uppercase leading-tight">{c.title}</div>
                            <div className="truncate text-xs text-white/45">{c.artist}</div>
                          </div>
                          <div className="flex shrink-0 gap-1 opacity-0 transition group-hover:opacity-100">
                            <Small label="Play next" onClick={() => engineRef.current?.move(i, 0)}>⤒</Small>
                            <Small label="Remove" onClick={() => engineRef.current?.remove(c.id)}>✕</Small>
                          </div>
                        </li>
                      );
                    })}
                  {tab === "played" &&
                    state?.history
                      .slice()
                      .reverse()
                      .map((h, i) => (
                        <li key={`${h.cue.id}-${h.at}`} className="flex items-center gap-3 rounded-xl px-2 py-2">
                          <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: h.cue.custom ? "#fff" : LANG_BY_ID[h.cue.lang].color, opacity: i === 0 ? 1 : 0.35 }} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-display text-xl font-extrabold uppercase leading-tight">{h.cue.title}</div>
                            <div className="truncate text-xs text-white/45">
                              {i === 0 ? "Playing now" : new Date(h.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                            </div>
                          </div>
                        </li>
                      ))}
                </ol>
              </div>
            </>
          )}
        </aside>
      </main>

      {state?.finished && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-void/90 p-6 backdrop-blur-md">
          <div className="rise max-w-2xl text-center">
            <h2 className="font-display text-[clamp(64px,12vw,160px)] font-black uppercase leading-[0.85]">
              That&apos;s a <span className="text-hot glow-hot">wrap</span>
            </h2>
            <p className="mt-4 text-xl text-white/60">{state.history.length} songs played. One more?</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <PrimaryButton onClick={keepGoing}>Keep it going</PrimaryButton>
              <GhostButton size="lg" onClick={doSave} disabled={saved}>
                {saved ? "Saved ✓" : "Save set"}
              </GhostButton>
              <GhostButton size="lg" onClick={onExit}>
                New set
              </GhostButton>
            </div>
          </div>
        </div>
      )}

      {showVibe && <VibeSheet vibe={answers.vibe} style={answers.style} onClose={() => setShowVibe(false)} onApply={applyVibe} />}

      <SearchSheet
        open={showSearch}
        onClose={() => setShowSearch(false)}
        onPick={(song, how) => {
          const c = toCue(song);
          if (!c) return;
          if (how === "next") engineRef.current?.playNext(c);
          else engineRef.current?.append([c]);
          flash(how === "next" ? `“${song.title}” plays next.` : `“${song.title}” added.`);
        }}
      />

      {toast && (
        <div className="rise fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-2xl border-2 border-hot/40 bg-panel2 px-5 py-3 text-center font-bold shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function Timeline({
  pos,
  cue,
  full,
  color,
  onSeek,
}: {
  pos: Position | null;
  cue: Cue | null;
  full: boolean;
  color: string;
  onSeek: (t: number) => void;
}) {
  const dur = pos?.dur && pos.dur > 0 ? pos.dur : 0;
  const pct = (v: number) => (dur ? Math.min(100, Math.max(0, (v / dur) * 100)) : 0);
  const cut = pos && Number.isFinite(pos.cut) ? pos.cut : dur;
  // Merge chorus sections that touch, so the bar shows clean blocks.
  const chorus = useMemo(() => {
    const out: [number, number][] = [];
    for (const [s, e] of [...(cue?.chorus ?? [])].sort((a, b) => a[0] - b[0])) {
      const last = out[out.length - 1];
      if (last && s - last[1] < 3) last[1] = Math.max(last[1], e);
      else out.push([s, e]);
    }
    return out;
  }, [cue?.chorus]);
  return (
    <div
      role="slider"
      aria-label="Song position"
      aria-valuemin={0}
      aria-valuemax={Math.round(dur)}
      aria-valuenow={Math.round(pos?.t ?? 0)}
      tabIndex={0}
      onClick={(e) => {
        if (!dur) return;
        const r = e.currentTarget.getBoundingClientRect();
        onSeek(((e.clientX - r.left) / r.width) * dur);
      }}
      className="relative mt-6 h-16 cursor-pointer overflow-hidden rounded-2xl border-2 border-white/10 bg-white/[0.03]"
    >
      {pos && dur > 0 && (
        <>
          {chorus.map(([s, e], i) => (
            <div key={i} className="absolute inset-y-0 bg-white/[0.07]" style={{ left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` }}>
              {pct(e) - pct(s) > 7 && (
                <span className="absolute left-2 top-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">Chorus</span>
              )}
            </div>
          ))}
          <div
            className="absolute inset-y-2 rounded-lg"
            style={{ left: `${pct(pos.entry)}%`, width: `${Math.max(0, pct(cut) - pct(pos.entry))}%`, boxShadow: `inset 0 0 0 2px ${color}`, background: `${color}22` }}
          />
          <div className="absolute inset-y-0 left-0 bg-white/[0.06]" style={{ width: `${pct(pos.t)}%` }} />
          {!full && pos.mixAt != null && (
            <>
              <div className="absolute inset-y-0 w-0.5 bg-ice shadow-[0_0_12px_#29e7ff]" style={{ left: `${pct(pos.mixAt)}%` }} />
              <span className="absolute bottom-1.5 -translate-x-full pr-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-ice" style={{ left: `${pct(pos.mixAt)}%` }}>
                Mix
              </span>
            </>
          )}
          {!full && pos.plan && (
            <span
              className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-hot shadow-[0_0_12px_#ff2e93]"
              style={{ left: `${pct(pos.plan.landAtOut)}%` }}
              title="Next song drops here"
            />
          )}
          <div className="absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-white shadow-[0_0_16px_white]" style={{ left: `${pct(pos.t)}%` }} />
        </>
      )}
    </div>
  );
}

function Crossfader({ mix, fading }: { mix: number; fading: boolean }) {
  return (
    <div className="flex items-center gap-2" aria-label="Crossfader">
      <span className="font-display text-lg font-black" style={{ color: mix < 0.5 ? "#ff2e93" : "rgb(255 255 255 / 0.3)" }}>A</span>
      <div className="relative h-2 w-24 rounded-full bg-white/12">
        <div
          className="absolute top-1/2 h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded bg-white shadow-[0_0_14px_rgba(41,231,255,0.9)]"
          style={{ left: `${mix * 100}%`, transition: fading ? "none" : "left 250ms ease" }}
        />
      </div>
      <span className="font-display text-lg font-black" style={{ color: mix >= 0.5 ? "#ff2e93" : "rgb(255 255 255 / 0.3)" }}>B</span>
    </div>
  );
}

function VibeSheet({ vibe, style, onClose, onApply }: { vibe: Vibe; style: MixStyle; onClose: () => void; onApply: (v: Vibe, s: MixStyle) => void }) {
  const [v, setV] = useState(vibe);
  const [s, setS] = useState(style);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-void/75 backdrop-blur-sm md:items-center" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="rise w-full max-w-2xl rounded-t-[26px] border-2 border-white/12 bg-panel p-6 md:rounded-[26px]">
        <h3 className="font-display text-6xl font-black uppercase leading-none">Change the vibe</h3>
        <p className="mt-2 text-white/55">This song keeps playing. Everything after it changes.</p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {VIBES.map((x) => (
            <button
              key={x.id}
              onClick={() => setV(x.id)}
              className="rounded-2xl border-2 px-4 py-3 text-left"
              style={{ borderColor: v === x.id ? "#ff2e93" : "rgb(255 255 255 / 0.12)", background: v === x.id ? "rgb(255 46 147 / 0.1)" : "transparent" }}
            >
              <div className="font-display text-3xl font-black uppercase leading-none">{x.label}</div>
              <div className="mt-1 text-sm text-white/55">{x.hint}</div>
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {STYLES.map((x) => (
            <button
              key={x.id}
              onClick={() => setS(x.id)}
              className="rounded-2xl border-2 px-3 py-3"
              style={{ borderColor: s === x.id ? "#29e7ff" : "rgb(255 255 255 / 0.12)", background: s === x.id ? "rgb(41 231 255 / 0.1)" : "transparent" }}
            >
              <div className="font-display text-2xl font-black uppercase leading-none">{x.label}</div>
            </button>
          ))}
        </div>
        <PrimaryButton className="mt-6 w-full" onClick={() => onApply(v, s)}>
          Switch it up
        </PrimaryButton>
      </div>
    </div>
  );
}

function Small({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="grid h-8 w-8 place-items-center rounded-lg border-2 border-white/12 text-sm text-white/70 hover:border-white/50">
      {children}
    </button>
  );
}
