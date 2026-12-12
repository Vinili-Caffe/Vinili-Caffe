"use client";

/**
 * React Bits — ShinyText (adattato): riflesso caldo che scorre sul testo.
 * Palette default Vinili (sand → crema).
 * Fuori viewport: animazione ferma (Chromium/Tauri) senza cambiare lo stile a riposo.
 */
import { useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useInViewFx } from "@/lib/use-in-view-fx";

export function ShinyText({
  children,
  className,
  speed = 3.2,
  color = "var(--color-sand)",
  shine = "var(--color-crema)",
}: {
  children: ReactNode;
  className?: string;
  /** secondi per un passaggio completo */
  speed?: number;
  color?: string;
  shine?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInViewFx(ref, { rootMargin: "12% 0px", threshold: 0.01 });
  const style = {
    "--shiny-speed": `${speed}s`,
    /* ~20 passi al secondo per metà giro: il riflesso resta, ma la pagina si ridisegna 20 volte al secondo invece di 60 */
    "--vc-shiny-steps": String(Math.max(8, Math.round(speed * 10))),
    backgroundImage: `linear-gradient(110deg, ${color} 0%, ${color} 38%, ${shine} 50%, ${color} 62%, ${color} 100%)`,
    backgroundSize: "220% 100%",
  } as CSSProperties;

  return (
    <span
      ref={ref}
      className={cn(
        "inline-block bg-clip-text text-transparent [-webkit-background-clip:text] [-webkit-text-fill-color:transparent]",
        inView ? "animate-vc-shiny" : "animate-none",
        /* lo scorrimento del gradiente dentro il testo non passa dalla scheda video: ogni passo è un ridisegno */
        "[animation-timing-function:steps(var(--vc-shiny-steps))]",
        /* Firefox: il testo ritagliato sul gradiente non passa dalla scheda video e va ridipinto a ogni passo;
           a scatti fitti (~12 al secondo) il riflesso resta, ma la pagina non si blocca */
        "supports-[-moz-appearance:none]:[animation-timing-function:steps(20)]",
        "motion-reduce:animate-none motion-reduce:[background-image:none] motion-reduce:text-sand motion-reduce:[-webkit-text-fill-color:unset]",
        className,
      )}
      style={{ ...style, animationDuration: `${speed}s` }}
    >
      {children}
    </span>
  );
}
