import type { Crowd, LanguageId, MixStyle, Vibe } from "./types";

export interface LanguageDef {
  id: LanguageId;
  label: string;
  color: string;
  moods: { id: string; label: string }[];
}

export const LANGUAGES: LanguageDef[] = [
  {
    id: "hindi",
    label: "Bollywood",
    color: "#ff2e93",
    moods: [
      { id: "dance", label: "Dance floor" },
      { id: "retro", label: "Retro" },
      { id: "romantic", label: "Romantic" },
      { id: "sufi", label: "Sufi" },
      { id: "hiphop", label: "Desi hip-hop" },
    ],
  },
  {
    id: "punjabi",
    label: "Punjabi",
    color: "#ffd23f",
    moods: [
      { id: "party", label: "Party" },
      { id: "bhangra", label: "Bhangra" },
      { id: "chill", label: "Chill" },
      { id: "gym", label: "Gym" },
    ],
  },
  {
    id: "english",
    label: "English",
    color: "#29e7ff",
    moods: [
      { id: "pop", label: "Pop" },
      { id: "hiphop", label: "Hip-hop" },
      { id: "edm", label: "EDM" },
      { id: "throwback", label: "Throwback" },
    ],
  },
  {
    id: "south",
    label: "Tamil / Telugu",
    color: "#7cff6b",
    moods: [
      { id: "kuthu", label: "Kuthu" },
      { id: "mass", label: "Mass" },
      { id: "melody", label: "Melody" },
    ],
  },
  {
    id: "desi",
    label: "Haryanvi / Bhojpuri",
    color: "#ff8a3d",
    moods: [{ id: "desi", label: "Desi beats" }],
  },
  {
    id: "gujarati",
    label: "Garba / Gujarati",
    color: "#b46bff",
    moods: [{ id: "garba", label: "Garba & Dandiya" }],
  },
];

export const LANG_BY_ID = Object.fromEntries(LANGUAGES.map((l) => [l.id, l])) as Record<LanguageId, LanguageDef>;

export const VIBES: { id: Vibe; label: string; hint: string }[] = [
  { id: "warmup", label: "Slow → Hype", hint: "Starts chill. Every song a little bigger than the last." },
  { id: "winddown", label: "Hype → Slow", hint: "Starts big. Every song a little calmer than the last." },
  { id: "bangers", label: "Only bangers", hint: "High energy from the first song to the last." },
  { id: "slow", label: "Only slow songs", hint: "Romantic and chill, all the way through." },
  { id: "peak", label: "Party waves", hint: "Big songs that rise and dip, so the floor never gets tired." },
];

export const CROWDS: { id: Crowd; label: string; hint: string }[] = [
  { id: "small", label: "4–8", hint: "Music you can talk over" },
  { id: "medium", label: "10–25", hint: "A proper party" },
  { id: "large", label: "25+", hint: "Full dance floor" },
];

export const LENGTHS: { minutes: number | null; label: string }[] = [
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
  { minutes: null, label: "All night" },
];

export const STYLES: { id: MixStyle; label: string; hint: string }[] = [
  { id: "club", label: "Club", hint: "Tight 2-second mixes on the beat" },
  { id: "cuts", label: "Hype cuts", hint: "Hard drops straight into the hook" },
  { id: "smooth", label: "Smooth", hint: "Long blends when tempos match" },
];

export const MIX_LABEL: Record<string, string> = {
  slam: "Drop swap",
  blend: "Club blend",
  smooth: "Smooth blend",
  quick: "Quick mix",
  start: "Kick-off",
};
