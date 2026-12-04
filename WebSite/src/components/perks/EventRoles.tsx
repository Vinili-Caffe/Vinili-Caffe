"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Cake, Clock, Lock, Rocket, Trophy, TreePine, Wand2, type LucideIcon } from "lucide-react";
import { Reveal } from "@/components/Reveal";
import { RichText } from "@/components/RichText";
import { cn } from "@/lib/cn";
import { EVENT_ROLES, type EventRole } from "@/lib/perks";
import { isEventoSeasonOpen } from "@/lib/evento-starwars";
import { isAlberoSeason, isWrappedSeason } from "@/lib/site-effects";

/* fine della finestra di albero e Rewind di questa stagione: dopo il ruolo non si ottiene più */
const FINE_ALBERO = Date.parse("2026-12-25T12:00:00+01:00");
const FINE_REWIND = Date.parse("2027-01-07T12:00:00+01:00");

/** stato vero adesso: aperto con la sua pagina, finito dopo, «in arrivo» prima */
function statoDi(r: EventRole, now: Date): EventRole["status"] {
  if (!r.opens) return r.status;
  if (r.opens === "evento") return isEventoSeasonOpen(now) ? "available" : "ended";
  if (r.opens === "albero") return isAlberoSeason(now) ? "available" : now.getTime() >= FINE_ALBERO ? "ended" : "soon";
  return isWrappedSeason(now) ? "available" : now.getTime() >= FINE_REWIND ? "ended" : "soon";
}

/* colori per evento: sfondo, alone, anello e icona */
const THEMES: Record<EventRole["theme"], { icon: LucideIcon; card: string; glow: string; iconBox: string }> = {
  hogwarts: {
    icon: Wand2,
    card: "from-[#3a1416] via-roast to-roast ring-[#c9a227]/25",
    glow: "bg-[#7f1d1d]/30",
    iconBox: "bg-[#7f1d1d]/30 text-[#f0c75e] ring-[#c9a227]/35",
  },
  hogwartsGold: {
    icon: Trophy,
    card: "from-[#3b2a0c] via-roast to-roast ring-[#f0c75e]/35",
    glow: "bg-[#f0c75e]/20",
    iconBox: "bg-[#f0c75e]/15 text-[#ffd977] ring-[#f0c75e]/40",
  },
  starwars: {
    icon: Rocket,
    card: "from-[#0b1a2e] via-roast to-roast ring-[#38bdf8]/25",
    glow: "bg-[#38bdf8]/20",
    iconBox: "bg-[#38bdf8]/15 text-[#9be3ff] ring-[#38bdf8]/35",
  },
  natale: {
    icon: TreePine,
    card: "from-[#0f2a1a] via-roast to-roast ring-[#ef4444]/25",
    glow: "bg-[#16a34a]/25",
    iconBox: "bg-[#16a34a]/20 text-[#86efac] ring-[#ef4444]/35",
  },
  anniversario: {
    icon: Cake,
    card: "from-caramel/25 via-roast to-roast ring-caramel/30",
    glow: "bg-caramel/25",
    iconBox: "bg-caramel/20 text-ember ring-caramel/40",
  },
};

const STATUS: Record<EventRole["status"], { label: string; cls: string }> = {
  available: { label: "Ottenibile", cls: "bg-[#22c55e]/15 text-[#86efac] ring-[#22c55e]/30" },
  soon: { label: "In arrivo", cls: "bg-ember/15 text-ember ring-ember/30" },
  ended: { label: "Non più ottenibile", cls: "bg-crema/[0.06] text-crema/55 ring-sand/15" },
};

function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider ring-1", className)}>
      {children}
    </span>
  );
}

/** Riga sfocata al posto del testo vero (che non è nella pagina finché il ruolo non si sblocca). */
function Sfocato({ className }: { className: string }) {
  return <span aria-hidden className={cn("block rounded-full blur-[5px]", className)} />;
}

function RoleCard({ r, status }: { r: EventRole; status: EventRole["status"] }) {
  const t = THEMES[r.theme];
  const Icon = t.icon;
  const st = STATUS[status];
  /* in arrivo: si vedono solo nome del ruolo e periodo, il resto è sfocato */
  const chiuso = status === "soon";
  return (
    <article
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-3xl bg-gradient-to-br p-6 ring-1 transition duration-300 hover:-translate-y-1 hover:ring-2",
        t.card,
        status === "ended" && "saturate-[0.65]",
      )}
    >
      <div className={cn("pointer-events-none absolute -right-12 -top-12 size-44 rounded-full blur-3xl transition-opacity duration-500 group-hover:opacity-100 opacity-70", t.glow)} />
      <div className="relative flex items-start justify-between gap-3">
        <span className={cn("flex size-12 items-center justify-center rounded-2xl ring-1", t.iconBox, chiuso && "blur-[4px]")} aria-hidden={chiuso}>
          {chiuso ? null : <Icon className="size-6" />}
        </span>
        <Pill className={st.cls}>
          {status === "ended" ? <Lock className="size-3" /> : status === "soon" ? <Clock className="size-3" /> : null}
          {st.label}
        </Pill>
      </div>
      {chiuso ? (
        <Sfocato className="relative mt-5 h-3 w-32 bg-caramel/45" />
      ) : (
        <p className="relative mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-caramel">{r.event}</p>
      )}
      <h3 className="relative mt-1.5 font-display text-xl font-semibold leading-snug [&>span]:max-w-full">
        <RichText text={`<<${r.role}>>`} />
      </h3>
      {chiuso ? (
        <div className="relative mt-4 flex-1 space-y-2" aria-label="Dettagli in arrivo">
          <Sfocato className="h-3 w-full bg-crema/20" />
          <Sfocato className="h-3 w-11/12 bg-crema/20" />
          <Sfocato className="h-3 w-2/3 bg-crema/20" />
        </div>
      ) : (
        <p className="relative mt-3 flex-1 text-sm leading-relaxed text-crema/65">
          <RichText text={r.how} />
        </p>
      )}
      <p className="relative mt-5 flex items-center gap-2 border-t border-sand/10 pt-4 text-xs text-crema/50">
        <CalendarDays className="size-3.5" /> {r.period}
      </p>
    </article>
  );
}

export function EventRoles() {
  /* stato calcolato sul dispositivo (le pagine si aprono a orari precisi); prima del primo disegno vale quello scritto */
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {EVENT_ROLES.map((r, i) => (
        <Reveal key={r.role} delay={(i % 3) * 0.06} className="h-full">
          <RoleCard r={r} status={now ? statoDi(r, now) : r.status} />
        </Reveal>
      ))}
    </div>
  );
}
