import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/format";

/** Kleine set bouwstenen in shadcn/ui-stijl (Tailwind, geen runtime-afhankelijkheden). */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("@container min-w-0 rounded-xl border border-line bg-surface p-4", className)}>{children}</section>;
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-base font-bold">{children}</h2>
      {right}
    </div>
  );
}

export function Button({
  className, variant = "ghost", ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "ghost" | "solid" | "outline" }) {
  return (
    <button
      {...p}
      className={cn(
        "inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition",
        "disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent",
        variant === "solid" && "bg-accent text-on-accent hover:brightness-110",
        variant === "outline" && "border border-line hover:bg-surface-2",
        variant === "ghost" && "hover:bg-surface-2",
        className,
      )}
    />
  );
}

export function Tabs<T extends string>({
  value, onChange, items,
}: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div role="tablist" className="inline-flex w-fit rounded-lg border border-line bg-surface-2 p-0.5">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            "h-9 whitespace-nowrap rounded-md px-3 text-sm font-medium transition sm:px-4",
            value === it.value ? "bg-ink text-surface" : "text-ink-2 hover:text-ink",
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "live" | "warn" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        tone === "live" && "bg-good/15 text-good",
        tone === "warn" && "bg-s4/15 text-ink",
        tone === "neutral" && "bg-surface-2 text-ink-2",
      )}
    >
      {tone === "live" && <span className="size-2 animate-pulse rounded-full bg-good" />}
      {children}
    </span>
  );
}

export function Delta({ value }: { value: number | null | undefined }) {
  if (!value) return <span className="text-ink-2">·</span>;
  const up = value > 0;
  return (
    <span className={cn("tabular font-semibold", up ? "text-good" : "text-bad")} aria-label={`${up ? "stijgt" : "zakt"} ${Math.abs(value)}`}>
      {up ? "▲" : "▼"}{Math.abs(value)}
    </span>
  );
}

/** Uitleg bij een grafiek of tabel; standaard dicht zodat de cijfers de ruimte krijgen. */
export function Note({ children, label = "Uitleg", className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <details className={cn("note mt-3 text-xs text-ink-2", className)}>
      <summary>{label}</summary>
      <div className="mt-1.5 max-w-[75ch] leading-relaxed">{children}</div>
    </details>
  );
}
