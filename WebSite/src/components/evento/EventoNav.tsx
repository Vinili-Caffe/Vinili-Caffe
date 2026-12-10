"use client";

import { useSitePathname } from "@/lib/locale-path";
import { SmartLink } from "@/components/SmartLink";
import { useEventoStaffAccess } from "@/components/evento/EventoAccessGate";
import { useEventoSortGate } from "@/components/evento/EventoSortContext";
import { eventoEventiNavForViewer, eventoPrimaryNavForViewer } from "@/lib/evento-starwars";
import { cn } from "@/lib/cn";
import { maskChars } from "@/components/ui/Censored";

/** Tab sottomenu evento Star Wars (filtrate per HS / finestra pubblica + feature calendar). */
export function EventoNav({ className }: { className?: string }) {
  const pathname = useSitePathname() || "/";
  const { ready, access } = useEventoStaffAccess();
  const { needsSort } = useEventoSortGate();
  const primary = ready
    ? eventoPrimaryNavForViewer(access).filter((l) => !needsSort || l.id === "hub")
    : [];
  const eventi = ready && !needsSort ? eventoEventiNavForViewer(access) : [];
  const items = [...primary, ...eventi];

  if (!items.length) return null;

  return (
    <nav
      aria-label="Evento Star Wars"
      className={cn(
        "mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-1.5 px-4 sm:gap-2",
        className,
      )}
    >
      {items.map((item) => {
        const active =
          item.id === "hub"
            ? pathname === "/evento" || pathname === "/evento/"
            : pathname === item.href || pathname === item.href.replace(/\/$/, "");
        if (item.locked) {
          return (
            <span
              key={item.id}
              role="link"
              aria-disabled="true"
              title="In arrivo"
              className="cursor-not-allowed rounded-full bg-black/20 px-3 py-1.5 text-xs font-semibold tracking-wide text-crema/35 ring-1 ring-sand/10 sm:text-[0.8rem]"
            >
              <span className="select-none tracking-widest opacity-50" aria-hidden>
                {maskChars(Math.min(12, Math.max(6, item.label?.length || 8)))}
              </span>
            </span>
          );
        }
        return (
          <SmartLink
            key={item.id}
            href={item.href}
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold tracking-wide ring-1 transition-colors sm:text-[0.8rem]",
              active
                ? "bg-crema/15 text-crema ring-sand/45"
                : "bg-black/25 text-crema/70 ring-sand/15 hover:bg-black/40 hover:text-crema",
            )}
          >
            {item.label}
            {item.soon ? <span className="ml-1 opacity-50">·</span> : null}
          </SmartLink>
        );
      })}
    </nav>
  );
}
