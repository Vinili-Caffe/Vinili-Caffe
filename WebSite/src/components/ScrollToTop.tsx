"use client";

import { useLayoutEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useSitePathname } from "@/lib/locale-path";
import { forceScrollTop, isPwaUiRestorePending } from "@/lib/view-state";

/** Dopo ogni navigazione riporta la vista in alto (export statico non ha ScrollRestoration). */
export function ScrollToTop() {
  const pathname = useSitePathname();
  const search = useSearchParams();

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    // hash interni (es. /ruoli/#id) lasciano il browser gestire lo scroll
    if (window.location.hash) return;
    // ViewState sta ripristinando Y (F5 / back-forward / PTR / reopen PWA)
    if (window.__vcViewStateRestoring || isPwaUiRestorePending()) return;
    forceScrollTop();
    /* ricontrolli solo se la pagina si è davvero spostata (dopo il disegno leggere la posizione costa poco;
       prima erano 4 salti fissi a ogni clic e ognuno ricalcolava tutta la pagina nuova) */
    const again = () => {
      if (window.__vcViewStateRestoring || isPwaUiRestorePending()) return;
      if (window.scrollY > 1) forceScrollTop();
    };
    const t1 = window.setTimeout(again, 60);
    const t2 = window.setTimeout(again, 220);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [pathname, search]);

  return null;
}
