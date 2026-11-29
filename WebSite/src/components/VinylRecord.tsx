"use client";

import { cn } from "@/lib/cn";

/**
 * Vinile brand (`logo-disco.png`). `rpm` tenuto per API Turntable (etichetta non più SVG).
 */
export function VinylRecord({ className }: { className?: string; rpm?: 33 | 45 }) {
  return (
     
    <img
      /* stessa immagine in WebP servita dal sito: 4 KB invece dei 33 KB del PNG */
      src="/logo-disco.webp"
      alt="Il vinile di Vinili & Caffè"
      width={512}
      height={512}
      draggable={false}
      className={cn("rounded-full object-cover select-none", className)}
    />
  );
}
