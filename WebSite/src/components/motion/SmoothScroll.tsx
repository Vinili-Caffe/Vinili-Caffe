"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ReactLenis, type LenisRef } from "lenis/react";
import { cancelFrame, frame } from "motion/react";
import "lenis/dist/lenis.css";
import { useDeviceFx } from "@/components/effects/DeviceFxProvider";
import { isGeckoEngine } from "@/lib/device-fx";
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe";

type Props = {
  children: ReactNode;
  /** Disattiva Lenis (dashboard, form, scroll nested). */
  disabled?: boolean;
};

/**
 * Smooth scroll Lenis pilotato dal frame loop di Motion.
 * Albero DOM stabile (sempre ReactLenis se non `disabled`): spegne solo raf/smoothWheel
 * con reduced-motion / device low-end — niente #418 da wrapper diverso SSR vs client.
 */
export function SmoothScroll({ children, disabled = false }: Props) {
  const lenisRef = useRef<LenisRef>(null);
  const reduce = useReducedMotionSafe();
  const { allowMotion, ready, caps } = useDeviceFx();
  /* Gecko / continuous off / scrollChrome off = niente Lenis (niente classe/listener). */
  const softOff =
    reduce ||
    (ready && (!allowMotion || !caps.continuous || !caps.scrollChrome)) ||
    (ready && isGeckoEngine());

  useEffect(() => {
    if (disabled || softOff) return;
    /*
     * Prima il ciclo girava 60 volte al secondo PER SEMPRE (anche a pagina ferma): obbligava il browser
     * a ricalcolare e ridisegnare la pagina di continuo (CPU e scheda video sempre al lavoro).
     * Ora gira solo mentre Lenis sta davvero scorrendo: parte quando Lenis avvia uno scorrimento
     * (rotella, tastiera, scrollTo) e si ferma appena arriva.
     */
    type Anim = { isRunning: boolean; fromTo: (...args: unknown[]) => unknown };
    type LenisLike = { raf: (t: number) => void; time: number; animate: Anim };
    let running = false;
    let patched: LenisLike | null = null;
    let origFromTo: Anim["fromTo"] | null = null;

    const current = () => (lenisRef.current?.lenis ?? null) as unknown as LenisLike | null;
    const unpatch = () => {
      if (patched && origFromTo) patched.animate.fromTo = origFromTo;
      patched = null;
      origFromTo = null;
    };
    const patch = (l: LenisLike) => {
      unpatch();
      const orig = l.animate.fromTo;
      origFromTo = orig;
      patched = l;
      l.animate.fromTo = function (this: Anim, ...args: unknown[]) {
        const out = orig.apply(this, args);
        wake();
        return out;
      };
    };
    function update({ timestamp }: { timestamp: number }) {
      const l = current();
      /* Lenis non ancora creato: si riprova al fotogramma dopo */
      if (!l) return;
      if (patched !== l) patch(l);
      l.raf(timestamp);
      if (!l.animate.isRunning) {
        cancelFrame(update);
        running = false;
      }
    }
    function wake() {
      if (running) return;
      const l = current();
      /* dopo una pausa lunga il primo passo non deve «saltare» a destinazione */
      if (l) l.time = 0;
      running = true;
      frame.update(update, true);
    }
    wake();
    return () => {
      cancelFrame(update);
      running = false;
      unpatch();
    };
  }, [disabled, softOff]);

  /*
   * Gecko / continuous off / scrollChrome off: niente wrapper Lenis (niente classe/listener).
   * Solo dopo `ready` così SSR e primo paint client restano uguali (children).
   */
  if (disabled || (ready && softOff)) return <>{children}</>;

  /* allowNestedScroll: la rotella dentro pannelli e liste che scorrono (es. pannello laterale con la chat pratica)
     scorre loro, non la pagina (che con il pannello aperto è bloccata, quindi non scorreva niente) */
  return (
    <ReactLenis
      root
      options={{ autoRaf: false, lerp: 0.12, smoothWheel: !softOff, allowNestedScroll: true }}
      ref={lenisRef}
    >
      {children}
    </ReactLenis>
  );
}
