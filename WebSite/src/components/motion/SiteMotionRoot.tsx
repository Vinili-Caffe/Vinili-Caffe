"use client";

import type { ReactNode } from "react";
import { SmoothScroll } from "./SmoothScroll";

/**
 * Stack motion del sito pubblico: Lenis (scroll) + Motion (già in ShellMotion).
 * Su chrome `app` (dashboard) Lenis resta spento.
 * GSAP/ScrollTrigger tolto (12/2026): ScrollTrigger teneva un ciclo di fotogrammi infinito su OGNI pagina
 * (la pagina si ridisegnava 60 volte al secondo anche ferma). L'unico uso (ScrollFloat) ora è fatto con Motion.
 */
export function SiteMotionRoot({
  children,
  smoothScroll = true,
}: {
  children: ReactNode;
  smoothScroll?: boolean;
}) {
  return <SmoothScroll disabled={!smoothScroll}>{children}</SmoothScroll>;
}
