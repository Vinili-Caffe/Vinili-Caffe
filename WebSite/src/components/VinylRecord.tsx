"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { resolveVinylYt } from "@/lib/youtube-player";

/**
 * Vinile vero (non più il logo stampato sopra): solchi, riflessi neon fucsia/ciano, bordo lucido
 * ed etichetta al centro.
 * - `music`: l'etichetta è la copertina del brano del giradischi (stesso video YouTube del lettore,
 *   cambia da sé a Natale / Halloween).
 * - altrimenti etichetta col simbolo di Vinili.
 * `rpm` resta per l'API del Turntable.
 */
export function VinylRecord({ className, music = false }: { className?: string; rpm?: 33 | 45; music?: boolean }) {
  /* la copertina si decide sul client: il brano dipende dalla data (il sito è statico) */
  const [cover, setCover] = useState<{ src: string; title: string } | null>(null);
  useEffect(() => {
    if (!music) return;
    const tr = resolveVinylYt();
    setCover({ src: `https://i.ytimg.com/vi/${tr.id}/mqdefault.jpg`, title: tr.title });
  }, [music]);
  const [coverOk, setCoverOk] = useState(true);

  return (
    <div
      role="img"
      aria-label={cover ? `Vinile: ${cover.title}` : "Il vinile di Vinili"}
      className={cn("relative isolate select-none overflow-hidden rounded-full bg-[#07060b]", className)}
    >
      {/* corpo del disco */}
      <div
        aria-hidden
        className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,#23202c_0%,#0e0d13_55%,#050408_100%)]"
      />
      {/* solchi: righe sottili concentriche */}
      <div
        aria-hidden
        className="absolute inset-[2%] rounded-full bg-[repeating-radial-gradient(circle,rgba(255,255,255,0.05)_0_1px,transparent_1px_3px)] [mask-image:radial-gradient(circle,transparent_33%,#000_34%,#000_97%,transparent_98%)]"
      />
      {/* separazioni tra le tracce */}
      <div
        aria-hidden
        className="absolute inset-0 rounded-full bg-[radial-gradient(circle,transparent_51%,rgba(0,0,0,0.85)_51.6%,transparent_52.4%,transparent_67%,rgba(0,0,0,0.85)_67.6%,transparent_68.4%,transparent_82%,rgba(0,0,0,0.85)_82.6%,transparent_83.4%)]"
      />
      {/* riflessi neon (girano col disco: stanno dentro all'elemento che ruota) */}
      <div
        aria-hidden
        className="absolute inset-0 rounded-full mix-blend-screen bg-[conic-gradient(from_-45deg,transparent_0deg,rgba(226,85,255,0.32)_22deg,transparent_44deg,transparent_136deg,rgba(95,230,255,0.24)_158deg,transparent_180deg,transparent_200deg,rgba(255,255,255,0.14)_222deg,transparent_244deg,transparent_320deg,rgba(123,60,255,0.26)_342deg,transparent_360deg)]"
      />
      {/* bordo lucido */}
      <div aria-hidden className="absolute inset-0 rounded-full shadow-[inset_0_0_0_2px_rgba(226,85,255,0.35),inset_0_0_14px_rgba(226,85,255,0.18)]" />

      {/* etichetta */}
      <div
        aria-hidden
        className="absolute inset-[31%] overflow-hidden rounded-full bg-[linear-gradient(135deg,#e255ff_0%,#7b3cff_55%,#5fe6ff_100%)] shadow-[0_0_0_2px_rgba(11,6,23,0.9),0_0_18px_rgba(226,85,255,0.45)]"
      >
        {cover && coverOk ? (
          <>
            { }
            <img
              src={cover.src}
              alt=""
              width={320}
              height={180}
              draggable={false}
              className="size-full scale-[1.35] object-cover"
              onError={() => setCoverOk(false)}
            />
            {/* lucentezza della carta dell'etichetta */}
            <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.28),transparent_55%)]" />
          </>
        ) : (
          <>
            { }
            <img
              /* ?v=… forza il simbolo Vinili nuovo (la copia vecchia «Vinili & Caffè» restava in cache) */
              src="/logo-disco.webp?v=20261210vinili"
              alt=""
              width={512}
              height={512}
              draggable={false}
              className="absolute inset-[16%] size-[68%] object-contain"
            />
          </>
        )}
        <span className="absolute inset-[8%] rounded-full ring-1 ring-white/25" />
      </div>
      {/* foro centrale */}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 size-[3.2%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#06040b] ring-1 ring-white/40"
      />
    </div>
  );
}
