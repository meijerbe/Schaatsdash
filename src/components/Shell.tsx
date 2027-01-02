import { useEffect, type ReactNode } from "react";
import { CalendarDays, Maximize, MonitorSmartphone, Moon, PanelLeftClose, PanelLeftOpen, Sun, Trophy } from "lucide-react";
import { brief, useAgenda, type Item } from "@/lib/agenda";
import { useMedia, useStored, useTheme, useWakeLock } from "@/lib/hooks";
import { cn } from "@/lib/format";

/** De baan van boven: twee rechte stukken en twee bochten. */
function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 20" className={className} aria-hidden fill="none">
      <rect x="1.5" y="1.5" width="29" height="17" rx="8.5" stroke="currentColor" strokeWidth="2.5" />
      <rect x="6.5" y="6.5" width="19" height="7" rx="3.5" stroke="currentColor" strokeWidth="1.2" opacity=".6" />
      <path d="M20 1.5v5" stroke="#ff8a3d" strokeWidth="2.5" />
    </svg>
  );
}

const day = (d: Date) => d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" });

/** Vaste schil: zijbalk op laptop en groter, tabbalk onderin op telefoon en tablet. */
export function Shell({ path, go, children }: { path: string; go: (h: string) => void; children: ReactNode }) {
  const { live, upcoming } = useAgenda();
  const { theme, toggle } = useTheme();
  const wake = useWakeLock();
  const wide = useMedia("(min-width: 1280px)");
  const [open, setOpen] = useStored<boolean | null>("sd-zijbalk", null);
  const full = open ?? wide;
  const at = (href: string) => path === href || path.startsWith(`${href}/`);
  const tools = [
    ...(wake.supported ? [{ label: wake.on ? "Scherm blijft aan" : "Scherm aan houden", Icon: MonitorSmartphone, act: wake.toggle, on: wake.on }] : []),
    { label: "Volledig scherm", Icon: Maximize, act: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }, on: false },
    { label: theme === "dark" ? "Licht thema" : "Donker thema", Icon: theme === "dark" ? Sun : Moon, act: toggle, on: false },
  ];
  const pages = [{ href: "/kalender", label: "Kalender", Icon: CalendarDays }, { href: "/seizoen", label: "Seizoen", Icon: Trophy }];

  return (
    <div className="lg:flex">
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto bg-side text-white lg:flex", full ? "w-56 px-3" : "w-16 px-2")}>
        <button onClick={() => go("/kalender")} className={cn("flex h-16 shrink-0 items-center gap-2.5 text-lg font-bold", full ? "px-2" : "justify-center")} aria-label="Schaatsdash, naar de kalender">
          <Logo className="w-8 shrink-0" />{full && "Schaatsdash"}
        </button>
        <nav aria-label="Hoofdmenu" className="grid gap-0.5">
          {pages.map(({ href, label, Icon }) => <NavLink key={href} on={at(href)} full={full} label={label} onClick={() => go(href)} icon={<Icon className="size-4.5" />} />)}
        </nav>
        {live.length > 0 && (
          <nav aria-label="Nu bezig" className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-0.5">
            {full && <h2 className="px-3 pb-1 text-sm font-semibold text-white/65">Nu bezig</h2>}
            {live.map((i) => <NavLink key={i.key} on={at(i.href)} full={full} label={brief(i.title)} sub={i.where.replace(/ \(NED\)$/, "")} onClick={() => go(i.href)} icon={<Live />} />)}
          </nav>
        )}
        {full && upcoming.length > 0 && (
          <nav aria-label="Binnenkort" className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-0.5">
            <h2 className="px-3 pb-1 text-sm font-semibold text-white/65">Binnenkort</h2>
            {soon(upcoming).map((i) => <NavLink key={i.key} on={at(i.href)} full label={brief(i.title)} sub={`${day(i.start)}, ${i.where.replace(/ \(\w+\)$/, "")}`} onClick={() => go(i.href)} />)}
          </nav>
        )}
        <div className={cn("sticky bottom-0 mt-auto flex gap-1 bg-side py-3", full ? "justify-between" : "flex-col items-center")}>
          {tools.map((t) => <Tool key={t.label} {...t} />)}
          <Tool label={full ? "Zijbalk inklappen" : "Zijbalk uitklappen"} Icon={full ? PanelLeftClose : PanelLeftOpen} act={() => setOpen(!full)} on={false} />
        </div>
      </aside>

      <div className="min-w-0 flex-1 pb-20 lg:pb-6">
        <div className="flex h-12 items-center gap-1 bg-side pl-3 pr-1 text-white lg:hidden">
          <button onClick={() => go("/kalender")} className="mr-auto flex items-center gap-2 font-bold"><Logo className="w-7" />Schaatsdash</button>
          {tools.map((t) => <Tool key={t.label} {...t} />)}
        </div>
        {children}
      </div>

      <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-white/15 bg-side pb-[env(safe-area-inset-bottom)] text-white lg:hidden">
        {[...pages.map(({ href, label, Icon }) => ({ href, label, icon: <Icon className="size-5" /> })), ...live.slice(0, 2).map((i) => ({ href: i.href, label: brief(i.title), icon: <span className="grid size-5 place-items-center"><Live /></span> }))].map((x) => (
          <button key={x.href} onClick={() => go(x.href)} aria-current={at(x.href) ? "page" : undefined}
            className={cn("flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs", at(x.href) ? "font-semibold text-[#ff9c5c]" : "text-white/75")}>
            {x.icon}<span className="max-w-full truncate">{x.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/** De eerstvolgende drie, liefst senioren: daar kijkt men naar. */
const soon = (l: Item[]) => { const s = l.filter((i) => !i.tags.some((t) => /junior|neo/i.test(t))); return (s.length ? s : l).slice(0, 3); };
const Live = () => <span className="size-2.5 rounded-full bg-[#46d06c]" />;

function NavLink({ on, full, label, sub, icon, onClick }: { on: boolean; full: boolean; label: string; sub?: string; icon?: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={on ? "page" : undefined} title={full ? undefined : label} aria-label={full ? undefined : label}
      className={cn("flex min-h-10 w-full items-center gap-3 rounded-lg text-left text-sm", full ? "px-3 py-1.5" : sub ? "flex-col justify-center gap-1! px-0.5 py-2" : "justify-center", on ? "bg-white/14 font-semibold" : "text-white/80 hover:bg-white/8 hover:text-white")}>
      {icon && <span className="grid w-4.5 shrink-0 place-items-center">{icon}</span>}
      {!full && sub && <span className="max-w-full text-center text-[10px] leading-tight [overflow-wrap:anywhere]">{label}</span>}
      {full && <span className="min-w-0"><span className="block truncate">{label}</span>{sub && <span className="block truncate text-xs font-normal text-white/65">{sub}</span>}</span>}
    </button>
  );
}

function Tool({ label, Icon, act, on }: { label: string; Icon: typeof Sun; act: () => void; on: boolean }) {
  return <button onClick={act} title={label} aria-label={label} aria-pressed={on} className={cn("grid size-10 place-items-center rounded-lg hover:bg-white/10", on ? "text-[#ff9c5c]" : "text-white/75 hover:text-white")}><Icon className="size-4.5" /></button>;
}

/** Paginakop: titel links, keuzes rechts, op laptop op één regel. */
export function Page({ title, meta, actions, children, foot }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  useEffect(() => { document.title = typeof title === "string" ? `${title} | Schaatsdash` : "Schaatsdash"; }, [title]);
  return (
    <main className="mx-auto grid max-w-[1800px] grid-cols-[minmax(0,1fr)] gap-4 px-3 py-4 sm:px-6 lg:py-5">
      <header className="flex flex-wrap xl:flex-nowrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight text-balance">{title}</h1>
          {meta && <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">{meta}</div>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2 xl:shrink-0">{actions}</div>}
      </header>
      {children}
      {foot && <footer className="text-xs text-ink-2">{foot}</footer>}
    </main>
  );
}

/**
 * Hoofdkolom met een vaste kolom rechts vanaf 1280 px. Smaller scherm: `children` krijgt de
 * zijkolom mee en zet hem zelf op de juiste plek.
 */
export function WithRail({ rail, children }: { rail: ReactNode; children: (inline: ReactNode) => ReactNode }) {
  const wide = useMedia("(min-width: 1280px)");
  if (!wide || !rail) return <div className="@container min-w-0">{children(rail ? <div className="grid grid-cols-[minmax(0,1fr)] gap-5 rounded-xl border border-line p-4">{rail}</div> : null)}</div>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_18.5rem] items-start gap-6 min-[1700px]:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="@container min-w-0">{children(null)}</div>
      <aside aria-label="In het kort" className="sticky top-5 grid max-h-[calc(100dvh-2.5rem)] grid-cols-[minmax(0,1fr)] gap-6 overflow-x-hidden overflow-y-auto border-l border-line pl-5 pr-2">{rail}</aside>
    </div>
  );
}

export function RailBlock({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return <section className="min-w-0"><div className="mb-2 flex items-baseline justify-between gap-2"><h2 className="text-base font-bold">{title}</h2>{right && <span className="text-xs text-ink-2">{right}</span>}</div>{children}</section>;
}
