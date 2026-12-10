"use client";

import { useEffect, useState } from "react";
import { ApiOutageBanner } from "./ApiOutageBanner";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";
import { SponsorAd } from "./SponsorAd";
import { SkipToContent } from "./SkipToContent";
import { useDeviceFx } from "./effects/DeviceFxProvider";
import { ScrollProgress } from "./magicui/scroll-progress";
import { EventoChromeProvider } from "./evento/EventoChrome";
import { EVENTO_CHROME_BYPASS } from "@/lib/evento-starwars";
import { SiteMotionRoot } from "./motion/SiteMotionRoot";
import { isDiscordActivity } from "@/lib/discordActivity";
import { ActivityRouteBar } from "@/components/music-quiz/ActivityRouteBar";
import { ActivityLiveBar } from "@/components/music-quiz/ActivityLiveBar";
import { QuizBackButton } from "./QuizBackButton";
import { useRegisterShellChrome, type SiteShellChrome } from "./ShellRoot";
import { useSitePathname } from "@/lib/locale-path";

function RichScrollProgress() {
  const { caps } = useDeviceFx();
  if (!caps.scrollChrome) return null;
  return <ScrollProgress className="top-0" />;
}

/**
 * Navbar + footer del sito (la parte che cambia con la pagina).
 * Provider, musica, effetti, notifiche e servizi stanno nel guscio fisso (ShellRoot, nel layout):
 * qui la pagina dice solo che guscio vuole.
 * `chrome="evento"`: stesse shell, link nav/footer = pagine evento + BGM SW.
 * `chrome="app"`: solo i servizi del sito (login, notifiche, errori…), senza navbar, footer, sponsor e musica:
 * la pagina disegna da sé il proprio guscio (dashboard del bot).
 * `chrome="activity"` / auto su discordsays: solo Music Quiz, niente nav/footer/sponsor/consent.
 */
export function SiteShell({
  children,
  chrome = "site",
}: {
  children: React.ReactNode;
  chrome?: SiteShellChrome;
}) {
  useRegisterShellChrome(chrome);
  const pathname = useSitePathname() || "/";
  const [activityHost, setActivityHost] = useState(false);
  useEffect(() => {
    const on = isDiscordActivity();
    setActivityHost(on);
    if (on) document.documentElement.dataset.vcActivity = "1";
    else delete document.documentElement.dataset.vcActivity;
  }, []);

  const mode: SiteShellChrome = activityHost ? "activity" : chrome;
  const evento = mode === "evento" && EVENTO_CHROME_BYPASS;
  const app = mode === "app";
  const activity = mode === "activity";
  const bare = app || activity;
  /* Cormorant/Great Vibes solo marketing (+ vetrina): dashboard/activity usano Inter. */
  const path = pathname.replace(/^\/(en|es)(?=\/)/, "");
  const displayFonts = !bare || path.startsWith("/vetrina");

  useEffect(() => {
    const el = document.documentElement;
    el.dataset.vcChrome = mode;
    el.dataset.vcFonts = displayFonts ? "display" : "compact";
  }, [mode, displayFonts]);

  return (
    <SiteMotionRoot smoothScroll={!bare}>
      <EventoChromeProvider active={evento}>
        {!bare ? <RichScrollProgress /> : null}
        {!activity ? <ApiOutageBanner /> : null}
        {activity ? (
          <>
            <SkipToContent />
            <main id="vc-main" className="min-h-dvh bg-espresso text-crema">
              <ActivityRouteBar />
              <ActivityLiveBar />
              {children}
            </main>
          </>
        ) : app ? (
          children
        ) : (
          <>
            <SkipToContent />
            {!evento ? <SponsorAd /> : null}
            <Navbar />
            <QuizBackButton />
            {/* alto almeno quanto lo schermo: il footer parte sotto e non "salta" mentre la pagina carica (CLS) */}
            <main id="vc-main" className="min-h-dvh">{children}</main>
            <Footer />
          </>
        )}
      </EventoChromeProvider>
    </SiteMotionRoot>
  );
}
