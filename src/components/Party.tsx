"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeckEngine, type EngineEvent, type EngineState, fmt, type Position } from "@/lib/engine";
import { LANG_BY_ID, MIX_LABEL, STYLES, VIBES } from "@/lib/languages";
import { resolveMany } from "@/lib/resolve";
import { buildSet, ENDLESS_SHAPE_SONGS, intensity, songCountFor } from "@/lib/setBuilder";
import { allTempos, isPlayable, learnFromSeek, learnFromSkip, saveSet, saveTune, skipPenalties, toCue, tuneKey } from "@/lib/store";
import type { Cue, MixStyle, SetAnswers, Song, Vibe } from "@/lib/types";
import { BeatGrid } from "./BeatGrid";
import { EnergyArc } from "./EnergyArc";
import { ScrambleText } from "./ScrambleText";
import { SearchSheet } from "./SearchSheet";
import { Chip, Cover, GhostButton, GridBackdrop, Label, Logo, PrimaryButton } from "./ui";

/** Header buttons: compact on phones so they fit on one row. */
const topBtn = "h-9 px-3 text-sm md:h-10 md:px-4";

/** A stable number from a string (FNV-1a), for per-song visuals. */
function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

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
  const color = cue ? (cue.custom ? "#ededea" : (LANG_BY_ID[cue.lang]?.color ?? "#ff5b1f")) : "#ff5b1f";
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

  const getPos = useCallback(() => engineRef.current?.getPosition() ?? null, []);

  return (
    <div ref={root} className="relative min-h-screen overflow-hidden bg-bg">
      <GridBackdrop />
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
          className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-6"
        >
          <span className="text-center">
            <span className="mx-auto grid h-20 w-20 place-items-center rounded-md bg-signal text-ink">
              <PlayIcon className="ml-1 h-9 w-9" />
            </span>
            <span className="mt-6 block text-[clamp(32px,5vw,56px)] font-semibold tracking-[-0.04em]">Tap to start the music</span>
            <span className="mt-2 block font-mono text-[11px] uppercase tracking-[0.08em] text-mute">The browser needs one tap before it can play</span>
          </span>
        </button>
      )}
      {error && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-6 text-center">
          <div>
            <Label className="text-signal">Error</Label>
            <p className="mt-3 text-[clamp(32px,5vw,56px)] font-semibold tracking-[-0.04em]">Can&apos;t reach YouTube</p>
            <p className="mt-3 text-mute">{error}</p>
            <PrimaryButton className="mt-7" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </PrimaryButton>
          </div>
        </div>
      )}
      {flashKey > 0 && (
        <div
          key={flashKey}
          className="pointer-events-none fixed inset-0 z-40"
          style={{ boxShadow: `inset 0 0 0 3px ${color}`, background: `${color}12`, animation: "flash 0.6s ease-out forwards" }}
        />
      )}

      <header className={`relative z-20 border-b border-line bg-bg/80 ${partyMode ? "opacity-0 transition-opacity hover:opacity-100" : ""}`}>
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-3 px-5 md:px-8">
          <div className="flex min-w-0 items-center gap-6">
            <Logo onClick={onExit} className="shrink-0" />
            <StatusPill paused={paused} live={!!live?.playing} className="hidden sm:flex" />
          </div>
          <div className="flex gap-2">
            <GhostButton className={topBtn} onClick={() => setShowSearch(true)}>
              ＋ Song
            </GhostButton>
            <GhostButton className={topBtn} onClick={() => setShowVibe(true)}>
              Vibe
            </GhostButton>
            <GhostButton className={`${topBtn} max-sm:hidden`} onClick={togglePartyMode}>
              {partyMode ? "Exit full" : "Full screen"}
            </GhostButton>
            <GhostButton className={topBtn} onClick={doSave} disabled={saved}>
              {saved ? "Saved ✓" : "Save"}
            </GhostButton>
          </div>
        </div>
      </header>

      <main className={`relative z-10 mx-auto grid max-w-[1500px] gap-6 px-5 pb-10 pt-6 md:px-8 md:pt-8 ${partyMode ? "" : "lg:grid-cols-[minmax(0,1fr)_380px]"}`}>
        <section className="min-w-0">
          {/* Now playing */}
          <div className={partyMode ? "flex flex-col items-center text-center" : "flex items-center gap-5 md:gap-8"}>
            <div
              className={`relative aspect-square shrink-0 overflow-hidden rounded-md border border-line ${partyMode ? "w-[min(30vh,320px)]" : "w-24 sm:w-36 md:w-44 xl:w-52"}`}
            >
              <Cover key={cue?.id ?? "none"} id={cue?.yt[0]} color={color} className="rise absolute inset-0 h-full w-full rounded-none" />
              {live?.playing && (
                <span className="absolute left-1.5 top-1.5 rounded-[3px] bg-black/75 px-1.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-fg">
                  Deck {live.deck}
                </span>
              )}
            </div>
            <div className={`min-w-0 ${partyMode ? "mt-6 w-full" : "flex-1"}`}>
              <div className={`flex flex-wrap items-center gap-2 ${partyMode ? "justify-center" : ""}`}>
                <StatusPill paused={paused} live={!!live?.playing} className="mr-1 sm:hidden" />
                {cue && <Chip color={color}>{cue.custom ? "Added by you" : LANG_BY_ID[cue.lang]?.label}</Chip>}
                {cue?.bpm ? <Chip>{Math.round(cue.bpm)} BPM</Chip> : null}
                {cue?.src === "lrclib" && <Chip color="#2fd48a">Chorus mapped</Chip>}
                {cue?.src === "manual" && <Chip color="#2fd48a">Tuned by you</Chip>}
                {state?.fading && <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-blue">● Mixing</span>}
              </div>
              <h2
                className="mt-3 line-clamp-2 font-semibold leading-[0.95] tracking-[-0.045em] [overflow-wrap:anywhere]"
                style={{ fontSize: partyMode ? "clamp(56px,8vw,140px)" : "clamp(34px,5vw,84px)" }}
              >
                <ScrambleText text={cue?.title ?? (error ? "No signal" : "Getting the decks ready")} />
              </h2>
              <p className="mt-2 truncate text-lg text-mute md:text-xl">{cue?.artist ?? " "}</p>
            </div>
          </div>

          <BeatGrid
            cue={cue}
            getPos={getPos}
            color={color}
            playing={playing}
            fading={!!state?.fading}
            full={!!live?.full}
            onSeek={(t) => engineRef.current?.seek(t)}
          />

          <Timeline pos={pos} cue={cue} full={!!live?.full} color={color} onSeek={(t) => engineRef.current?.seek(t)} />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-sm">
            <span className="tnum text-fg">
              {fmt(pos?.t ?? 0)} <span className="text-faint">/ {fmt(pos?.dur ?? 0)}</span>
            </span>
            <span className="text-xs uppercase tracking-[0.08em] text-mute">
              {state?.fading ? (
                <span className="text-blue">Mixing now</span>
              ) : live?.full ? (
                "Playing to the end"
              ) : mixIn != null ? (
                <>
                  Next mix in <span className="tnum text-signal">{fmt(Math.max(0, mixIn))}</span>
                </>
              ) : next ? (
                "Lining up the next song…"
              ) : (
                ""
              )}
            </span>
          </div>
          {planText && !state?.fading && <p className="mt-1 text-right font-mono text-[10px] uppercase tracking-[0.08em] text-faint">{planText}</p>}

          {!partyMode && (
            <>
              <div className="mt-6 grid grid-cols-[56px_repeat(3,minmax(0,1fr))] gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
                <button
                  onClick={() => engineRef.current?.togglePause()}
                  aria-label={paused ? "Play" : "Pause"}
                  className="grid h-14 w-14 place-items-center rounded-md bg-signal text-ink transition hover:bg-[#ff7038] active:translate-y-px"
                >
                  {paused ? <PlayIcon className="ml-0.5 h-6 w-6" /> : <PauseIcon className="h-6 w-6" />}
                </button>
                <GhostButton size="lg" className="h-14 max-sm:px-2 max-sm:text-sm" onClick={() => engineRef.current?.skip()} title="Shortcut: →">
                  Skip ⏭
                </GhostButton>
                <GhostButton size="lg" className="h-14 max-sm:px-2 max-sm:text-sm" onClick={() => engineRef.current?.extend(30)} disabled={!!live?.full} title="Shortcut: E">
                  +30s
                </GhostButton>
                <GhostButton size="lg" className="h-14 max-sm:px-2 max-sm:text-sm" onClick={() => engineRef.current?.playFull()} disabled={!!live?.full} title="Shortcut: F">
                  {live?.full ? "Full ✓" : "Full song"}
                </GhostButton>
                <label className="col-span-4 mt-2 flex items-center gap-3 sm:ml-auto sm:mt-0">
                  <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute">Vol</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="min-w-0 flex-1 sm:w-32 sm:flex-none"
                    aria-label="Volume"
                  />
                  <span className="tnum w-8 font-mono text-[11px] text-mute">{Math.round(volume * 100)}</span>
                </label>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Label className="mr-1 max-sm:w-full">Fix this song</Label>
                <button onClick={markStart} className={fixBtn} title="Shortcut: S">
                  Good part starts here
                </button>
                <button onClick={markEnd} className={fixBtn} title="Shortcut: D">
                  Mix out here
                </button>
              </div>
              {!canFade && (
                <p className="mt-3 text-sm text-mute">On iPhone and iPad, YouTube can&apos;t blend volume, so mixes become clean cuts on the beat. A laptop gives the full blend.</p>
              )}
              <div className="mt-6 hidden flex-wrap gap-x-4 gap-y-2 font-mono text-[10px] uppercase tracking-[0.06em] text-faint md:flex">
                {SHORTCUTS.map(([k, l]) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <kbd className="rounded-[3px] border border-line2 bg-panel px-1.5 py-0.5 font-mono text-mute">{k}</kbd>
                    {l}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>

        <aside className={partyMode ? "hidden" : "min-w-0 space-y-3"}>
          {!partyMode && (
            <>
              <div className="rounded-md border border-line bg-panel">
                <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <Label>Up next</Label>
                  <Crossfader mix={mix} fading={!!state?.fading} />
                </div>
                {next ? (
                  <div className="flex items-center gap-3 p-4">
                    <Cover id={next.yt[0]} color={next.custom ? "#ededea" : LANG_BY_ID[next.lang]?.color} className="h-14 w-14" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lg font-semibold leading-tight tracking-[-0.03em]">
                        <ScrambleText text={next.title} />
                      </div>
                      <div className="truncate text-sm text-mute">{next.artist}</div>
                      <div className="mt-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em]">
                        {state?.next?.cue.id === next.id && (state.next.status === "ready" || state.next.status === "armed") ? (
                          <span className="text-green">● Loaded on the other deck</span>
                        ) : (
                          <span className="text-faint">Loading…</span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 text-sm text-mute">{answers.minutes === null ? "Picking more songs…" : "That's the last one. Add more with ＋ Song."}</div>
                )}
              </div>

              <div className="rounded-md border border-line bg-panel">
                <div className="border-b border-line p-4">
                  <EnergyArc vibe={answers.vibe} crowd={answers.crowd} songs={allSongs} current={nowIndex} height={60} compact />
                </div>
                <div className="flex gap-1 border-b border-line p-1.5">
                  {(["next", "played"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      className={`flex-1 rounded-[4px] py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] transition ${tab === t ? "bg-fg text-ink" : "text-mute hover:text-fg"}`}
                    >
                      {t === "next" ? `Queue · ${Math.max(0, (state?.queue.length ?? 1) - 1)}` : `Played · ${state?.history.length ?? 0}`}
                    </button>
                  ))}
                </div>
                <ol className="scrollbar-thin max-h-[46vh] overflow-y-auto p-1.5">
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
                          className="group flex items-center gap-3 rounded-[4px] px-2 py-1.5 transition hover:bg-panel2"
                          style={{ opacity: drag === i ? 0.4 : 1 }}
                        >
                          <span className="tnum w-5 font-mono text-[10px] text-faint">{String(i).padStart(2, "0")}</span>
                          <Cover id={c.yt[0]} color={c.custom ? "#ededea" : LANG_BY_ID[c.lang].color} className="h-9 w-9" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold tracking-[-0.01em]">{c.title}</div>
                            <div className="flex items-center gap-1.5 truncate text-xs text-mute">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-[1px]" style={{ background: c.custom ? "#ededea" : LANG_BY_ID[c.lang].color }} />
                              <span className="truncate">{c.artist}</span>
                            </div>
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
                        <li key={`${h.cue.id}-${h.at}`} className="flex items-center gap-3 rounded-[4px] px-2 py-1.5" style={{ opacity: i === 0 ? 1 : 0.55 }}>
                          <Cover id={h.cue.yt[0]} color={h.cue.custom ? "#ededea" : LANG_BY_ID[h.cue.lang].color} className="h-9 w-9" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold tracking-[-0.01em]">{h.cue.title}</div>
                            <div className="truncate font-mono text-[10px] uppercase tracking-[0.06em] text-mute">
                              {i === 0 ? <span className="text-signal">Playing now</span> : new Date(h.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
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
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-6">
          <div className="rise max-w-2xl text-center">
            <Label className="text-signal">Set complete · {state.history.length} songs</Label>
            <h2 className="mt-4 text-[clamp(56px,10vw,128px)] font-bold leading-[0.9] tracking-[-0.05em]">That&apos;s a wrap.</h2>
            <p className="mt-4 text-lg text-mute">One more?</p>
            <div className="mt-8 flex flex-wrap justify-center gap-2.5">
              <PrimaryButton arrow onClick={keepGoing}>
                Keep it going
              </PrimaryButton>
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
        <div className="rise fixed bottom-6 left-1/2 z-50 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-md border border-line2 bg-panel2 px-4 py-3 text-sm font-medium shadow-[0_20px_60px_-10px_rgba(0,0,0,0.9)]">
          <span className="h-2 w-2 shrink-0 bg-signal" />
          {toast}
        </div>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Space", "Pause"],
  ["→", "Skip"],
  ["E", "+30s"],
  ["F", "Full song"],
  ["S / D", "Fix song"],
  ["/", "Search"],
  ["P", "Full screen"],
];

const fixBtn =
  "rounded-[4px] border border-line2 px-3 py-1.5 text-sm font-medium text-fg/80 transition hover:border-fg/50 hover:text-fg";

function PlayIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M7 4.6v14.8c0 .8.9 1.3 1.6.9l12-7.4c.6-.4.6-1.3 0-1.7l-12-7.4C7.9 3.3 7 3.8 7 4.6Z" />
    </svg>
  );
}

function PauseIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <rect x="5.5" y="4.5" width="4.5" height="15" rx="1" />
      <rect x="14" y="4.5" width="4.5" height="15" rx="1" />
    </svg>
  );
}

function StatusPill({ paused, live, className = "" }: { paused: boolean; live: boolean; className?: string }) {
  const [text, tone, dot] = paused ? ["Paused", "text-mute", "bg-mute"] : live ? ["Live", "text-signal", "bg-signal"] : ["Loading", "text-yellow", "bg-yellow"];
  return (
    <span className={`items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] ${tone} ${className.includes("hidden") ? className : `flex ${className}`}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} style={live && !paused ? { animation: "blink 1s steps(1) infinite" } : undefined} />
      {text}
    </span>
  );
}

const WAVE_BARS = 110;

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
  // A stand-in waveform: the shape is made up per song, but it swells wherever the real choruses are.
  const wave = useMemo(() => {
    let h = hashStr(cue?.id ?? "none") || 1;
    const phase = h % 13;
    const rnd = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296;
    return Array.from({ length: WAVE_BARS }, (_, i) => {
      const t = ((i + 0.5) / WAVE_BARS) * (dur || 1);
      const inChorus = dur > 0 && chorus.some(([s, e]) => t >= s && t <= e);
      const edge = Math.min(1, (i + 1) / 6, (WAVE_BARS - i) / 6);
      const swell = 0.5 + 0.5 * Math.sin(i * 0.33 + phase);
      const v = (0.2 + 0.38 * rnd() + 0.14 * swell + (inChorus ? 0.26 : 0)) * (0.3 + 0.7 * edge);
      return Math.max(0.06, Math.min(1, v));
    });
  }, [cue?.id, chorus, dur]);
  const ready = !!pos && dur > 0;
  const inPeak = (i: number) => {
    if (!ready) return false;
    const t = ((i + 0.5) / WAVE_BARS) * dur;
    return t >= pos!.entry && t <= cut;
  };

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
      className="relative mt-3 h-24 cursor-pointer select-none overflow-hidden rounded-md border border-line bg-panel"
    >
      {ready &&
        chorus.map(([s, e], i) => (
          <div key={i} className="absolute inset-y-0 border-x border-white/[0.04] bg-white/[0.025]" style={{ left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` }}>
            {pct(e) - pct(s) > 7 && <span className="absolute left-1.5 top-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-faint">Chorus</span>}
          </div>
        ))}
      {ready && (
        <div className="absolute inset-y-0" style={{ left: `${pct(pos!.entry)}%`, width: `${Math.max(0, pct(cut) - pct(pos!.entry))}%`, background: `${color}12` }}>
          <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: color }} />
          <span className="absolute bottom-1.5 left-1.5 font-mono text-[9px] uppercase tracking-[0.08em]" style={{ color }}>
            Peak
          </span>
        </div>
      )}
      <WaveBars wave={wave} fill={(i) => (inPeak(i) ? "#5a5a60" : "#2c2c31")} />
      {ready && <WaveBars wave={wave} fill={() => color} style={{ clipPath: `inset(0 ${100 - pct(pos!.t)}% 0 0)` }} />}
      {ready && !full && pos!.mixAt != null && (
        <div className="absolute inset-y-0 w-px bg-blue" style={{ left: `${pct(pos!.mixAt)}%` }}>
          <span className="absolute right-1.5 top-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-blue">Mix</span>
        </div>
      )}
      {ready && !full && pos!.plan && (
        <span
          className="absolute bottom-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-b-[7px] border-x-transparent border-b-blue"
          style={{ left: `${pct(pos!.plan.landAtOut)}%` }}
          title="Next song drops here"
        />
      )}
      {ready && (
        <div className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-fg" style={{ left: `${pct(pos!.t)}%` }}>
          <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 bg-fg" />
        </div>
      )}
    </div>
  );
}

function WaveBars({ wave, fill, style }: { wave: number[]; fill: (i: number) => string; style?: React.CSSProperties }) {
  return (
    <div className="absolute inset-x-3 bottom-6 top-6 flex items-center gap-px md:gap-[2px]" style={style} aria-hidden>
      {wave.map((v, i) => (
        <span key={i} className="flex-1 rounded-[1px]" style={{ height: `${v * 100}%`, background: fill(i) }} />
      ))}
    </div>
  );
}

function Crossfader({ mix, fading }: { mix: number; fading: boolean }) {
  return (
    <div className="flex items-center gap-2 font-mono text-[10px] font-medium" aria-label="Crossfader">
      <span style={{ color: mix < 0.5 ? "#ededea" : "#56565c" }}>A</span>
      <div className="relative h-[3px] w-20 rounded-full bg-line2">
        <div
          className="absolute top-1/2 h-3.5 w-2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-signal"
          style={{ left: `${mix * 100}%`, transition: fading ? "none" : "left 250ms ease" }}
        />
      </div>
      <span style={{ color: mix >= 0.5 ? "#ededea" : "#56565c" }}>B</span>
    </div>
  );
}

function VibeSheet({ vibe, style, onClose, onApply }: { vibe: Vibe; style: MixStyle; onClose: () => void; onApply: (v: Vibe, s: MixStyle) => void }) {
  const [v, setV] = useState(vibe);
  const [s, setS] = useState(style);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="rise w-full max-w-2xl rounded-t-lg border border-line2 bg-panel p-5 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] md:rounded-lg md:p-6"
      >
        <Label>Change the vibe</Label>
        <h3 className="mt-2 text-4xl font-semibold tracking-[-0.04em]">Switch it up.</h3>
        <p className="mt-2 text-mute">This song keeps playing. Everything after it changes.</p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {VIBES.map((x) => (
            <button
              key={x.id}
              onClick={() => setV(x.id)}
              className={`rounded-md border px-4 py-3 text-left transition ${v === x.id ? "border-signal bg-panel2" : "border-line hover:border-fg/40"}`}
            >
              <div className="text-lg font-semibold tracking-[-0.02em]">{x.label}</div>
              <div className="mt-0.5 text-sm text-mute">{x.hint}</div>
            </button>
          ))}
        </div>
        <Label className="mb-2 mt-5">Mixing style</Label>
        <div className="grid grid-cols-3 gap-2">
          {STYLES.map((x) => (
            <button
              key={x.id}
              onClick={() => setS(x.id)}
              className={`rounded-md border px-3 py-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] transition ${s === x.id ? "border-fg bg-fg text-ink" : "border-line2 text-mute hover:border-fg/50 hover:text-fg"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <PrimaryButton className="mt-6 w-full" arrow onClick={() => onApply(v, s)}>
          Apply
        </PrimaryButton>
      </div>
    </div>
  );
}

function Small({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-7 w-7 place-items-center rounded-[4px] border border-line2 text-xs text-mute transition hover:border-fg/50 hover:text-fg"
    >
      {children}
    </button>
  );
}
