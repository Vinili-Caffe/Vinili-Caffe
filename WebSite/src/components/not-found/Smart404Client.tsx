"use client";

import { useEffect, useMemo } from "react";
import { Disc3 } from "lucide-react";
import { SmartLink } from "@/components/SmartLink";
import { useSitePathname } from "@/lib/locale-path";
import { knownRoutes, resolveSmart404, withSlash } from "@/lib/smart404";

function hardNavNow(href: string) {
  try {
    window.__vc404HardNav = true;
    document.documentElement.classList.add("vc-boot-hold");
    document.documentElement.classList.add("vc-route-hold");
  } catch {
    /* ignore */
  }
  try {
    window.location.replace(href);
  } catch {
    try {
      window.location.href = href;
    } catch {
      /* ignore */
    }
  }
}

/** Suggerimento genitore noto (alias/redirect gestiti da Soft404Gate). */
export function Smart404Client({ hintId }: { hintId: string }) {
  const pathname = useSitePathname() || "/";
  const resolved = useMemo(() => resolveSmart404(pathname), [pathname]);

  useEffect(() => {
    const el = document.getElementById(hintId);
    if (!el) return;
    if (resolved.kind === "redirect") {
      el.textContent = "Ti sto portando alla pagina giusta…";
      return;
    }
    el.textContent = resolved.hint;
  }, [resolved, hintId]);

  if (resolved.kind === "redirect") return null;
  if (resolved.kind !== "suggest") return null;
  if (knownRoutes().has(withSlash(pathname))) return null;

  return (
    <SmartLink
      href={resolved.href}
      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-caramel/10 px-4 py-3 text-sm font-semibold text-caramel ring-1 ring-caramel/35 transition hover:bg-caramel/15"
    >
      <Disc3 className="size-4" aria-hidden />
      {resolved.label}
    </SmartLink>
  );
}

export function BackButton() {
  return (
    <button
      type="button"
      onClick={() => {
        if (window.history.length > 1) {
          window.history.back();
          return;
        }
        hardNavNow("/");
      }}
      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-crema/8 px-4 py-3 text-sm font-semibold text-crema ring-1 ring-sand/25 transition-[transform,filter] duration-200 ease-out hover:-translate-y-0.5 active:scale-[0.97] hover:ring-sand/40"
    >
      <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M19 12H5M12 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Torna indietro
    </button>
  );
}
