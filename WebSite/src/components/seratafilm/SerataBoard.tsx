"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveRefresh } from "@/lib/use-live-refresh";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Clapperboard, Scissors, Timer } from "lucide-react";
import { AuthGateCard } from "@/components/AuthGateCard";
import { useAuth } from "@/lib/auth";
import {
  COUNTDOWN_BEEP_AT_SEC,
  COUNTDOWN_LEAD_MS,
  COUNTDOWN_MP3,
  CREDITS_SKIP,
  FINAL_COUNTDOWN_MS,
  SERATA_EVENT,
  SERATA_SW_NIGHTS,
  SERATA_XMAS_NIGHTS,
  countdownParts,
  filmPoster,
  filmSynopsis,
  filmTitle,
  isSerataSwScheduleLive,
  isSerataXmasScheduleLive,
  loadSerataAccess,
  liveFilmStartMs,
  nextFilmAtMs,
} from "@/lib/seratafilm";
import {
  DEFAULT_CREDITS_DETECT,
  createCreditsProbe,
  probeCreditsOnVideo,
  type CreditsProbe,
} from "@/lib/serataCreditsDetect";
import { page } from "@/lib/site";
import { loadSerataFilmAttendance } from "@/lib/staffCard";
import { setSerataMuteBgm } from "@/lib/serata-mute-bgm";
import { cn } from "@/lib/cn";
import { FilmTicket } from "./FilmTicket";
import { useWakeLock } from "@/lib/use-wake-lock";

function Countdown({ now, target }: { now: number | null; target: number }) {
  const c = now == null ? { live: false, days: 0, hours: 0, minutes: 0, seconds: 0 } : countdownParts(target, now);
  if (c.live) {
    return <p className="font-display text-4xl text-sand sm:text-5xl">Serata in corso</p>;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="flex flex-wrap justify-center gap-3 sm:gap-5">
      {[
        { label: "giorni", v: c.days },
        { label: "ore", v: c.hours },
        { label: "min", v: c.minutes },
        { label: "sec", v: c.seconds },
      ].map((x) => (
        <div key={x.label} className="min-w-[4.5rem] rounded-2xl bg-espresso/70 px-3 py-3 ring-1 ring-sand/15 sm:min-w-[5.5rem]">
          <p className="font-display text-3xl lining-nums text-sand sm:text-4xl">{now == null ? "--" : pad(x.v)}</p>
          <p className="mt-1 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-crema/40">{x.label}</p>
        </div>
      ))}
    </div>
  );
}

/** Regole del biglietto nelle serate dell'evento: chi entra, entro quando, cosa succede se non ti presenti. */
function TicketRules() {
  return (
    <div className="relative mx-auto mt-8 max-w-xl overflow-hidden rounded-2xl bg-gradient-to-br from-espresso/80 via-roast/70 to-espresso/80 p-5 text-left ring-1 ring-caramel/25 shadow-[0_18px_50px_-20px_rgba(226, 85, 255,0.45)]">
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-caramel/20 blur-3xl" />
      <span aria-hidden className="pointer-events-none absolute -bottom-12 -left-8 size-28 rounded-full bg-sand/10 blur-3xl" />
      <p className="relative text-[0.65rem] font-semibold uppercase tracking-[0.24em] text-caramel">Come funziona il biglietto</p>
      <ul className="relative mt-3 space-y-2.5 text-sm leading-relaxed text-crema/80">
        <li className="flex gap-3">
          <Scissors className="mt-0.5 size-4 shrink-0 text-sand drop-shadow-[0_0_8px_rgba(226, 85, 255,0.55)]" />
          <span>
            Chi ha il ruolo dell’evento su Discord può entrare qui e <strong className="text-sand">staccare la matrice</strong> per
            segnare la propria presenza, entro le <strong className="text-sand">20:45</strong> di sabato.
          </span>
        </li>
        <li className="flex gap-3">
          <Timer className="mt-0.5 size-4 shrink-0 text-ember drop-shadow-[0_0_8px_rgba(230,110,80,0.5)]" />
          <span>
            Se la stacchi e poi non resti almeno <strong className="text-sand">30 minuti</strong> nel palco, perdi{" "}
            <strong className="text-ember">10.000 crediti</strong> dell’evento.
          </span>
        </li>
      </ul>
    </div>
  );
}

function requestFs(el: HTMLElement | null) {
  if (!el) return;
  const anyEl = el as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => void;
  };
  try {
    if (document.fullscreenElement) return;
    if (anyEl.requestFullscreen) void anyEl.requestFullscreen().catch(() => {});
    else anyEl.webkitRequestFullscreen?.();
  } catch {
    /* ignore — browser può richiedere gesto */
  }
}

function requestVideoFs(video: HTMLVideoElement | null) {
  if (!video) return;
  const anyV = video as HTMLVideoElement & {
    webkitEnterFullscreen?: () => void;
    webkitDisplayingFullscreen?: boolean;
  };
  try {
    if (anyV.webkitDisplayingFullscreen) return;
    anyV.webkitEnterFullscreen?.();
  } catch {
    /* iOS: serve gesto */
  }
}

function exitFs() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  } catch {
    /* ignore */
  }
}

async function waitVideoReady(video: HTMLVideoElement, ms = 4_000) {
  if (video.readyState >= 2) return true;
  return await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("canplay", onReady);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onReady = () => finish(true);
    const timer = window.setTimeout(() => finish(video.readyState >= 2), ms);
    video.addEventListener("loadeddata", onReady);
    video.addEventListener("canplay", onReady);
  });
}

/** Allinea currentTime del mp3 al secondo visuale ancora da mostrare. */
function syncCountdownAudioOffset(a: HTMLAudioElement, remainingMs: number) {
  const r = Number(remainingMs);
  if (!Number.isFinite(r) || r <= 0) return;
  const n = Math.max(1, Math.min(10, Math.ceil(r / 1000)));
  const idx = 10 - n;
  const beepAt = COUNTDOWN_BEEP_AT_SEC[idx];
  if (!Number.isFinite(beepAt)) return;
  const target = Math.max(0, beepAt - 0.08);
  try {
    if (Math.abs((a.currentTime || 0) - target) > 0.35) a.currentTime = target;
  } catch {
    /* ignore */
  }
}

/** Cinema: countdown, BGM, ultimi 10s fullscreen + audio sync, autoplay, redirect a /grazie/, copertina. */
/** Data (AAAA-MM-GG) di un istante nel fuso di Roma. */
function romeDateKey(ms: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

export function SerataBoard() {
  const { ready, token } = useAuth();
  const router = useRouter();
  const [stream, setStream] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [stubTorn, setStubTorn] = useState(false);
  /* sabato a cui si riferisce la matrice letta dal bot (dopo mezzanotte e fino alle 4 è ancora quello di ieri) */
  const [stubSaturday, setStubSaturday] = useState("");
  const [canTear, setCanTear] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [filmPlaying, setFilmPlaying] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  /** Cinema a tutto schermo (CSS): non dipende dal Fullscreen API / gesto. */
  const [cinemaFs, setCinemaFs] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const autoRetryUntilRef = useRef(0);
  const redirectedRef = useRef(false);
  const fsAskedRef = useRef(false);
  const primedRef = useRef(false);
  const cdAudioRef = useRef<HTMLAudioElement | null>(null);
  const cdTriggeredRef = useRef(false);
  const cdWarmRef = useRef(false);
  const creditsProbeRef = useRef<CreditsProbe | null>(null);
  const clock = now ?? Date.now();
  const title = filmTitle(SERATA_EVENT, clock);
  const poster = filmPoster(SERATA_EVENT, clock);
  const synopsis = filmSynopsis(SERATA_EVENT, clock);
  // serata già iniziata (entro 4 ore): il countdown resta a zero e il film si può avviare
  const liveStart = now == null ? null : liveFilmStartMs(SERATA_EVENT, now);
  const target = liveStart ?? nextFilmAtMs(SERATA_EVENT, clock);
  const leftMs = now == null ? Number.POSITIVE_INFINITY : Math.max(0, target - now);
  const inFinal10 = now != null && leftMs > 0 && leftMs <= FINAL_COUNTDOWN_MS;
  const inCountdownLead = now != null && leftMs > 0 && leftMs <= COUNTDOWN_LEAD_MS;
  const isLive = now != null && leftMs <= 0;
  /* schermo sempre acceso negli ultimi 15 minuti prima del film e durante la proiezione */
  useWakeLock(isLive || filmPlaying || (Number.isFinite(leftMs) && leftMs > 0 && leftMs <= 15 * 60 * 1000));
  const finalSec = Math.max(0, Math.ceil(leftMs / 1000));

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const tick = () => {
      if (!alive) return;
      const n = Date.now();
      setNow(n);
      const live = liveFilmStartMs(SERATA_EVENT, n);
      const at = live ?? nextFilmAtMs(SERATA_EVENT, n);
      const left = Math.max(0, at - n);
      // 250ms nel countdown e subito dopo lo zero (auto-start); altrimenti 1s
      const ms = (left > 0 && left <= COUNTDOWN_LEAD_MS) || (live != null && n - live < 3_000) ? 250 : 1_000;
      timer = window.setTimeout(tick, ms);
    };
    tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  // Audio countdown.mp3 sincronizzato col “10…1” (parity sfCountdownSync3)
  useEffect(() => {
    if (!ready) return;
    const ensure = () => {
      if (cdAudioRef.current) return cdAudioRef.current;
      try {
        const a = new Audio(COUNTDOWN_MP3);
        a.preload = "auto";
        a.load();
        cdAudioRef.current = a;
        return a;
      } catch {
        return null;
      }
    };

    const warm = () => {
      if (cdWarmRef.current) return;
      const a = ensure();
      if (!a) return;
      cdWarmRef.current = true;
      try {
        a.load();
      } catch {
        /* ignore */
      }
      void fetch(COUNTDOWN_MP3, { cache: "force-cache", credentials: "same-origin" }).catch(() => {});
    };

    const tryPlay = (remaining: number) => {
      if (cdTriggeredRef.current) return;
      const a = ensure();
      if (!a) return;
      warm();
      if (remaining < COUNTDOWN_LEAD_MS - 250) syncCountdownAudioOffset(a, remaining);
      else {
        try {
          a.currentTime = 0;
        } catch {
          /* ignore */
        }
      }
      const mark = () => {
        cdTriggeredRef.current = true;
      };
      a.addEventListener("playing", mark, { once: true });
      const p = a.play();
      if (p && typeof p.then === "function") {
        p.then(mark).catch(() => {
          /* retry via tick / fast guard */
        });
      }
    };

    const tick = () => {
      const filmAt = nextFilmAtMs(SERATA_EVENT, Date.now());
      const remaining = filmAt - Date.now();
      if (remaining <= 0) {
        try {
          cdAudioRef.current?.pause();
        } catch {
          /* ignore */
        }
        return;
      }
      if (remaining <= 180_000) warm();
      else ensure();
      if (remaining <= COUNTDOWN_LEAD_MS) tryPlay(remaining);
    };

    tick();
    const id = window.setInterval(tick, 1_000);
    // Guard vicino allo zero: retry play se autoplay ha fallito (250ms basta)
    const fast = window.setInterval(() => {
      if (cdTriggeredRef.current) return;
      const remaining = nextFilmAtMs(SERATA_EVENT, Date.now()) - Date.now();
      if (remaining <= 0) return;
      if (remaining <= 28_000 && remaining <= COUNTDOWN_LEAD_MS) {
        tick();
        tryPlay(remaining);
      }
    }, 250);

    return () => {
      window.clearInterval(id);
      window.clearInterval(fast);
      try {
        cdAudioRef.current?.pause();
      } catch {
        /* ignore */
      }
    };
  }, [ready]);

  // Reset audio se si ricarica / riparte un countdown futuro
  useEffect(() => {
    if (leftMs > COUNTDOWN_LEAD_MS + 2_000) {
      cdTriggeredRef.current = false;
      try {
        const a = cdAudioRef.current;
        if (a && !a.paused) a.pause();
      } catch {
        /* ignore */
      }
    }
    if (isLive || filmPlaying) {
      try {
        cdAudioRef.current?.pause();
      } catch {
        /* ignore */
      }
    }
  }, [leftMs, isLive, filmPlaying]);

  const pullAccess = useCallback(() => {
    if (!token) return Promise.resolve();
    return Promise.all([loadSerataAccess(token), loadSerataFilmAttendance(token)]).then(([r, att]) => {
      if (!r.ok) {
        // In proiezione non spegnere lo stream per un 403/rete momentaneo
        if (startedRef.current) return;
        setErr(r.message);
        setStream("");
        return;
      }
      setErr("");
      if (att.ok) {
        setStubTorn(Boolean(att.data.stubTorn || att.data.willAttend));
        setCanTear(Boolean(att.data.editable));
        setStubSaturday(String((att.data as { saturdayKey?: string | null }).saturdayKey || ""));
      }
      const next = String(r.filmStreamUrl || "").trim();
      if (!next) return;
      setStream((prev) => {
        // Ogni access firma un token nuovo: rimontare <video> (key/src) esce dal fullscreen e blocca.
        if (startedRef.current && prev) return prev;
        return next;
      });
    });
  }, [token]);

  useEffect(() => {
    if (!ready || !token) {
      setStream("");
      return;
    }
    let alive = true;
    setLoading(true);
    setErr("");
    void pullAccess().finally(() => {
      if (alive) setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [ready, token, pullAccess]);

  // Niente poll mentre il film gira: focus/visibility + URL firmato = kill playback
  useLiveRefresh(pullAccess, {
    intervalMs: 120_000,
    enabled: ready && Boolean(token) && !filmPlaying,
    boot: false,
    topics: ["serata"],
  });

  const goThanks = useCallback(() => {
    if (redirectedRef.current) return;
    redirectedRef.current = true;
    setCinemaFs(false);
    exitFs();
    router.push(page("/seratafilm/grazie/"));
  }, [router]);

  const enterCinema = useCallback(() => {
    setCinemaFs(true);
    requestFs(stageRef.current);
    requestVideoFs(videoRef.current);
  }, []);

  const startFilm = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !stream || startedRef.current) return false;
    enterCinema();
    await waitVideoReady(v);
    startedRef.current = true;
    setFilmPlaying(true);
    v.controls = true;
    /* Già in play muted dal prime countdown → basta unmute. */
    if (!v.paused) {
      try {
        v.muted = false;
      } catch {
        /* ignore */
      }
      enterCinema();
      return true;
    }
    try {
      v.muted = false;
      await v.play();
      enterCinema();
      return true;
    } catch {
      /* Autoplay con audio bloccato: muted → play → unmute (policy browser). */
      try {
        v.muted = true;
        await v.play();
        try {
          v.muted = false;
        } catch {
          /* resta muted se il browser lo impone */
        }
        enterCinema();
        return true;
      } catch {
        startedRef.current = false;
        setFilmPlaying(false);
        return false;
      }
    }
  }, [stream, enterCinema]);

  /* Ultimi 10s: cinema CSS + prime muted sotto la copertina (sblocca autoplay a T=0). */
  useEffect(() => {
    if (!stream || !token) return;
    if (leftMs > FINAL_COUNTDOWN_MS) {
      fsAskedRef.current = false;
      primedRef.current = false;
      return;
    }
    if (inFinal10) {
      enterCinema();
      if (!fsAskedRef.current) {
        fsAskedRef.current = true;
        requestFs(stageRef.current);
      }
      const v = videoRef.current;
      if (v && !primedRef.current && !startedRef.current) {
        primedRef.current = true;
        void (async () => {
          try {
            await waitVideoReady(v, 6_000);
            if (startedRef.current) return;
            v.muted = true;
            await v.play();
            v.pause();
            try {
              v.currentTime = 0;
            } catch {
              /* ignore */
            }
            /* Play+pause muted sblocca l’autoplay a T=0 senza consumare i primi secondi. */
          } catch {
            primedRef.current = false;
          }
        })();
      }
    }
  }, [inFinal10, leftMs, stream, token, enterCinema]);

  /* A serata live: avvio subito + retry brevi se play fallisce / stream non pronto. */
  useEffect(() => {
    if (!stream || !token || !isLive || startedRef.current) return;
    if (!autoRetryUntilRef.current) {
      autoRetryUntilRef.current = Date.now() + 12_000;
    }
    let alive = true;
    const attempt = async () => {
      if (!alive || startedRef.current) return;
      const ok = await startFilm();
      if (ok || !alive || startedRef.current) return;
      if (Date.now() < autoRetryUntilRef.current) {
        timer = window.setTimeout(() => {
          void attempt();
        }, 400);
      }
    };
    let timer = window.setTimeout(() => {
      void attempt();
    }, 50);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isLive, stream, token, startFilm]);

  /* Qualsiasi tap in lead/finale armi il Fullscreen API (gesto utente). */
  useEffect(() => {
    if (!inCountdownLead && !inFinal10 && !(isLive && !filmPlaying)) return;
    const arm = () => {
      enterCinema();
      requestFs(stageRef.current);
    };
    window.addEventListener("pointerdown", arm, { capture: true });
    return () => window.removeEventListener("pointerdown", arm, { capture: true });
  }, [inCountdownLead, inFinal10, isLive, filmPlaying, enterCinema]);

  useEffect(() => {
    if (!cinemaFs && !inFinal10 && !(isLive && filmPlaying)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [cinemaFs, inFinal10, isLive, filmPlaying]);

  /* Detector titoli di coda: campiona frame mentre il film è in play. */
  useEffect(() => {
    if (!CREDITS_SKIP.enabled || !filmPlaying) {
      if (!filmPlaying) {
        setShowCredits(false);
        creditsProbeRef.current = null;
      }
      return;
    }
    if (!creditsProbeRef.current) {
      creditsProbeRef.current = createCreditsProbe(DEFAULT_CREDITS_DETECT);
    }
    const probe = creditsProbeRef.current;
    if (!probe) return;

    let alive = true;
    const tick = () => {
      if (!alive) return;
      const v = videoRef.current;
      if (!v || v.paused || v.ended) {
        timer = window.setTimeout(tick, DEFAULT_CREDITS_DETECT.sampleEveryMs);
        return;
      }
      const dur = Number(v.duration);
      const t = Number(v.currentTime);
      const fallback =
        Number.isFinite(dur) &&
        Number.isFinite(t) &&
        dur > 30 &&
        t + 0.2 >= Math.max(0, dur - CREDITS_SKIP.fromEndSeconds);
      const hit = probeCreditsOnVideo(v, probe, DEFAULT_CREDITS_DETECT, { forceFallback: fallback });
      setShowCredits(Boolean(hit));
      if (Number.isFinite(dur) && dur > 0 && t >= dur - 0.4) {
        goThanks();
        return;
      }
      timer = window.setTimeout(tick, DEFAULT_CREDITS_DETECT.sampleEveryMs);
    };
    let timer = window.setTimeout(tick, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [filmPlaying, goThanks]);

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = Number(v.currentTime);
    const dur = Number(v.duration);
    if (Number.isFinite(dur) && dur > 0 && t >= dur - 0.4) {
      goThanks();
    }
  };

  const showPlayer = Boolean(stream && token && !err);
  const coverVisible = showPlayer && !filmPlaying;
  const muteSiteBgm = filmPlaying || isLive || inCountdownLead || inFinal10;

  /* Usa musica globale (sito / evento SW): silenziala solo in countdown o durante il film. */
  useEffect(() => {
    setSerataMuteBgm(muteSiteBgm);
    return () => setSerataMuteBgm(false);
  }, [muteSiteBgm]);

  const stageCinema = cinemaFs || inFinal10 || (isLive && filmPlaying);

  return (
    <section className="mx-auto max-w-4xl px-6 pb-24">
      <motion.div
        initial={false}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-[2rem] bg-gradient-to-b from-caramel/15 to-roast p-6 ring-1 ring-sand/15 shadow-[0_30px_80px_-30px_rgba(226, 85, 255,0.4)] sm:p-10"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(ellipse_at_top,rgba(226, 85, 255,0.25),transparent_70%)]" />
        <div className="relative text-center">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.28em] text-caramel">
            <Clapperboard className="size-3.5" /> Serata film
          </p>
          <h2 className="mt-4 font-display text-4xl font-semibold sm:text-5xl">
            Prossima serata: <span className="italic text-sand">{title}</span>
          </h2>
          {synopsis ? <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-crema/70 sm:text-base">{synopsis}</p> : null}
          {now != null && poster ? (
            <FilmTicket
              title={title}
              poster={poster}
              atMs={target}
              token={token}
              /* la matrice vale solo se è della serata mostrata (prima, dopo mezzanotte il biglietto del sabato
                 dopo risultava già staccato con la matrice di ieri) */
              stubTorn={stubTorn && (!stubSaturday || stubSaturday === romeDateKey(target))}
              canTear={canTear && (!stubSaturday || stubSaturday === romeDateKey(target))}
              onTorn={() => {
                setStubTorn(true);
                setCanTear(false);
              }}
            />
          ) : null}
          {now != null && isSerataSwScheduleLive(now) && !isSerataXmasScheduleLive(now) ? <TicketRules /> : null}
          <div className="mt-8">
            <Countdown now={now} target={target} />
          </div>
          {now != null &&
          ((isSerataXmasScheduleLive(now) && SERATA_XMAS_NIGHTS.length) ||
            (isSerataSwScheduleLive(now) && !isSerataXmasScheduleLive(now) && SERATA_SW_NIGHTS.length)) ? (
            <ul className="mx-auto mt-8 grid max-w-3xl gap-2 text-left sm:grid-cols-2">
              {(isSerataXmasScheduleLive(now) ? SERATA_XMAS_NIGHTS : SERATA_SW_NIGHTS).map((n) => {
                const active = n.title === title;
                return (
                  <li
                    key={n.id}
                    className={cn(
                      "flex items-center gap-3 rounded-2xl bg-espresso/45 p-2.5 ring-1 ring-sand/10",
                      active && "ring-caramel/40",
                    )}
                  >
                    <img src={n.poster} alt="" className="h-16 w-11 shrink-0 rounded-md object-cover" />
                    <div className="min-w-0">
                      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-crema/45">
                        {n.date.slice(8)}/{n.date.slice(5, 7)} · 21:00
                      </p>
                      <p className={cn("truncate text-sm font-medium", active ? "text-sand" : "text-crema/85")}>{n.title}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <div className="relative mt-10">
          {!ready || loading ? (
            <div className="h-48 animate-pulse rounded-2xl bg-espresso/50" />
          ) : !token ? (
            <AuthGateCard
              title="Sblocca l’accesso"
              text="Accedi con Discord per verificare l’accesso alla serata film."
              why="Serve il login Discord per lo streaming."
            />
          ) : err ? (
            <div className="rounded-2xl bg-ember/10 p-6 text-center ring-1 ring-ember/25">
              <p className="font-semibold text-ember">
                {/20:45|fine serata|chiusura dell|serata film/i.test(err) ? "Pagina chiusa per la serata" : "Accesso negato"}
              </p>
              <p className="mt-2 text-sm text-crema/70">{err}</p>
            </div>
          ) : showPlayer ? (
            <>
            {stageCinema ? <div className="aspect-video w-full" aria-hidden /> : null}
            <div
              ref={stageRef}
              className={cn(
                "relative overflow-hidden bg-black ring-1 ring-sand/20",
                stageCinema
                  ? "fixed inset-0 z-[80] rounded-none ring-0"
                  : "rounded-2xl",
              )}
            >
              <video
                ref={videoRef}
                className={cn("w-full bg-black", stageCinema ? "h-full object-contain" : "aspect-video")}
                playsInline
                preload="auto"
                poster={poster}
                src={stream || undefined}
                controls={filmPlaying && !inFinal10}
                onPlay={() => {
                  /* Ignora il prime muted sotto countdown: altrimenti toglie la copertina troppo presto. */
                  if (inFinal10 && !startedRef.current) return;
                  startedRef.current = true;
                  setFilmPlaying(true);
                }}
                onEnded={goThanks}
                onTimeUpdate={onTimeUpdate}
              />

              {inFinal10 ? (
                <div
                  className="absolute inset-0 z-30 flex items-center justify-center bg-ink/95"
                  aria-live="assertive"
                  onClick={enterCinema}
                >
                  <p className="font-display text-[min(40vw,12rem)] font-semibold leading-none text-sand tabular-nums drop-shadow-[0_0_40px_rgba(226, 85, 255,0.45)]">
                    {finalSec}
                  </p>
                </div>
              ) : null}

              {/* Copertina finché non parte la proiezione (click solo a serata iniziata / fallback autoplay) */}
              {coverVisible && !inFinal10 ? (
                <div
                  className={cn(
                    "absolute inset-0 z-10 flex flex-col items-center justify-center overflow-hidden",
                    isLive ? "cursor-pointer" : "cursor-default",
                  )}
                  role={isLive ? "button" : undefined}
                  tabIndex={isLive ? 0 : undefined}
                  onClick={() => {
                    if (isLive) void startFilm();
                  }}
                  onKeyDown={(e) => {
                    if (isLive && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      void startFilm();
                    }
                  }}
                  aria-label={isLive ? `Avvia ${title}` : undefined}
                >
                  <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
                  <span className="absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/40 to-ink/30" />
                </div>
              ) : null}

              {/* Solo a fine film, dentro il frame video (sopra i controlli nativi). */}
              {showCredits && CREDITS_SKIP.enabled && filmPlaying && !coverVisible ? (
                <button
                  type="button"
                  onClick={goThanks}
                  className={cn(
                    "pointer-events-auto absolute bottom-16 right-3 z-20 rounded-full bg-espresso/95 px-4 py-2 text-sm font-semibold text-sand",
                    "shadow-lg ring-1 ring-sand/35 backdrop-blur-md hover:bg-caramel/35 sm:bottom-14 sm:right-4",
                  )}
                >
                  {CREDITS_SKIP.label}
                </button>
              ) : null}
            </div>
            </>
          ) : (
            <p className="text-center text-sm text-crema/50">Stream non disponibile al momento.</p>
          )}
        </div>
      </motion.div>
    </section>
  );
}
