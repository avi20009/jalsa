export type LanguageId =
  | "hindi"
  | "punjabi"
  | "english"
  | "south"
  | "desi"
  | "gujarati";

export type Vibe = "warmup" | "peak" | "winddown" | "bangers" | "slow";
export type Crowd = "small" | "medium" | "large";
export type MixStyle = "smooth" | "club" | "cuts";

/** One song in the catalog. Best-part times are optional; the engine works them out when missing. */
export interface Song {
  id: string;
  title: string;
  artist: string;
  lang: LanguageId;
  moods: string[];
  /** 1 = chill, 5 = full banger */
  energy: 1 | 2 | 3 | 4 | 5;
  year?: number;
  /** YouTube video ids, best first. Filled by the resolver. */
  yt?: string[];
  /** Duration in seconds, when known. */
  dur?: number;
  /** Best part start, seconds. */
  inS?: number;
  /** Best part end, seconds. null = play to the end. */
  outS?: number | null;
  /** Added by the user from search or a pasted link. */
  custom?: boolean;
  /** Tempo, when known (from analysis). */
  bpm?: number;
  /** When each sung line starts and ends, in seconds, on the yt[0] timeline. No lyric text. */
  vocals?: [number, number][];
  /** Detected chorus spans, in seconds, on the yt[0] timeline. */
  chorus?: [number, number][];
  /** Where the timing data came from. */
  src?: "lrclib" | "heuristic" | "manual";
}

/**
 * One entry in src/data/analysis.json, written by `npm run enrich`.
 * All times are seconds on the timeline of yt[0], which is chosen so its duration
 * matches the timed-lyrics source (usually the official audio upload).
 */
export interface Analysis {
  yt: string[];
  dur: number;
  inS?: number;
  outS?: number;
  bpm?: number;
  gain?: number;
  vocals?: [number, number][];
  chorus?: [number, number][];
  src: "lrclib" | "heuristic";
}

/** A song that is ready to play: it has at least one YouTube id. */
export interface Cue extends Song {
  yt: string[];
  full?: boolean;
}

export interface SetAnswers {
  langs: LanguageId[];
  moods: string[];
  vibe: Vibe;
  crowd: Crowd;
  /** null = endless */
  minutes: number | null;
  style: MixStyle;
}

export interface SavedSet {
  id: string;
  name: string;
  createdAt: string;
  answers: SetAnswers;
  songIds: string[];
  custom: Song[];
}
