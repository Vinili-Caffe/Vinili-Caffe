"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * True se l’elemento è (quasi) in viewport — spegne loop Motion/rAF fuori schermo
 * (Chromium/Tauri inclusi) senza togliere lo stile quando si vede.
 */
export function useInViewFx(
  ref: RefObject<Element | null>,
  { rootMargin = "20% 0px", threshold = 0.05, once = false }: { rootMargin?: string; threshold?: number; once?: boolean } = {},
) {
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== "function") return;
    let seen = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        const next = Boolean(entry?.isIntersecting);
        if (once) {
          if (next && !seen) {
            seen = true;
            setInView(true);
            io.disconnect();
          }
          return;
        }
        setInView(next);
      },
      { root: null, rootMargin, threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin, threshold, once]);

  return inView;
}
