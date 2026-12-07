import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Logo({ className = "", onClick }: { className?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className={`group flex items-center gap-2 ${className}`} aria-label="JALSA home">
      <span className="relative flex h-3 w-3">
        <span className="absolute inset-0 animate-ping rounded-full bg-hot opacity-60" />
        <span className="relative h-3 w-3 rounded-full bg-hot" />
      </span>
      <span className="font-display text-3xl font-black uppercase leading-none tracking-tight text-white">Jalsa</span>
    </button>
  );
}

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`font-sans text-[11px] font-bold uppercase tracking-[0.28em] text-white/45 ${className}`}>{children}</div>
  );
}

export function Heading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <h1
      className={`font-display text-[clamp(52px,9vw,128px)] font-black uppercase leading-[0.86] tracking-tight text-white ${className}`}
    >
      {children}
    </h1>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { size?: "md" | "lg" | "xl" };

export function PrimaryButton({ size = "lg", className = "", children, ...rest }: BtnProps) {
  const sizes = {
    md: "h-12 px-5 text-xl rounded-xl",
    lg: "h-16 px-8 text-3xl rounded-2xl",
    xl: "h-20 px-6 text-[34px] whitespace-nowrap rounded-[22px] md:h-24 md:px-10 md:text-5xl",
  };
  return (
    <button
      {...rest}
      className={`font-display font-black uppercase tracking-wide text-ink bg-hot shadow-[0_0_0_1px_rgba(255,46,147,0.6),0_12px_50px_-8px_rgba(255,46,147,0.75)] transition hover:brightness-110 active:scale-[0.985] disabled:opacity-30 disabled:shadow-none ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function GhostButton({ size = "md", className = "", children, ...rest }: BtnProps) {
  const sizes = {
    md: "h-12 px-5 text-lg rounded-xl",
    lg: "h-16 px-7 text-2xl rounded-2xl",
    xl: "h-20 px-9 text-3xl rounded-[22px]",
  };
  return (
    <button
      {...rest}
      className={`font-display font-extrabold uppercase tracking-wide text-white border-2 border-white/20 bg-white/[0.02] transition hover:border-white/60 hover:bg-white/[0.06] active:scale-[0.985] disabled:opacity-35 ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Chip({ children, color, className = "" }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-sans text-xs font-bold uppercase tracking-[0.14em] ${className}`}
      style={{
        borderColor: color ? `${color}66` : "rgb(255 255 255 / 0.18)",
        color: color ?? "rgb(255 255 255 / 0.75)",
        background: color ? `${color}14` : "transparent",
      }}
    >
      {children}
    </span>
  );
}

export function EnergyBars({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`flex h-6 shrink-0 items-end gap-[3px] ${className}`} title={`Energy ${value}/5`} aria-label={`Energy ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="w-1.5 rounded-[2px]"
          style={{
            height: `${28 + i * 14}%`,
            background: i <= value ? (value >= 4 ? "#ff2e93" : "#29e7ff") : "rgb(255 255 255 / 0.12)",
          }}
        />
      ))}
    </span>
  );
}

/** Slow neon light leaks behind a screen. */
export function Glow({ hue = "#ff2e93", second = "#29e7ff", intensity = 1 }: { hue?: string; second?: string; intensity?: number }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div
        className="absolute -left-[20%] -top-[30%] h-[85vh] w-[85vh] rounded-full blur-[140px] transition-colors duration-[1800ms]"
        style={{ background: hue, opacity: 0.22 * intensity, animation: "drift 16s ease-in-out infinite" }}
      />
      <div
        className="absolute -bottom-[35%] -right-[20%] h-[80vh] w-[80vh] rounded-full blur-[140px]"
        style={{ background: second, opacity: 0.14 * intensity, animation: "drift 21s ease-in-out infinite reverse" }}
      />
    </div>
  );
}
