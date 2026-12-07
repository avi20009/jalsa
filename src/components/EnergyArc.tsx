import { LANG_BY_ID } from "@/lib/languages";
import { energyTarget, intensity } from "@/lib/setBuilder";
import { bpmFor } from "@/lib/store";
import type { Crowd, Song, Vibe } from "@/lib/types";

/** The night's energy plan, with a dot per song (colored by language). */
export function EnergyArc({
  vibe,
  crowd,
  songs = [],
  current,
  height = 150,
  compact = false,
  className = "",
}: {
  vibe: Vibe;
  crowd: Crowd;
  songs?: Pick<Song, "id" | "energy" | "lang" | "title" | "moods" | "bpm">[];
  current?: number;
  height?: number;
  compact?: boolean;
  className?: string;
}) {
  const W = 1000;
  const H = 200;
  const pad = compact ? 10 : 22;
  const x = (p: number) => pad + p * (W - pad * 2);
  // Intensity runs from about 0.8 (slowest) to 5.6 (hardest banger).
  const y = (e: number) => H - pad - ((Math.min(5.6, Math.max(0.8, e)) - 0.8) / 4.8) * (H - pad * 2);
  const pts = Array.from({ length: 81 }, (_, i) => [x(i / 80), y(energyTarget(vibe, i / 80, crowd))] as const);
  const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = `${line} L${x(1)},${H} L${x(0)},${H} Z`;
  const n = songs.length;
  const id = `arc-${vibe}-${crowd}-${compact ? "c" : "f"}`;
  const pos = (i: number) => (n <= 1 ? 0.5 : i / (n - 1));

  return (
    <div className={`relative w-full ${className}`} style={{ height }} aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ff2e93" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ff2e93" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${id}-line`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#29e7ff" />
            <stop offset="1" stopColor="#ff2e93" />
          </linearGradient>
        </defs>
        {!compact &&
          [1, 2, 3, 4, 5, 5.6].map((e) => (
            <line key={e} x1={pad} x2={W - pad} y1={y(e)} y2={y(e)} stroke="rgb(255 255 255 / 0.06)" vectorEffect="non-scaling-stroke" />
          ))}
        <path d={area} fill={`url(#${id}-fill)`} />
        <path d={line} fill="none" stroke={`url(#${id}-line)`} strokeWidth={compact ? 2.5 : 3} vectorEffect="non-scaling-stroke" />
        {current !== undefined && n > 1 && (
          <line
            x1={x(pos(current))}
            x2={x(pos(current))}
            y1={0}
            y2={H}
            stroke="#fff"
            strokeOpacity="0.4"
            strokeDasharray="3 5"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {songs.map((s, i) => {
        const isNow = current === i;
        const past = current !== undefined && i < current;
        const color = LANG_BY_ID[s.lang]?.color ?? "#fff";
        const size = isNow ? 14 : compact ? 6 : 9;
        return (
          <span
            key={i}
            title={s.title}
            className="absolute rounded-full"
            style={{
              left: `${(x(pos(i)) / W) * 100}%`,
              top: `${(y(intensity(s, s.bpm ?? bpmFor(s.id))) / H) * 100}%`,
              width: size,
              height: size,
              transform: "translate(-50%, -50%)",
              background: past ? "rgb(255 255 255 / 0.25)" : color,
              boxShadow: isNow ? `0 0 0 5px ${color}40, 0 0 18px ${color}` : `0 0 0 2px #050505`,
            }}
          />
        );
      })}
    </div>
  );
}
