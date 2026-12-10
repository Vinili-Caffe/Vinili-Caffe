"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCircle2, Download, Keyboard, Monitor, Music, PictureInPicture2, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { BTN_PRIMARY_LG, PANEL } from "@/lib/ui";
import { isDesktopApp } from "@/lib/desktop-app";
import { DesktopAppGallery } from "./DesktopAppGallery";
import {
  DESKTOP_LINUX_APPIMAGE_URL,
  DESKTOP_LINUX_DEB_URL,
  DESKTOP_MAC_APPLE_URL,
  DESKTOP_MAC_INTEL_URL,
  DESKTOP_STORE_LIVE,
  DESKTOP_STORE_URL,
  DESKTOP_WIN_URL,
} from "@/lib/desktop-download";

const WIN_URL = DESKTOP_WIN_URL;
const STORE_LIVE = DESKTOP_STORE_LIVE;
const STORE_URL = DESKTOP_STORE_URL;
/** Sticker ufficiale «Scarica da Microsoft» (lo fornisce Microsoft, va usato così com'è). */
const STORE_BADGE = "https://get.microsoft.com/images/it%20dark.svg";
const MAC_APPLE_URL = DESKTOP_MAC_APPLE_URL;
const MAC_INTEL_URL = DESKTOP_MAC_INTEL_URL;
const LINUX_DEB_URL = DESKTOP_LINUX_DEB_URL;
const LINUX_APPIMAGE_URL = DESKTOP_LINUX_APPIMAGE_URL;

type Os = "windows" | "mac" | "linux" | "phone" | null;

function detectOs(): Os {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "phone";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Linux|X11/i.test(ua)) return "linux";
  return null;
}

const FEATURES = [
  { icon: Bell, title: "Notifiche anche a finestra chiusa", text: "Ticket, menzioni, voti ed eventi arrivano come notifiche del computer, e scegli tu quali ricevere." },
  { icon: Music, title: "Musica sempre a portata", text: "Play e pausa coi tasti della tastiera, da Ctrl+Alt+M o dall'anteprima nella barra di Windows, anche mentre sei in gioco." },
  { icon: PictureInPicture2, title: "Mini lettore", text: "Un lettorino sempre in primo piano con il disco e i comandi, oppure tutto il sito in piccolo." },
  { icon: Sparkles, title: "Su Discord si vede", text: "Il tuo profilo mostra cosa stai guardando: Rewind, giochi del giorno, serata film." },
  { icon: Keyboard, title: "Sempre aggiornata", text: "Si aggiorna da sola, e con Ctrl+Alt+V la apri o la nascondi al volo." },
];

/** «Vinili sul computer»: scarica l'app per Windows, Mac e Linux. */
export function DesktopAppDownload() {
  const [os, setOs] = useState<Os>(null);
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    setOs(detectOs());
    setInApp(isDesktopApp());
  }, []);

  return (
    <div className="mx-auto max-w-2xl px-6 pb-24">
      <div className={cn(PANEL, "relative overflow-hidden p-6 sm:p-8")}>
        {/* bagliore caldo dietro al titolo */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-[radial-gradient(circle,rgba(226, 85, 255,0.28),transparent_65%)] blur-2xl"
        />
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-caramel/30 to-ember/20 text-caramel ring-1 ring-sand/25 shadow-[0_12px_30px_-12px_rgba(226, 85, 255,0.45)]">
            <Monitor className="size-7" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-crema/8 px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-sand ring-1 ring-sand/20">
              Per il computer
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold text-crema sm:text-3xl">
              Vinili <span className="bg-gradient-to-r from-caramel to-ember bg-clip-text italic text-transparent">sul tuo PC</span>
            </h2>
          </div>
        </div>

        <p className="relative mt-5 text-crema/75">
          Un&apos;app vera, leggerissima: il sito in una finestra sua, con l&apos;icona vicino all&apos;orologio e qualche comodità in più.
        </p>

        <DesktopAppGallery />

        <ul className="relative mt-6 grid gap-3 sm:grid-cols-2">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3 rounded-2xl bg-crema/[0.04] p-3.5 ring-1 ring-sand/10">
              <Icon className="mt-0.5 size-5 shrink-0 text-caramel" aria-hidden />
              <span>
                <span className="block text-sm font-semibold text-crema">{title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-crema/55">{text}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="relative mt-7">
          {inApp ? (
            <p className="flex items-start gap-2 text-crema/80">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" aria-hidden />
              Sei già nell&apos;app per computer. Le impostazioni le trovi col tasto destro sull&apos;icona vicino all&apos;orologio.
            </p>
          ) : os === "mac" ? (
            <>
              <div className="flex flex-wrap gap-3">
                <a href={MAC_APPLE_URL} download className={cn(BTN_PRIMARY_LG, "inline-flex items-center gap-2")}>
                  <Download className="size-5" aria-hidden /> Scarica per Mac
                </a>
                <a
                  href={MAC_INTEL_URL}
                  download
                  className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-crema ring-1 ring-sand/25 transition hover:bg-crema/8"
                >
                  Mac con Intel
                </a>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-crema/45">
                «Scarica per Mac» è per i Mac con chip Apple (dal 2020 in poi); per i Mac più vecchi scegli «Mac con Intel». Al
                primo avvio fai clic col tasto destro sull&apos;app e poi «Apri».
              </p>
            </>
          ) : os === "linux" ? (
            <>
              <a href={LINUX_DEB_URL} download className={cn(BTN_PRIMARY_LG, "inline-flex items-center gap-2")}>
                <Download className="size-5" aria-hidden /> Scarica per Linux
              </a>
              <p className="mt-3 text-xs leading-relaxed text-crema/45">
                Per Ubuntu, Debian, Linux Mint e simili. Per le altre distribuzioni c&apos;è la{" "}
                <a href={LINUX_APPIMAGE_URL} className="text-caramel underline underline-offset-2 hover:text-sand">
                  versione AppImage
                </a>
                .
              </p>
            </>
          ) : os === "phone" ? (
            <p className="text-sm text-crema/65">
              L&apos;app per computer si scarica dal PC. Sul telefono puoi installare il sito come app con i passaggi qui sopra.
            </p>
          ) : (
            STORE_LIVE ? (
              <>
                <a
                  href={STORE_URL}
                  target="_blank"
                  rel="noopener"
                  className="inline-block rounded-md transition duration-200 hover:-translate-y-0.5 hover:drop-shadow-[0_10px_24px_rgba(226, 85, 255,0.35)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-caramel"
                >
                  <img src={STORE_BADGE} alt="Scarica dal Microsoft Store" width={200} height={55} className="h-[55px] w-auto" />
                </a>
                <p className="mt-3 text-xs leading-relaxed text-crema/45">
                  Gratis, si aggiorna da sola. Preferisci senza Store?{" "}
                  <a href={WIN_URL} download className="text-caramel underline underline-offset-2 hover:text-sand">
                    Scarica l&apos;installabile
                  </a>{" "}
                  (Windows potrebbe chiederti «Esegui comunque»).
                </p>
              </>
            ) : (
              <>
                <a href={WIN_URL} download className={cn(BTN_PRIMARY_LG, "inline-flex items-center gap-2")}>
                  <Download className="size-5" aria-hidden /> Scarica per Windows
                </a>
                <p className="mt-3 text-xs leading-relaxed text-crema/45">
                  Pesa meno di 3 MB. Al primo avvio Windows potrebbe mostrare «Windows ha protetto il PC»: clicca «Ulteriori informazioni» e poi «Esegui comunque».
                </p>
              </>
            )
          )}
          {!inApp && (
            /* chi scarica per un altro computer (es. da Windows per il Mac di casa) */
            <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-sand/10 pt-4 text-xs text-crema/45">
              <span className="font-semibold uppercase tracking-[0.14em] text-sand/70">Altri sistemi</span>
              {[
                { href: STORE_LIVE ? STORE_URL : WIN_URL, label: "Windows", ext: STORE_LIVE },
                { href: MAC_APPLE_URL, label: "Mac (chip Apple)" },
                { href: MAC_INTEL_URL, label: "Mac (Intel)" },
                { href: LINUX_DEB_URL, label: "Linux .deb" },
                { href: LINUX_APPIMAGE_URL, label: "AppImage" },
              ].map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  {...(l.ext ? { target: "_blank", rel: "noopener" } : { download: true })}
                  className="text-crema/65 underline decoration-sand/30 underline-offset-2 transition hover:text-caramel hover:decoration-caramel"
                >
                  {l.label}
                </a>
              ))}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
