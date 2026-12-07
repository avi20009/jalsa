import { lyricGrid, snapToBar, tempoRelation } from "./beat";
import { type Peak, pickPeak } from "./peak";
import type { Cue, MixStyle, Vibe } from "./types";
import {
  loadYouTube,
  YT_ERRORS,
  YT_FATAL,
  YT_STATE,
  type YTNamespace,
  type YTPlayer,
} from "./youtube";

/**
 * JALSA deck engine v2 — phrase-landing transitions.
 *
 * Two YouTube players are Deck A and Deck B. For every handoff the engine makes a
 * plan from what it knows about both songs (sung-line timings, chorus, tempo):
 *
 *   1. Wait for a gap in the outgoing song's vocals near its exit point, so two
 *      singers never clash.
 *   2. Land the incoming song's hook exactly where the outgoing song's next line
 *      would have started — that is the phrase boundary, on the downbeat.
 *   3. Pre-roll: start the incoming song silently a couple of seconds early, at
 *      the right offset, so it is already playing when the blend begins. No gap.
 *   4. Blend length depends on the style and on tempo compatibility: long blends
 *      only when tempos match (otherwise beats clash), hard swaps for bangers.
 *
 * YouTube only reports playback position every few hundred milliseconds, so each
 * deck has a smoothed clock that extrapolates between reports.
 */

export type DeckId = "A" | "B";
type Status = "empty" | "loading" | "ready" | "armed" | "live";
type Role = "live" | "preload";
export type MixKind = "slam" | "blend" | "smooth" | "quick";

interface Deck {
  id: DeckId;
  el: HTMLElement;
  player: YTPlayer | null;
  status: Status;
  role: Role;
  cue: Cue | null;
  src: number;
  retried: boolean;
  nudged: boolean;
  full: boolean;
  extra: number;
  entry: number | null;
  peak: Peak | null;
  /** Playback speed (YouTube allows 5% steps; pitch is kept). */
  rate: number;
  timer: ReturnType<typeof setTimeout> | null;
  fails: string[];
  gain: number;
}

interface Clock {
  raw: number;
  wall: number;
  playing: boolean;
}

/** A planned handoff. All "AtOut" times are positions on the outgoing song. */
export interface MixPlan {
  key: string;
  kind: MixKind;
  /** Outgoing position where the blend starts. */
  startAtOut: number;
  /** Outgoing position where the incoming hook lands (incoming at full volume). */
  landAtOut: number;
  /** How long the outgoing keeps fading after the landing, seconds. */
  outTail: number;
  /** Incoming position at the moment the blend starts. */
  inStart: number;
  /** Incoming position of its hook. */
  inEntry: number;
  /** Whether the landing is on a known phrase boundary (from sung-line timings). */
  phrase: boolean;
  /** Whether both songs' bar grids were trusted and used for the landing. */
  bars: boolean;
  /** Tempo relationship between the two songs. */
  tempo: "match" | "close" | "far" | "unknown";
  /** Whether the incoming lands on a detected chorus. */
  chorus: boolean;
  /** Whether this plan was forced late (song loading slowly, or a skip). */
  late: boolean;
  /** Playback speed of the outgoing and incoming songs during the mix. */
  rOut: number;
  rIn: number;
}

export interface LiveInfo {
  cue: Cue;
  deck: DeckId;
  entry: number;
  full: boolean;
  extra: number;
  playing: boolean;
}

export interface EngineState {
  ready: boolean;
  started: boolean;
  finished: boolean;
  paused: boolean;
  fading: boolean;
  waiting: null | "loading" | "starting";
  live: LiveInfo | null;
  next: { cue: Cue; status: Status } | null;
  queue: Cue[];
  history: { cue: Cue; at: number }[];
}

export interface Position {
  t: number;
  dur: number;
  entry: number;
  cut: number;
  /** Outgoing position where the next blend starts (null when nothing is next). */
  mixAt: number | null;
  plan: Pick<MixPlan, "kind" | "phrase" | "chorus" | "landAtOut" | "startAtOut" | "bars" | "tempo"> | null;
}

export type EngineEvent =
  | { type: "live"; cue: Cue; deck: DeckId; kind: MixKind | "start" }
  | { type: "drop"; cue: Cue }
  | { type: "skip"; cue: Cue; at: number; sinceStart: number }
  | { type: "seek"; cue: Cue; from: number; to: number; sinceStart: number }
  | { type: "unavailable"; cue: Cue; reasons: string[] }
  | { type: "low-queue"; remaining: number }
  | { type: "finished" };

export interface EngineOptions {
  style: MixStyle;
  vibe: Vibe;
  /** iOS ignores volume changes: transitions become phrase-timed cuts via mute. */
  canFade: boolean;
  onState?: (s: EngineState) => void;
  onEvent?: (e: EngineEvent) => void;
  onLog?: (msg: string) => void;
}

/** Seconds the incoming song plays silently before the blend begins. */
const PREROLL = 2.5;

/**
 * A freshly started YouTube deck tends to land slightly behind where it was told
 * to be (measured -0.12 s, but it varies). A small head start, plus tight re-syncs
 * during the pre-roll, keeps landings within about a tenth of a second.
 */
const SYNC_BIAS = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Where a song's best part starts when nothing better is known. */
export function guessEntry(dur: number): number {
  if (!(dur > 0) || dur < 150) return 0;
  return Math.round(clamp(dur * 0.2, 20, 75));
}

export class DeckEngine {
  private yt: YTNamespace | null = null;
  private decks: Record<DeckId, Deck>;
  private clocks: Record<DeckId, Clock> = {
    A: { raw: 0, wall: 0, playing: false },
    B: { raw: 0, wall: 0, playing: false },
  };
  private opts: EngineOptions;
  private queue: Cue[] = [];
  private history: { cue: Cue; at: number }[] = [];
  private liveId: DeckId | null = null;
  private liveSince = 0;
  private master = 1;

  private ready = false;
  private started = false;
  private finished = false;
  private destroyed = false;
  private paused = false;
  private pauseAfterFade = false;
  private fading = false;
  private endingSet = false;
  private skipRequested = false;
  private needsRefresh = false;
  private lowQueueSent = false;

  private plan: MixPlan | null = null;
  private forcing = false;
  private armed = false;
  private armWall = 0;
  private corrections = 0;

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private fadeIn: DeckId | null = null;
  private fadeP = 1;
  private lastAudibleCheck = 0;
  private hides = 0;
  private onVisibility = () => {
    if (document.hidden) this.hides += 1;
  };

  constructor(hosts: Record<DeckId, HTMLElement>, opts: EngineOptions) {
    this.opts = opts;
    const make = (id: DeckId): Deck => ({
      id,
      el: hosts[id],
      player: null,
      status: "empty",
      role: "preload",
      cue: null,
      src: 0,
      retried: false,
      nudged: false,
      full: false,
      extra: 0,
      entry: null,
      peak: null,
      rate: 1,
      timer: null,
      fails: [],
      gain: 0,
    });
    this.decks = { A: make("A"), B: make("B") };
  }

  // ───────────── lifecycle ─────────────

  async init(): Promise<void> {
    this.yt = await loadYouTube();
    if (this.destroyed) return;
    await Promise.all([this.createPlayer(this.decks.A), this.createPlayer(this.decks.B)]);
    if (this.destroyed) return;
    this.ready = true;
    this.paint();
    document.addEventListener("visibilitychange", this.onVisibility);
    this.tickTimer = setInterval(() => this.tick(), 40);
    this.log("Both decks ready.");
    this.emit();
  }

  start(queue: Cue[]): void {
    if (this.destroyed || this.started) return;
    if (!this.ready) throw new Error("DeckEngine.start() before init()");
    this.started = true;
    this.queue = queue.filter((c) => c.yt.length > 0);
    const first = this.queue.shift();
    if (!first) return this.finish("Nothing to play.");
    this.liveId = "A";
    this.assign(this.decks.A, first);
    this.load(this.decks.A, "live");
    this.preload(this.decks.B);
  }

  destroy(): void {
    this.destroyed = true;
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    for (const d of Object.values(this.decks)) {
      this.clearTimer(d);
      try {
        d.player?.destroy();
      } catch {
        // already gone
      }
      d.player = null;
      d.el.innerHTML = "";
    }
  }

  // ───────────── public controls ─────────────

  setOptions(patch: Partial<Pick<EngineOptions, "style" | "vibe">>): void {
    Object.assign(this.opts, patch);
    if (patch.vibe) {
      const live = this.liveDeck();
      if (live) live.peak = null;
    }
    this.invalidatePlan();
  }

  setMaster(v: number): void {
    this.master = clamp(v, 0, 1);
    for (const d of Object.values(this.decks)) this.applyGain(d, d.gain);
  }

  /** Called from a tap when the browser blocked autoplay. */
  kick(): void {
    for (const d of Object.values(this.decks)) {
      if (d.player && d.status === "loading") d.player.playVideo();
    }
  }

  togglePause(): void {
    if (this.paused || this.pauseAfterFade) this.resume();
    else this.pause();
  }

  pause(): void {
    const live = this.liveDeck();
    if (!this.started || this.finished || this.paused || !live?.cue) return;
    if (this.fading) {
      this.pauseAfterFade = true;
      return this.emit();
    }
    if (live.status !== "live" || !live.player) return;
    this.disarm();
    live.player.pauseVideo();
    this.paused = true;
    this.emit();
  }

  resume(): void {
    this.pauseAfterFade = false;
    const live = this.liveDeck();
    if (!this.paused || !live?.player || !live.cue) return this.emit();
    this.paused = false;
    live.player.playVideo();
    this.invalidatePlan();
    this.emit();
  }

  skip(): void {
    const live = this.liveDeck();
    if (!this.started || this.finished || !live?.cue || this.fading) return;
    if (this.paused) this.resume();
    const t = this.now(live);
    this.event({ type: "skip", cue: live.cue, at: t, sinceStart: (performance.now() - this.liveSince) / 1000 });
    this.log(`Skip: ${live.cue.title}`);
    const other = this.otherDeck();
    if (!other || (other.status !== "ready" && other.status !== "armed")) {
      this.skipRequested = true;
      return this.emit();
    }
    this.skipRequested = false;
    const inEntry = other.entry ?? 0;
    const lead = this.opts.canFade ? 0.9 : 0.05;
    const plan: MixPlan = {
      key: "skip",
      kind: "quick",
      startAtOut: t + 0.05,
      landAtOut: t + 0.05 + Math.min(lead, inEntry) * live.rate,
      outTail: 0.25,
      inStart: Math.max(0, inEntry - lead),
      inEntry,
      phrase: false,
      bars: false,
      tempo: "unknown",
      chorus: !!other.cue?.chorus?.length,
      late: true,
      rOut: live.rate,
      rIn: 1,
    };
    this.disarm();
    this.plan = plan;
    this.arm(other, plan, t);
  }

  seek(to: number): void {
    const live = this.liveDeck();
    if (!live?.player || !live.cue || live.status !== "live" || this.fading) return;
    const dur = live.player.getDuration();
    const target = clamp(to, 0, dur > 0 ? dur - 3 : to);
    const from = this.now(live);
    const cut = this.cutPoint(live);
    if (Number.isFinite(cut) && target >= cut - 3) live.full = true;
    this.disarm();
    live.player.seekTo(target, true);
    // YouTube can leave the video paused after a seek, so ask it to keep playing.
    if (!this.paused) live.player.playVideo();
    this.setClock(live.id, target, this.clocks[live.id].playing);
    this.invalidatePlan();
    this.event({ type: "seek", cue: live.cue, from, to: target, sinceStart: (performance.now() - this.liveSince) / 1000 });
    this.emit();
  }

  playFull(): void {
    const live = this.liveDeck();
    if (!live?.cue || live.full) return;
    live.full = true;
    this.disarm();
    this.invalidatePlan();
    this.emit();
  }

  extend(seconds = 30): void {
    const live = this.liveDeck();
    if (!live?.cue || live.full) return;
    live.extra += seconds;
    this.disarm();
    this.invalidatePlan();
    this.emit();
  }

  /** Change where the current song's best part ends (null = play to the end). */
  setLiveCut(outS: number | null): void {
    const live = this.liveDeck();
    if (!live?.cue) return;
    live.cue = { ...live.cue, outS, vocals: live.cue.vocals };
    live.extra = 0;
    live.full = outS === null;
    this.disarm();
    this.invalidatePlan();
    this.emit();
  }

  setQueue(cues: Cue[]): void {
    this.queue = this.dedupe(cues);
    this.lowQueueSent = false;
    this.refreshPreload();
    this.emit();
  }

  append(cues: Cue[]): void {
    const known = new Set(this.queue.map((c) => c.id));
    const live = this.liveDeck()?.cue;
    if (live) known.add(live.id);
    const add = cues.filter((c) => c.yt.length > 0 && !known.has(c.id));
    if (!add.length) return;
    this.queue = [...this.queue, ...add];
    this.lowQueueSent = false;
    if (this.finished) {
      this.finished = false;
      this.endingSet = false;
    }
    this.emit();
  }

  playNext(cue: Cue): void {
    if (!cue.yt.length) return;
    this.queue = [cue, ...this.queue.filter((c) => c.id !== cue.id)];
    if (this.finished) {
      this.finished = false;
      this.endingSet = false;
    }
    this.refreshPreload();
    this.emit();
  }

  remove(id: string): void {
    this.queue = this.queue.filter((c) => c.id !== id);
    this.refreshPreload();
    this.emit();
  }

  move(from: number, to: number): void {
    if (from === to || from < 0 || from >= this.queue.length) return;
    const q = this.queue.slice();
    const [item] = q.splice(from, 1);
    q.splice(clamp(to, 0, q.length), 0, item);
    this.queue = q;
    this.refreshPreload();
    this.emit();
  }

  getState(): EngineState {
    const live = this.liveDeck();
    const other = this.otherDeck();
    return {
      ready: this.ready,
      started: this.started,
      finished: this.finished,
      paused: this.paused || this.pauseAfterFade,
      fading: this.fading,
      waiting: this.skipRequested ? "loading" : this.armed && !this.fading ? "starting" : null,
      live:
        live?.cue && (live.status === "live" || live.status === "loading")
          ? { cue: live.cue, deck: live.id, entry: live.entry ?? 0, full: live.full, extra: live.extra, playing: live.status === "live" }
          : null,
      next: other?.cue ? { cue: other.cue, status: other.status } : null,
      queue: this.queue.slice(),
      history: this.history.slice(),
    };
  }

  getPosition(): Position | null {
    const live = this.liveDeck();
    if (!live?.player || !live.cue || live.status !== "live") return null;
    const plan = this.plan;
    return {
      t: this.now(live),
      dur: live.player.getDuration(),
      entry: live.entry ?? 0,
      cut: this.cutPoint(live),
      mixAt: plan ? plan.startAtOut : null,
      plan: plan
        ? {
            kind: plan.kind,
            phrase: plan.phrase,
            chorus: plan.chorus,
            landAtOut: plan.landAtOut,
            startAtOut: plan.startAtOut,
            bars: plan.bars,
            tempo: plan.tempo,
          }
        : null,
    };
  }

  /** Crossfader position for the UI: 0 = fully Deck A, 1 = fully Deck B. */
  getMix(): number {
    if (this.fading && this.fadeIn) return this.fadeIn === "B" ? this.fadeP : 1 - this.fadeP;
    return this.liveId === "B" ? 1 : 0;
  }

  // ───────────── the planner ─────────────

  /**
   * Work out the next handoff. Called continuously; recomputed only when its
   * inputs change (song, cut point, incoming entry, style).
   */
  private ensurePlan(live: Deck, other: Deck, t: number): MixPlan | null {
    if (!live.cue || !other.cue || other.entry == null) return null;
    const cut = this.cutPoint(live);
    const key = `${live.cue.id}|${other.cue.id}|${cut.toFixed(2)}|${other.entry.toFixed(2)}|${this.opts.style}|${this.opts.vibe}`;
    if (this.plan && this.plan.key === key) return this.plan;
    if (this.plan && this.armed) return this.plan;

    const out = live.cue;
    const inc = other.cue;
    const dur = live.player?.getDuration() ?? 0;
    const end = dur > 0 ? dur - 0.6 : cut + 30;
    const style = this.opts.style;
    const rOut = live.rate;
    const outBpm = out.bpm ? out.bpm * rOut : undefined;
    // Like a DJ's pitch fader: nudge the incoming by one 5% step if that makes the
    // tempos match (YouTube keeps the pitch). Only when it really helps.
    let rIn = 1;
    let { rel, diff } = tempoRelation(outBpm, inc.bpm);
    if (this.opts.canFade && style !== "cuts" && outBpm && inc.bpm && rel !== "match") {
      for (const r of [0.95, 1.05]) {
        const t2 = tempoRelation(outBpm, inc.bpm * r);
        if (t2.rel === "match" && t2.diff < diff) {
          rIn = r;
          rel = t2.rel;
          diff = t2.diff;
        }
      }
    }
    const jump = Math.abs(inc.energy - out.energy);
    const beat = outBpm ? 60 / outBpm : 0.5;

    // Timings only hold on the upload they were measured on.
    const outVocals = live.src === 0 ? (out.vocals ?? []) : [];
    const incVocals = other.src === 0 ? (inc.vocals ?? []) : [];
    const outGrid = lyricGrid(outVocals.map((v) => v[0]), out.bpm);
    const incGrid = lyricGrid(incVocals.map((v) => v[0]), inc.bpm);

    // 1. What kind of mix, and how long. Long blends only when the tempos match —
    //    two beats at different speeds fighting for eight seconds is a trainwreck.
    let kind: MixKind;
    let F: number;
    if (!this.opts.canFade || style === "cuts") {
      kind = "slam";
      F = 0.12;
    } else if (rel === "match" || (style === "smooth" && rel === "close")) {
      kind = "smooth";
      F = clamp(beat * (style === "smooth" ? 16 : 8), 3.2, 9);
    } else {
      kind = "blend";
      F = rel === "close" ? clamp(beat * 4, 1.8, 2.8) : 1.9;
      if (jump >= 2) F = 1.4;
    }
    // Slow songs and slow vibes get longer, gentler blends.
    const slowPair = out.energy <= 2 && inc.energy <= 2;
    if (kind !== "slam" && (this.opts.vibe === "winddown" || this.opts.vibe === "slow" || slowPair)) F *= 1.3;

    // 2. The landing: where the outgoing starts its next phrase after the exit point.
    let landAtOut: number;
    let phrase = false;
    if (outVocals.length && !live.full) {
      let li = -1;
      for (let i = 0; i < outVocals.length; i++) if (outVocals[i][1] <= cut + 1.5) li = i;
      const lineEnd = li >= 0 ? outVocals[li][1] : cut;
      const nextStart = li + 1 < outVocals.length ? outVocals[li + 1][0] : end;
      if (nextStart - lineEnd <= 8) {
        landAtOut = nextStart;
        phrase = li + 1 < outVocals.length;
      } else {
        // A long instrumental break: land part-way into it.
        landAtOut = lineEnd + Math.min(4, (nextStart - lineEnd) / 2);
      }
    } else {
      landAtOut = Math.min(cut, end);
    }
    // Snap both sides onto their bar lines, so the phrases meet on the downbeat.
    landAtOut = Math.min(end - 0.3, snapToBar(landAtOut, outGrid));
    const inEntry = snapToBar(other.entry, incGrid);
    const bars = !!outGrid && outGrid.R >= 0.4 && !!incGrid && incGrid.R >= 0.4;

    // 3. The crossfade window: three quarters before the landing, one quarter after,
    //    so the incoming is nearly full when its phrase hits and the outgoing trails off.
    //    `before`/`after` are real seconds; song positions move at each song's speed.
    let before = kind === "slam" ? 0.12 : F * 0.75;
    const after = kind === "slam" ? 0 : F * 0.25;
    if (inEntry < before * rIn) before = Math.max(0.12, inEntry / rIn);
    let startAtOut = landAtOut - before * rOut;
    const inStart = Math.max(0, inEntry - before * rIn);

    // 4. Too late for this plan? (slow loading, a seek past it) — go soon instead.
    let late = false;
    const preroll = Math.min(PREROLL, inStart / rIn);
    const armBy = startAtOut - preroll * rOut;
    if (armBy < t + 0.15) {
      late = true;
      const shift = t + (preroll + 0.3) * rOut - startAtOut;
      startAtOut += shift;
      landAtOut += shift;
      phrase = false;
    }

    this.plan = {
      key,
      kind,
      startAtOut,
      landAtOut,
      outTail: after,
      inStart,
      inEntry,
      phrase,
      bars: bars && !late,
      tempo: rel,
      chorus: !!inc.chorus?.some(([s]) => s >= inEntry - 3 && s - inEntry < 25),
      late,
      rOut,
      rIn,
    };
    this.log(
      `Plan ${out.title} (${out.bpm?.toFixed(0) ?? "?"}) → ${inc.title} (${inc.bpm?.toFixed(0) ?? "?"}): ${kind} ${(before + after).toFixed(1)}s, ` +
        `tempo ${rel}${rIn !== 1 ? ` (incoming at ${rIn}x)` : ""}, land ${landAtOut.toFixed(2)}s${phrase ? " phrase" : ""}${bars ? " bars" : ""}${late ? " [late]" : ""}`,
    );
    return this.plan;
  }

  private invalidatePlan(): void {
    if (!this.armed) this.plan = null;
  }

  // ───────────── the loop ─────────────

  private tick(): void {
    if (this.destroyed) return;
    const nowWall = performance.now();
    if (nowWall - this.lastAudibleCheck > 500) {
      this.lastAudibleCheck = nowWall;
      this.keepAudible();
    }
    if (!this.started || this.finished || this.paused || this.endingSet || this.fading) return;
    const live = this.liveDeck();
    if (!live?.player || !live.cue || live.status !== "live") {
      // The live deck died: hand over as soon as the other one can play.
      const other = this.otherDeck();
      if (live && live.status === "empty" && !this.forcing && other && (other.status === "ready" || other.status === "armed")) {
        this.skipRequested = false;
        this.forceIncoming(other);
      }
      return;
    }
    const t = this.now(live);
    const other = this.otherDeck()!;

    if (this.queue.length < 3 && !this.lowQueueSent) {
      this.lowQueueSent = true;
      this.event({ type: "low-queue", remaining: this.queue.length });
    }

    if (other.status === "empty") {
      if (this.queue.length > 0) return this.preload(other);
      const cut = this.cutPoint(live);
      if (t >= cut) this.endSetWithFade(live);
      return;
    }

    if (this.skipRequested && (other.status === "ready" || other.status === "armed")) {
      this.skipRequested = false;
      this.skip();
      return;
    }

    if (other.status !== "ready" && other.status !== "armed") return;

    const plan = this.ensurePlan(live, other, t);
    if (!plan) return;

    if (!this.armed) {
      const armAt = plan.startAtOut - Math.min(PREROLL, plan.inStart / plan.rIn) * plan.rOut;
      if (t >= armAt) this.arm(other, plan, t);
      return;
    }

    // Armed: keep the incoming on schedule, then blend.
    const incPlaying = this.clocks[other.id].playing;
    if (incPlaying && (plan.startAtOut - t) / plan.rOut > 0.5 && this.corrections < 3) {
      const expected = plan.inStart - ((plan.startAtOut - t) / plan.rOut) * plan.rIn + SYNC_BIAS * plan.rIn;
      const drift = this.now(other) - expected;
      if (Math.abs(drift) > 0.1 && expected >= 0) {
        this.corrections += 1;
        other.player?.seekTo(expected + 0.12, true);
        other.player?.playVideo();
        this.setClock(other.id, expected + 0.12, true);
        this.log(`Re-synced deck ${other.id} by ${drift.toFixed(2)}s`);
      }
    }
    if (t >= plan.startAtOut) {
      if (incPlaying) return this.beginBlend(other, plan);
      // The incoming still hasn't started. Give it time, then nudge, then give up.
      const waited = (performance.now() - this.armWall) / 1000;
      if (waited > PREROLL + 3 && !other.nudged) {
        other.nudged = true;
        other.player?.playVideo();
        this.log(`Deck ${other.id} slow to start; nudging.`);
      } else if (waited > PREROLL + 8) {
        this.log(`Deck ${other.id} never started.`);
        this.disarm();
        this.retryOrNext(other, "start", false);
      }
    }
  }

  private arm(deck: Deck, plan: MixPlan, t: number): void {
    const p = deck.player;
    if (!p) return;
    const lead = (plan.startAtOut - t) / plan.rOut;
    const target = Math.max(0, plan.inStart - lead * plan.rIn + SYNC_BIAS * plan.rIn);
    this.clearTimer(deck);
    deck.status = "armed";
    this.armed = true;
    this.armWall = performance.now();
    this.corrections = 0;
    deck.nudged = false;
    p.seekTo(target, true);
    this.setClock(deck.id, target, false);
    if (this.opts.canFade) p.unMute();
    else p.mute();
    // Unmuting at volume 0 makes YouTube jump to 5%, so set 0 after unmuting.
    this.applyGain(deck, 0);
    this.setRate(deck, plan.rIn);
    p.playVideo();
    this.log(`Armed deck ${deck.id}: ${deck.cue?.title} from ${target.toFixed(1)}s, blend in ${lead.toFixed(1)}s`);
    this.emit();
  }

  private disarm(): void {
    this.forcing = false;
    if (!this.armed) return;
    const other = this.otherDeck();
    this.armed = false;
    this.plan = null;
    if (other && other.status === "armed" && other.cue) {
      other.player?.pauseVideo();
      other.player?.mute();
      this.setRate(other, 1);
      this.applyGain(other, 0);
      const entry = other.entry ?? 0;
      other.player?.seekTo(entry, true);
      this.setClock(other.id, entry, false);
      other.status = "ready";
    }
  }

  /** Hand over immediately (live deck failed or ended with nothing planned). */
  private forceIncoming(deck: Deck): void {
    if (this.forcing) return;
    this.forcing = true;
    const inEntry = deck.entry ?? 0;
    const plan: MixPlan = {
      key: "force",
      kind: "quick",
      startAtOut: 0,
      landAtOut: 0.6,
      outTail: 0,
      inStart: Math.max(0, inEntry - 0.6),
      inEntry,
      phrase: false,
      bars: false,
      tempo: "unknown",
      chorus: false,
      late: true,
      rOut: 1,
      rIn: 1,
    };
    this.plan = plan;
    if (deck.status !== "armed") this.arm(deck, plan, 0);
    const wait = () => {
      if (this.destroyed || this.fading) return;
      if (this.clocks[deck.id].playing) this.beginBlend(deck, plan);
      else setTimeout(wait, 60);
    };
    wait();
  }

  private beginBlend(incoming: Deck, plan: MixPlan): void {
    this.clearTimer(incoming);
    const out = this.liveDeck();
    const outgoing = out && out !== incoming && out.status === "live" ? out : null;
    const cue = incoming.cue!;
    const idx = this.queue.findIndex((c) => c.id === cue.id);
    if (idx >= 0) this.queue.splice(idx, 1);

    this.armed = false;
    this.forcing = false;
    this.skipRequested = false;
    incoming.status = "live";
    incoming.role = "live";
    this.liveId = incoming.id;
    this.liveSince = performance.now();
    this.history.push({ cue, at: Date.now() });
    this.event({ type: "live", cue, deck: incoming.id, kind: plan.kind });

    const dIn = Math.max(0.08, (plan.landAtOut - plan.startAtOut) / plan.rOut);
    const dOut = dIn + plan.outTail;
    this.log(`Blending into ${cue.title} (${plan.kind}, ${dIn.toFixed(2)}s up, ${dOut.toFixed(2)}s down)`);

    this.fading = true;
    this.fadeIn = outgoing ? incoming.id : null;
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const w0 = performance.now();
    let dropped = false;
    const slam = plan.kind === "slam";
    // Equal-power crossfade across the whole window: total loudness stays even while
    // the songs swap places. The landing sits three quarters of the way through, so
    // the incoming is nearly full when its phrase hits and the outgoing trails off.
    const step = () => {
      const e = (performance.now() - w0) / 1000;
      const pIn = clamp(e / dIn, 0, 1);
      const pOut = clamp(e / dOut, 0, 1);
      this.fadeP = pOut;
      if (this.opts.canFade) {
        if (slam) {
          this.applyGain(incoming, pIn >= 1 ? 1 : 0);
          if (outgoing) this.applyGain(outgoing, pIn >= 1 ? 0 : 1);
        } else {
          this.applyGain(incoming, Math.sin((pOut * Math.PI) / 2));
          if (outgoing) this.applyGain(outgoing, Math.cos((pOut * Math.PI) / 2));
        }
      } else if (pIn >= 1) {
        incoming.player?.unMute();
        this.applyGain(incoming, 1);
        outgoing?.player?.mute();
      }
      if (!dropped && pIn >= 1) {
        dropped = true;
        this.event({ type: "drop", cue });
      }
      this.paint(incoming.id, outgoing?.id ?? null, pIn);
      if (pIn >= 1 && pOut >= 1) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        this.endFade(outgoing);
      }
    };
    step();
    this.fadeTimer = setInterval(step, 16);
    this.emit();
  }

  private endFade(outgoing: Deck | null): void {
    this.fading = false;
    this.fadeIn = null;
    this.plan = null;
    const live = this.liveDeck();
    if (live) {
      live.player?.unMute();
      this.applyGain(live, 1);
    }
    if (outgoing) {
      outgoing.player?.pauseVideo();
      outgoing.player?.mute();
      outgoing.status = "empty";
      outgoing.cue = null;
      this.clocks[outgoing.id].playing = false;
    }
    this.paint();
    if (this.pauseAfterFade) {
      this.pauseAfterFade = false;
      queueMicrotask(() => this.pause());
    }
    this.needsRefresh = false;
    const spare = this.otherDeck();
    if (spare && (spare.status === "empty" || spare.cue?.id !== this.queue[0]?.id)) {
      this.clearTimer(spare);
      this.preload(spare);
    }
    this.emit();
  }

  private endSetWithFade(deck: Deck): void {
    this.endingSet = true;
    this.fading = true;
    const w0 = performance.now();
    const ms = this.opts.canFade ? 3500 : 0;
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const step = () => {
      const p = ms ? clamp((performance.now() - w0) / ms, 0, 1) : 1;
      this.applyGain(deck, Math.cos((p * Math.PI) / 2));
      if (p >= 1) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        this.fading = false;
        deck.player?.pauseVideo();
        this.endingSet = false;
        this.finish("That was the set.");
      }
    };
    step();
    if (ms) this.fadeTimer = setInterval(step, 30);
  }

  private finish(msg: string): void {
    if (this.finished) return;
    this.finished = true;
    this.log(msg);
    this.event({ type: "finished" });
    this.emit();
  }

  // ───────────── players ─────────────

  private createPlayer(deck: Deck): Promise<void> {
    return new Promise((resolve, reject) => {
      const mount = document.createElement("div");
      deck.el.innerHTML = "";
      deck.el.appendChild(mount);
      const timeout = setTimeout(() => reject(new Error(`Deck ${deck.id} didn't start.`)), 15000);
      deck.player = new this.yt!.Player(mount, {
        width: "100%",
        height: "100%",
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          cc_load_policy: 0,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            clearTimeout(timeout);
            resolve();
          },
          onStateChange: (e) => this.onStateChange(deck, e.data),
          onError: (e) => this.onError(deck, e.data),
        },
      });
    });
  }

  private onStateChange(deck: Deck, state: number): void {
    if (this.destroyed || !deck.player) return;
    const c = this.clocks[deck.id];
    c.raw = deck.player.getCurrentTime();
    c.wall = performance.now();
    c.playing = state === YT_STATE.PLAYING;
    if (state === YT_STATE.PLAYING) {
      try {
        deck.player.unloadModule?.("captions");
      } catch {
        // captions module not loaded
      }
    }
    if (!deck.cue) return;

    if (state === YT_STATE.PLAYING) {
      if (deck.status === "loading" && deck.role === "preload") {
        this.clearTimer(deck);
        deck.player.pauseVideo();
        const entry = this.resolveEntry(deck);
        deck.player.seekTo(entry, true);
        this.setClock(deck.id, entry, false);
        deck.status = "ready";
        this.log(`Deck ${deck.id} cued: ${deck.cue.title} @ ${fmt(entry)}`);
        this.emit();
        return;
      }
      if (deck.status === "loading" && deck.role === "live") {
        this.clearTimer(deck);
        const entry = this.resolveEntry(deck);
        if (Math.abs(deck.player.getCurrentTime() - entry) > 1.5) {
          deck.player.seekTo(entry, true);
          this.setClock(deck.id, entry, true);
        }
        deck.status = "live";
        this.liveSince = performance.now();
        this.history.push({ cue: deck.cue, at: Date.now() });
        this.event({ type: "live", cue: deck.cue, deck: deck.id, kind: "start" });
        deck.player.unMute();
        this.fadeInFirst(deck);
        this.emit();
      }
      return;
    }

    if (state === YT_STATE.ENDED && deck.id === this.liveId && deck.status === "live" && !this.fading) {
      this.log(`${deck.cue.title} ended before a mix.`);
      const other = this.otherDeck();
      deck.status = "empty";
      if (other && (other.status === "ready" || other.status === "armed")) this.forceIncoming(other);
      else if (!this.queue.length) this.finish("That was the set.");
      else this.skipRequested = true;
    }
  }

  private fadeInFirst(deck: Deck): void {
    this.fading = true;
    const w0 = performance.now();
    const ms = this.opts.canFade ? 1400 : 0;
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const step = () => {
      const p = ms ? clamp((performance.now() - w0) / ms, 0, 1) : 1;
      this.applyGain(deck, Math.sin((p * Math.PI) / 2));
      this.paint(deck.id, null, p);
      if (p >= 1) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        this.endFade(null);
      }
    };
    step();
    if (ms) this.fadeTimer = setInterval(step, 30);
  }

  private onError(deck: Deck, code: number): void {
    if (this.destroyed || !deck.cue) return;
    this.log(`Deck ${deck.id} error ${code} (${YT_ERRORS[code] ?? "unknown"}) on ${deck.cue.title} [${deck.cue.yt[deck.src]}]`);
    const fatal = YT_FATAL.has(code);
    const why = `e${code}`;
    if (deck.status === "armed") {
      this.disarm();
      return this.retryOrNext(deck, why, fatal);
    }
    if (deck.status === "loading" || deck.status === "ready") return this.retryOrNext(deck, why, fatal);
    if (deck.id === this.liveId && deck.status === "live") {
      deck.status = "empty";
      const other = this.otherDeck();
      if (other && (other.status === "ready" || other.status === "armed")) this.forceIncoming(other);
      else this.skipRequested = true;
    }
  }

  private assign(deck: Deck, cue: Cue): void {
    deck.cue = cue;
    deck.src = 0;
    deck.retried = false;
    deck.nudged = false;
    deck.full = !!cue.full;
    deck.extra = 0;
    deck.entry = null;
    deck.peak = null;
    deck.fails = [];
  }

  private load(deck: Deck, role: Role): void {
    const cue = deck.cue!;
    const player = deck.player!;
    const videoId = cue.yt[deck.src];
    this.clearTimer(deck);
    deck.status = "loading";
    deck.role = role;
    player.mute();
    this.applyGain(deck, 0);
    // Timings belong to yt[0]; a fallback upload may be offset, so guess for those.
    const known = cue.full ? 0 : deck.src === 0 && cue.dur ? pickPeak(cue, this.opts.vibe).inS : undefined;
    player.loadVideoById(known != null ? { videoId, startSeconds: known } : { videoId });
    this.setRate(deck, 1, true);
    this.arm2(deck, 15000, () => {
      this.log(`Deck ${deck.id} timed out loading ${cue.title}`);
      this.retryOrNext(deck, "timeout", false);
    });
    this.emit();
  }

  private retryOrNext(deck: Deck, why: string, fatal: boolean): void {
    this.clearTimer(deck);
    const cue = deck.cue;
    if (!cue) return;
    deck.fails.push(why);
    if (!fatal && !deck.retried) {
      deck.retried = true;
      return this.load(deck, deck.role);
    }
    deck.src += 1;
    deck.retried = false;
    deck.entry = null;
    deck.peak = null;
    if (deck.src < cue.yt.length) {
      this.log(`Deck ${deck.id} trying upload ${deck.src + 1}/${cue.yt.length} for ${cue.title}`);
      return this.load(deck, deck.role);
    }
    this.log(`No working video for ${cue.title}; skipping it.`);
    this.event({ type: "unavailable", cue, reasons: deck.fails.slice() });
    deck.player?.pauseVideo();
    deck.player?.mute();
    if (deck.role === "live") {
      deck.status = "empty";
      deck.cue = null;
      this.emit();
      return;
    }
    this.queue = this.queue.filter((c) => c.id !== cue.id);
    this.preload(deck);
  }

  private preload(deck: Deck): void {
    const cue = this.queue[0];
    if (!cue) {
      deck.status = "empty";
      deck.cue = null;
      this.paint();
      return this.emit();
    }
    this.assign(deck, cue);
    this.load(deck, "preload");
  }

  private refreshPreload(): void {
    if (!this.started || this.finished) return;
    if (this.fading) {
      this.needsRefresh = true;
      return;
    }
    const other = this.otherDeck();
    if (!other) return;
    if ((this.queue[0]?.id ?? null) === (other.cue?.id ?? null)) return;
    this.disarm();
    this.plan = null;
    this.clearTimer(other);
    other.player?.pauseVideo();
    other.player?.mute();
    this.preload(other);
  }

  // ───────────── timing helpers ─────────────

  /** The part of the song to play (the smart peak), worked out once the real length is known. */
  private peakOf(deck: Deck): Peak {
    if (deck.peak) return deck.peak;
    const cue = deck.cue!;
    const dur = deck.player?.getDuration() ?? 0;
    // A fallback upload has different timings, so only its length can be trusted.
    const input = deck.src === 0 ? cue : { ...cue, vocals: undefined, chorus: undefined, inS: undefined, outS: undefined, src: undefined };
    const peak = pickPeak(input, this.opts.vibe, dur > 0 ? dur : undefined);
    if (dur > 0) deck.peak = peak;
    return peak;
  }

  private resolveEntry(deck: Deck): number {
    if (deck.entry != null) return deck.entry;
    const cue = deck.cue!;
    const dur = deck.player?.getDuration() ?? 0;
    let entry = cue.full ? 0 : this.peakOf(deck).inS;
    if (dur > 0) entry = clamp(entry, 0, Math.max(0, dur - 20));
    deck.entry = entry;
    return entry;
  }

  private cutPoint(deck: Deck): number {
    const dur = deck.player?.getDuration() ?? 0;
    const end = dur > 0 ? dur - 1.2 : Infinity;
    if (deck.full) return end;
    return Math.min(this.peakOf(deck).outS + deck.extra, end);
  }

  /** Smoothed playback position: YouTube reports time coarsely, so extrapolate. */
  private now(deck: Deck): number {
    const p = deck.player;
    if (!p) return 0;
    const c = this.clocks[deck.id];
    const raw = p.getCurrentTime();
    const wall = performance.now();
    if (Math.abs(raw - c.raw) > 0.001) {
      c.raw = raw;
      c.wall = wall;
    }
    if (!c.playing) return c.raw;
    return c.raw + Math.min(1, (wall - c.wall) / 1000) * deck.rate;
  }

  private setRate(deck: Deck, r: number, force = false): void {
    if (!force && deck.rate === r) return;
    deck.rate = r;
    try {
      deck.player?.setPlaybackRate(r);
    } catch {
      // player not ready
    }
    const c = this.clocks[deck.id];
    c.raw = deck.player?.getCurrentTime() ?? c.raw;
    c.wall = performance.now();
  }

  private setClock(id: DeckId, t: number, playing: boolean): void {
    this.clocks[id] = { raw: t, wall: performance.now(), playing };
  }

  private keepAudible(): void {
    if (this.finished || this.paused || this.endingSet || this.fading) return;
    const live = this.liveDeck();
    const p = live?.player;
    if (!live || !p || live.status !== "live" || typeof p.getVolume !== "function") return;
    const want = Math.round(100 * this.master);
    if (p.isMuted() || Math.abs(p.getVolume() - want) > 1) {
      p.unMute();
      p.setVolume(want);
      live.gain = 1;
    }
  }

  private applyGain(deck: Deck, gain: number): void {
    deck.gain = clamp(gain, 0, 1);
    deck.player?.setVolume(Math.round(100 * deck.gain * this.master));
  }

  /** Show the live deck in the mini monitor; cross-dissolve during blends. */
  private paint(inId: DeckId | null = null, outId: DeckId | null = null, p = 1): void {
    const blending = this.fading && (inId || outId);
    for (const d of Object.values(this.decks)) {
      let o: number;
      if (blending) o = d.id === inId ? p : d.id === outId ? 1 - p : 0;
      else o = d.id === this.liveId && d.status === "live" ? 1 : 0;
      d.el.style.opacity = o.toFixed(3);
      d.el.style.zIndex = d.id === (inId ?? this.liveId) ? "2" : "1";
    }
  }

  private arm2(deck: Deck, ms: number, fn: () => void): void {
    this.clearTimer(deck);
    const hidesAtArm = this.hides;
    deck.timer = setTimeout(() => {
      deck.timer = null;
      if (this.destroyed) return;
      if (document.hidden || this.hides !== hidesAtArm) return this.arm2(deck, ms, fn);
      fn();
    }, ms);
  }

  private clearTimer(deck: Deck): void {
    if (deck.timer) clearTimeout(deck.timer);
    deck.timer = null;
  }

  private dedupe(cues: Cue[]): Cue[] {
    const seen = new Set<string>();
    const live = this.liveDeck()?.cue?.id;
    return cues.filter((c) => {
      if (!c.yt.length || seen.has(c.id) || c.id === live) return false;
      seen.add(c.id);
      return true;
    });
  }

  private liveDeck(): Deck | null {
    return this.liveId ? this.decks[this.liveId] : null;
  }

  private otherDeck(): Deck | null {
    if (!this.liveId) return this.decks.B;
    return this.decks[this.liveId === "A" ? "B" : "A"];
  }

  private emit(): void {
    if (!this.destroyed) this.opts.onState?.(this.getState());
  }

  private event(e: EngineEvent): void {
    if (!this.destroyed) this.opts.onEvent?.(e);
  }

  private log(msg: string): void {
    if (!this.destroyed) this.opts.onLog?.(msg);
  }
}
