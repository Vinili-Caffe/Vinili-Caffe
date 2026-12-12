"use client";

/**
 * React Bits — GradientText (adattato): gradiente caldo animato (sand → caramel → ember).
 * Fuori viewport / continuous=0: animazione ferma (CSS + IO) senza cambiare il look a riposo.
 */
import { useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useInViewFx } from "@/lib/use-in-view-fx";

const DEFAULT = ["#b7a3e6", "#e255ff", "#5fe6ff", "#f3ecff"];

export function GradientText({
  children,
  className,
  colors = DEFAULT,
  speed = 6,
}: {
  children: ReactNode;
  className?: string;
  colors?: string[];
  speed?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInViewFx(ref, { rootMargin: "12% 0px", threshold: 0.01 });
  const loop = [...colors, colors[0]];
  const style = {
    "--gt-speed": `${speed}s`,
    /* ~20 passi al secondo per metà giro: il riflesso resta, ma la pagina si ridisegna 20 volte al secondo invece di 60 */
    "--vc-shiny-steps": String(Math.max(8, Math.round(speed * 10))),
    backgroundImage: `linear-gradient(110deg, ${loop.join(", ")})`,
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
           a scatti fitti il riflesso resta, ma la pagina non si blocca */
        "supports-[-moz-appearance:none]:[animation-timing-function:steps(20)]",
        "motion-reduce:animate-none motion-reduce:text-sand motion-reduce:[-webkit-text-fill-color:unset]",
        className,
      )}
      style={{ ...style, animationDuration: `${speed}s` }}
    >
      {children}
    </span>
  );
}
