"use client";

import { DiscordContent } from "@/components/discord/DiscordContent";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSitePathname } from "@/lib/locale-path";
import { AnimatePresence, motion } from "motion/react";
import { ExternalLink, Handshake, X } from "lucide-react";
import { loadLiveSponsorAd, readSponsorAd, sponsorAdLive, sponsorHref, type SponsorAdConfig } from "@/lib/sponsor-ad";

function subscribeCfg(cb: () => void) {
  window.addEventListener("vc-sponsor-ad", cb);
  return () => window.removeEventListener("vc-sponsor-ad", cb);
}

/**
 * Pop-up della sponsor «sul sito»: esce in tutte le pagine, come quello degli eventi.
 * Con la X si chiude per questa pagina e ricompare alla prossima.
 * La sponsor arriva dal bot e sparisce da sola quando scade.
 */
export function SponsorAd() {
  const path = useSitePathname() || "/";
  const cfg = useSyncExternalStore<SponsorAdConfig | null>(subscribeCfg, readSponsorAd, () => null);
  const [closedOn, setClosedOn] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadLiveSponsorAd();
    /* entra con un attimo di ritardo, dopo che la pagina si è assestata */
    const t = setTimeout(() => setReady(true), 1200);
    return () => clearTimeout(t);
  }, []);

  if (!cfg || !sponsorAdLive(cfg)) return null;

  const id = String(cfg.id || "site-sponsor").trim() || "site-sponsor";
  const title = String(cfg.title || "Server partner").trim() || "Server partner";
  const badge = String(cfg.badge || "Sponsor").trim() || "Sponsor";
  const description = String(cfg.description || "").trim();
  const href = sponsorHref(cfg.buttonUrl);
  const label = String(cfg.buttonLabel || "").trim() || `Entra su ${title}`;
  const show = ready && closedOn !== path;

  return (
    <AnimatePresence>
      {show && (
        <motion.aside
          key={`${id}:${path}`}
          id="vc-site-sponsor-popup"
          role="dialog"
          aria-label={`Sponsor: ${title}`}
          data-vc-sponsor-ad={id}
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-3 z-[56] w-[min(20.5rem,calc(100vw-1.5rem))] sm:left-5"
        >
          <div className="relative overflow-hidden rounded-2xl bg-espresso/95 p-4 text-crema shadow-[0_18px_50px_-20px_rgba(0,0,0,0.85),0_0_40px_-18px_var(--color-caramel)] ring-1 ring-sand/25 backdrop-blur">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(200,30,230,0.24),transparent_55%)]" aria-hidden />
            <div className="pointer-events-none absolute -bottom-10 -right-10 size-32 rounded-full bg-ember/15 blur-2xl" aria-hidden />
            <button
              type="button"
              onClick={() => setClosedOn(path)}
              className="absolute right-2.5 top-2.5 z-10 inline-flex size-8 items-center justify-center rounded-full bg-crema/8 text-crema/70 ring-1 ring-crema/15 transition-[transform,background-color,color] duration-200 ease-out hover:bg-crema/15 hover:text-crema active:scale-[0.96]"
              aria-label="Chiudi"
            >
              <X className="size-4" strokeWidth={2.25} />
            </button>
            <div className="relative">
              <p className="mb-1.5 inline-flex items-center gap-1.5 pr-8 text-[11px] font-semibold uppercase tracking-wide text-caramel">
                <Handshake className="size-3.5" aria-hidden />
                {badge}
              </p>
              {cfg.imageUrl ? <img src={cfg.imageUrl} alt="" className="mb-2.5 max-h-28 w-full rounded-xl object-cover ring-1 ring-caramel/25" /> : null}
              <h2 className="pr-8 font-display text-lg leading-snug text-crema">{title}</h2>
              {description ? <DiscordContent text={description} className="mt-1.5 line-clamp-5 text-sm leading-relaxed text-crema/65" /> : null}
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  aria-label={`${label} (link esterno)`}
                  className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-caramel to-ember px-4 py-2.5 text-sm font-semibold text-ink shadow-[0_10px_28px_-12px_var(--color-ember)] transition-[transform,filter] duration-200 ease-out hover:brightness-110 active:scale-[0.97]"
                >
                  {label} <ExternalLink className="size-3.5" />
                </a>
              ) : null}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
