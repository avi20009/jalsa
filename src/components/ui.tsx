import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Pad colours, clockwise from top-left. */
const PADS: [string, number][] = [
  ["#ff5b1f", 0],
  ["#4a7dff", 0.4],
  ["#ffc21a", 1.2],
  ["#2fd48a", 0.8],
];

/** Four pads that light up in turn, and the wordmark. */
export function Logo({ className = "", onClick }: { className?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className={`group flex items-center gap-2.5 ${className}`} aria-label="JALSA home">
      <span className="grid shrink-0 grid-cols-2 gap-[3px]" aria-hidden>
        {PADS.map(([c, delay]) => (
          <span
            key={c}
            className="h-[9px] w-[9px] rounded-[2px]"
            style={{ background: c, opacity: 0.3, ["--rest" as string]: 0.3, animation: `hit 1.6s linear ${delay}s infinite` }}
          />
        ))}
      </span>
      <span className="font-stretch-expanded text-[21px] font-extrabold uppercase leading-none tracking-[-0.02em] text-fg">Jalsa</span>
    </button>
  );
}

/** Small monospaced label. */
export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-mute ${className}`}>{children}</div>;
}

/** The line above a big heading: a signal-orange square and a mono label. */
export function Kicker({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 font-mono text-xs font-medium uppercase tracking-[0.08em] text-fg/80 ${className}`}>
      <span className="h-2 w-2 bg-signal" aria-hidden />
      {children}
    </div>
  );
}

export function Heading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h1 className={`text-[clamp(40px,6.2vw,84px)] font-bold leading-[0.95] tracking-[-0.045em] text-fg ${className}`}>{children}</h1>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { size?: "md" | "lg" | "xl"; arrow?: boolean };

const SIZES = {
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-5 text-base gap-2.5",
  xl: "h-14 px-6 text-lg gap-3 md:h-16 md:px-7",
};

function Arrow() {
  return (
    <span className="inline-block transition-transform duration-200 group-hover:translate-x-1" aria-hidden>
      →
    </span>
  );
}

export function PrimaryButton({ size = "lg", arrow, className = "", children, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={`group inline-flex items-center justify-center whitespace-nowrap rounded-md bg-signal font-semibold tracking-[-0.01em] text-ink transition hover:bg-[#ff7038] active:translate-y-px disabled:bg-panel2 disabled:text-faint ${SIZES[size]} ${className}`}
    >
      {children}
      {arrow && <Arrow />}
    </button>
  );
}

export function GhostButton({ size = "md", arrow, className = "", children, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={`group inline-flex items-center justify-center whitespace-nowrap rounded-md border border-line2 bg-panel font-semibold tracking-[-0.01em] text-fg transition hover:border-fg/50 hover:bg-panel2 active:translate-y-px disabled:opacity-40 disabled:hover:border-line2 disabled:hover:bg-panel ${SIZES[size]} ${className}`}
    >
      {children}
      {arrow && <Arrow />}
    </button>
  );
}

/** A mono tag, optionally with a colour square. */
export function Chip({ children, color, className = "" }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-[4px] border border-line2 bg-panel px-2 py-[5px] font-mono text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-fg/85 ${className}`}
    >
      {color && <span className="h-2 w-2 shrink-0 rounded-[1px]" style={{ background: color }} />}
      {children}
    </span>
  );
}

/** A five-step level meter. */
export function EnergyBars({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`flex h-5 shrink-0 items-end gap-[2px] ${className}`} title={`Energy ${value}/5`} aria-label={`Energy ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="w-[5px] rounded-[1px]"
          style={{
            height: `${20 + i * 16}%`,
            background: i <= value ? (value >= 4 ? "#ff5b1f" : "#ededea") : "#303035",
          }}
        />
      ))}
    </span>
  );
}

/** Hairline graph-paper backdrop. */
export function GridBackdrop() {
  return <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />;
}

/** YouTube's small cover picture for a video. */
export function ytThumb(id: string | undefined) {
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : undefined;
}

/** A small square cover; falls back to a colour swatch when there's no video yet. */
export function Cover({ id, color = "#303035", className = "" }: { id?: string; color?: string; className?: string }) {
  const src = ytThumb(id);
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-[4px] bg-panel2 ${className}`} aria-hidden>
      <span className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${color}, #17171a 75%)` }} />
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      )}
    </span>
  );
}
