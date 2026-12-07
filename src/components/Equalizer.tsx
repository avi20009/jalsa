/**
 * Neon equalizer bars. They can't hear the music (YouTube keeps the audio
 * locked away), but they bounce at the song's real tempo when it's known,
 * and get taller with the song's energy.
 */
export function Equalizer({
  bars = 48,
  bpm = 120,
  energy = 4,
  active = true,
  className = "",
  colors = ["#ff2e93", "#29e7ff"],
}: {
  bars?: number;
  bpm?: number;
  energy?: number;
  active?: boolean;
  className?: string;
  colors?: [string, string];
}) {
  const beat = 60 / Math.min(180, Math.max(70, bpm));
  const lift = 0.45 + (energy / 5) * 0.55;
  return (
    <div className={`flex items-end gap-[3px] ${className}`} aria-hidden>
      {Array.from({ length: bars }, (_, i) => {
        // Deterministic "random" per bar, so server and browser render the same thing.
        const r = ((i * 73 + 41) % 97) / 97;
        const r2 = ((i * 37 + 11) % 89) / 89;
        const center = 1 - Math.abs(i / (bars - 1) - 0.5) * 1.1;
        const h = Math.round((0.35 + 0.65 * center * (0.6 + 0.4 * r)) * lift * 100);
        const mult = r2 > 0.66 ? 2 : r2 > 0.33 ? 1 : 0.5;
        return (
          <span
            key={i}
            className="flex-1 origin-bottom rounded-t-sm"
            style={{
              height: `${h}%`,
              background: `linear-gradient(to top, ${colors[0]}, ${colors[1]})`,
              opacity: active ? 0.95 : 0.25,
              transform: active ? undefined : "scaleY(0.12)",
              animation: active ? `eq ${(beat * mult).toFixed(3)}s ease-in-out ${(-r * 2).toFixed(2)}s infinite` : "none",
            }}
          />
        );
      })}
    </div>
  );
}
