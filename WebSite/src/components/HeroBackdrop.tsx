"use client";

import { useEffect, useRef, useState } from "react";
import { isDesktopApp } from "@/lib/desktop-app";
import { isSearchCrawlerClient } from "@/lib/search-crawler";
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe";
import { isChristmasSeason } from "@/lib/site-effects";
import { useFxCap } from "@/components/effects/DeviceFxProvider";

/** Atmosfera Vinili: notte viola, vinili che girano ai lati, note e luci neon (al centro resta scuro per i testi).
 *  File serviti dal sito stesso (`public/sfondi/`); il video è WebM, un giro di 8 secondi che si richiude. */
const SFONDI_V = "20261210";
const sf = (name: string) => `/sfondi/${name}?v=${SFONDI_V}`;
export const HERO_ATMO_POSTER = sf("hero-vinili.jpg");
export const HERO_ATMO_POSTER_WEBP = sf("hero-vinili.webp");
export const HERO_ATMO_VIDEO = sf("hero-vinili.webm");
export const HERO_ATMO_VIDEO_MOBILE = sf("hero-vinili-mobile.webm");
/** Poster più “corto” per PageHero tagliato. */
export const HERO_ATMO_BAND = sf("hero-vinili-band.jpg");
export const HERO_ATMO_BAND_WEBP = sf("hero-vinili-band.webp");

/** Natale: stesso sfondo (neve e lucine le aggiunge già il sito sopra, con le decorazioni di stagione). */
export const HERO_ATMO_POSTER_XMAS = sf("hero-vinili.jpg");
export const HERO_ATMO_POSTER_XMAS_WEBP = sf("hero-vinili.webp");
export const HERO_ATMO_VIDEO_XMAS = sf("hero-vinili.webm");
export const HERO_ATMO_VIDEO_MOBILE_XMAS = sf("hero-vinili-mobile.webm");
export const HERO_ATMO_BAND_XMAS = sf("hero-vinili-band.jpg");
export const HERO_ATMO_BAND_XMAS_WEBP = sf("hero-vinili-band.webp");
export const HERO_ATMO_POSTER_MOBILE_XMAS = sf("hero-vinili-mobile.jpg");
export const HERO_ATMO_POSTER_MOBILE_XMAS_WEBP = sf("hero-vinili-mobile.webp");

/** JPG → WebP sullo stesso path (CDN). */
function heroWebp(src: string): string | null {
  if (/\.webp(\?|$)/i.test(src)) return src;
  if (!/\.jpe?g(\?|$)/i.test(src)) return null;
  return src.replace(/\.jpe?g(\?|$)/i, ".webp$1");
}

const ATMO_SWAP = new Map<string, string>([
  [HERO_ATMO_POSTER, HERO_ATMO_POSTER_XMAS],
  [HERO_ATMO_POSTER_WEBP, HERO_ATMO_POSTER_XMAS_WEBP],
  [HERO_ATMO_BAND, HERO_ATMO_BAND_XMAS],
  [HERO_ATMO_BAND_WEBP, HERO_ATMO_BAND_XMAS_WEBP],
  [HERO_ATMO_VIDEO, HERO_ATMO_VIDEO_XMAS],
  [HERO_ATMO_VIDEO_MOBILE, HERO_ATMO_VIDEO_MOBILE_XMAS],
  [HERO_ATMO_POSTER_MOBILE_XMAS, HERO_ATMO_POSTER_MOBILE_XMAS],
]);

/** Stagione al momento della build: stesso valore sul server e al primo disegno nel browser,
 * così l'immagine giusta parte subito (prima si scaricava quella normale e poi quella di Natale). */
const BUILD_XMAS = (() => {
  const at = Number(process.env.NEXT_PUBLIC_BUILD_AT || 0);
  return at > 0 ? isChristmasSeason(new Date(at)) : false;
})();

function useChristmasAtmo() {
  const [on, setOn] = useState(BUILD_XMAS);
  useEffect(() => {
    const sync = () => setOn(isChristmasSeason());
    sync();
    const id = window.setInterval(sync, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return on;
}

/**
 * Sfondo hero animato (atmosfera). Reduced-motion → solo poster.
 * Evento: passa `videoSrc={null}` + poster galassia.
 * In stagione Natale scambia automaticamente i media atmosfera default.
 */
export function HeroBackdrop({
  poster = HERO_ATMO_POSTER,
  posterMobile,
  videoSrc = HERO_ATMO_VIDEO,
  videoSrcMobile = HERO_ATMO_VIDEO_MOBILE,
  imgClassName = "size-full object-cover",
  priority = false,
  objectPosition = "center",
  seasonal = true,
}: {
  poster?: string;
  posterMobile?: string;
  videoSrc?: string | null;
  videoSrcMobile?: string | null;
  imgClassName?: string;
  priority?: boolean;
  objectPosition?: string;
  /** Se true, in Natale usa hero-vinili-xmas.* al posto dei default. */
  seasonal?: boolean;
}) {
  const reduce = useReducedMotionSafe();
  const mediaHeavy = useFxCap("mediaHeavy");
  const xmas = useChristmasAtmo();
  const swap = seasonal && xmas;
  const resolvedPoster = swap && poster ? ATMO_SWAP.get(poster) || poster : poster;
  const resolvedPosterMobile =
    swap && !posterMobile && (poster === HERO_ATMO_POSTER || poster === HERO_ATMO_BAND)
      ? HERO_ATMO_POSTER_MOBILE_XMAS
      : posterMobile
        ? swap
          ? ATMO_SWAP.get(posterMobile) || posterMobile
          : posterMobile
        : undefined;
  const resolvedVideo =
    videoSrc == null ? null : swap ? ATMO_SWAP.get(videoSrc) || videoSrc : videoSrc;
  const resolvedVideoMobile =
    videoSrcMobile == null
      ? null
      : swap
        ? ATMO_SWAP.get(videoSrcMobile) || videoSrcMobile
        : videoSrcMobile;

  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  /* App desktop / mediaHeavy off / crawler: solo poster — niente video da indicizzare in GSC. */
  const wantVideo =
    Boolean(resolvedVideo) && !reduce && mediaHeavy && !isDesktopApp() && !isSearchCrawlerClient();

  useEffect(() => {
    if (!wantVideo || !resolvedVideo) {
      setSrc(null);
      return;
    }
    const pick = () => {
      const mobile = window.matchMedia("(max-width: 640px)").matches;
      setSrc(mobile && resolvedVideoMobile ? resolvedVideoMobile : resolvedVideo);
    };
    pick();
    const mq = window.matchMedia("(max-width: 640px)");
    mq.addEventListener("change", pick);
    return () => mq.removeEventListener("change", pick);
  }, [wantVideo, resolvedVideo, resolvedVideoMobile]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    const tryPlay = () => {
      void v.play().catch(() => {});
    };
    tryPlay();
    const onVis = () => {
      if (document.hidden) v.pause();
      else tryPlay();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [src]);

  const posStyle = { objectPosition } as const;
  const posterWebp = resolvedPoster ? heroWebp(resolvedPoster) : null;
  const mobileWebp = resolvedPosterMobile ? heroWebp(resolvedPosterMobile) : null;
  const videoPoster =
    src && resolvedVideoMobile && src === resolvedVideoMobile && resolvedPosterMobile
      ? resolvedPosterMobile
      : resolvedPoster || undefined;

  return (
    <div className="absolute inset-0 -z-20 overflow-hidden">
      <picture>
        {resolvedPosterMobile ? (
          <>
            {mobileWebp ? <source media="(max-width: 640px)" srcSet={mobileWebp} type="image/webp" /> : null}
            <source
              media="(max-width: 640px)"
              srcSet={resolvedPosterMobile}
              type={/\.webp(\?|$)/i.test(resolvedPosterMobile) ? "image/webp" : "image/jpeg"}
            />
          </>
        ) : null}
        {posterWebp ? <source srcSet={posterWebp} type="image/webp" /> : null}
        <img
          src={resolvedPoster}
          alt=""
          width={1600}
          height={900}
          decoding="async"
          fetchPriority={priority ? "high" : "auto"}
          className={`absolute inset-0 ${imgClassName}`}
          style={posStyle}
        />
      </picture>
      {src ? (
        <video
          key={src}
          ref={videoRef}
          className={`absolute inset-0 ${imgClassName}`}
          style={posStyle}
          src={src}
          poster={videoPoster}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden
          data-nosnippet
        />
      ) : null}
    </div>
  );
}
