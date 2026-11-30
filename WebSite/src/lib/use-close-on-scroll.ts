"use client";

import { useEffect, type RefObject } from "react";

/** Chiude un pannello aperto quando l’utente scrolla la pagina (non lo scroll interno al pannello). */
export function useCloseOnScroll(
  open: boolean,
  onClose: () => void,
  /** Se lo scroll parte da dentro questo nodo (es. lista notifiche), non chiudere. */
  ignoreRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    let lastY = window.scrollY;
    const onScroll = (e: Event) => {
      const t = e.target;
      if (ignoreRef?.current && t instanceof Node && ignoreRef.current.contains(t)) return;
      const y = window.scrollY;
      if (Math.abs(y - lastY) < 2) return;
      lastY = y;
      onClose();
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [open, onClose, ignoreRef]);
}
