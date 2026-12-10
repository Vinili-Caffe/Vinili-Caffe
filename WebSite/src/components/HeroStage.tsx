"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { animate, motion, useMotionValue } from "motion/react";
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe";
import { useInViewFx } from "@/lib/use-in-view-fx";
import { useFxCap, useRichFx } from "@/components/effects/DeviceFxProvider";
import { isGeckoEngine } from "@/lib/device-fx";
import { DISCORD_INVITE } from "@/lib/site";
import { useI18n } from "@/lib/i18n";
import { getVinylMusicApi, subscribeVinylMusic } from "@/lib/vinyl-music-bus";
import { loadStatsBundle } from "@/lib/stats";
import { VinylRecord } from "@/components/VinylRecord";
import { Magnet } from "@/components/react-bits";
import { AvatarCircles } from "@/components/ui/avatar-circles";
import { cn } from "@/lib/cn";

const ease = [0.22, 1, 0.36, 1] as const;
const SEC_PER_REV = 60 / 33.333;
const ARM_OFF = -26;
const ARM_ON = 0;
const SCRUB_TIME_GAIN = 2.2;
const SCRUB_MIN_RADIUS = 0.12;
const SCRUB_MOVE_PX = 8;

/* finché arriva l'icona vera (o se non carica): il vinile del marchio, già scaricato dalla home (discord-still.png non esisteva più) */
const GUILD_ICON_FALLBACK = "/logo-disco-80.webp";
/* simbolo animato (solchi che girano), sempre */
const BADGE_ANIMATED = "/logo-animato-80.webp";

function pointerAngle(clientX: number, clientY: number, rect: DOMRect) {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return Math.atan2(clientY - cy, clientX - cx);
}

function unwrapDelta(from: number, to: number) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function pointerRadiusRatio(clientX: number, clientY: number, rect: DOMRect) {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const r = Math.min(rect.width, rect.height) / 2 || 1;
  return Math.hypot(clientX - cx, clientY - cy) / r;
}

function ChatBubble({
  className,
  delay = 0,
  large,
  live = false,
}: {
  className?: string;
  delay?: number;
  large?: boolean;
  live?: boolean;
}) {
  const reduce = useReducedMotionSafe();
  /* live = continuous + in-view dal parent; Gecko resta escluso a monte */
  const bob = !reduce && live;
  return (
    <motion.div
      aria-hidden
      className={cn(
        "rounded-[1.1rem] rounded-br-md",
        "bg-[linear-gradient(145deg,#5b3d8f_0%,#33205a_48%,#1d1238_100%)]",
        "shadow-[0_14px_28px_-12px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-2px_4px_rgba(0,0,0,0.35)]",
        "ring-1 ring-[#e255ff]/25",
        large ? "px-4 py-3" : "px-3 py-2",
        className,
      )}
      animate={bob ? { transform: ["translateY(0px)", "translateY(-4px)", "translateY(0px)"] } : { transform: "translateY(0px)" }}
      transition={bob ? { duration: 3.2 + delay, delay, repeat: Infinity, ease: "easeInOut" } : { duration: 0 }}
    >
      <span className={cn("flex", large ? "gap-1.5" : "gap-1")}>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={cn("rounded-full bg-white/55", large ? "size-1.5" : "size-1")}
            style={{ boxShadow: "0 0.5px 0 rgba(0,0,0,0.35)" }}
          />
        ))}
      </span>
    </motion.div>
  );
}

/**
 * Card hero: look promo + braccio apri/chiudi + scrub piatto (come Turntable).
 */
export function HeroStage({ className }: { className?: string }) {
  const { t } = useI18n();
  const reduce = useReducedMotionSafe();
  const richFx = useRichFx();
  const orbs = useFxCap("orbs");
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInViewFx(rootRef, { rootMargin: "15% 0px", threshold: 0.05 });
  const [gecko, setGecko] = useState(false);
  useEffect(() => setGecko(isGeckoEngine()), []);
  const liveFx = !reduce && richFx && !gecko && inView;
  const vinyl = useSyncExternalStore(subscribeVinylMusic, getVinylMusicApi, () => null);
  const playing = Boolean(vinyl?.on);
  const playingRef = useRef(playing);

  const [draggingArm, setDraggingArm] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [guildIcon, setGuildIcon] = useState(BADGE_ANIMATED);
  const [faces, setFaces] = useState<{ name: string; avatarUrl?: string }[]>([]);
  const draggingArmRef = useRef(false);
  const scrubbingRef = useRef(false);
  const armAngle = useMotionValue(ARM_OFF);
  const platterRotate = useMotionValue(0);
  const spinSpeed = useRef(0);
  const dragStart = useRef({ x: 0, angle: ARM_OFF });
  const platterEl = useRef<HTMLDivElement>(null);
  const scrubStart = useRef({
    lastRad: 0,
    hasAngle: false,
    deg: 0,
    audio: 0,
    moved: false,
    pendingSeek: 0,
    turns: 0,
    /* scratch con inerzia: velocità del piatto (gradi/ms) e ultimo movimento */
    vel: 0,
    lastT: 0,
  });
  const platterTap = useRef<{ active: boolean; x: number; y: number; audio: number } | null>(null);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    let alive = true;
    /* Un solo bundle (condiviso con LiveStats): invite + extra, niente 2° round-trip. */
    loadStatsBundle("")
      .then(({ extra, invite }) => {
        if (!alive) return;
        void invite; /* il simbolino resta il logo animato di Vinili: dall'invito non serve l'icona */
        if (!extra) return;
        const seen = new Set<string>();
        const out: { name: string; avatarUrl?: string }[] = [];
        const push = (name: string, avatarUrl?: string) => {
          const k = name.trim();
          if (!k || seen.has(k)) return;
          seen.add(k);
          out.push({ name: k, avatarUrl });
        };
        for (const m of extra.boostHoverMembers || []) push(m.name, m.avatarUrl);
        for (const g of extra.staffHoverGroups || []) {
          for (const m of g.members || []) push(m.name, m.avatarUrl);
        }
        setFaces(out.slice(0, 8));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (draggingArmRef.current || scrubbingRef.current) return;
    /* a riposo gira piano (si vede che è un vinile), con la musica a 33 giri pieni */
    const target = playing ? 1 : 0.3;
    const from = spinSpeed.current;
    /* dopo un lancio (velocità lontana da quella normale) torna con una molla, altrimenti come prima */
    const flung = Math.abs(from - target) > 1.2;
    const ctrl = animate(from, target, {
      ...(flung
        ? { type: "spring" as const, stiffness: 40, damping: 12, velocity: 0 }
        : { duration: playing ? 1.1 : 2.2, ease: playing ? ("easeOut" as const) : ([0.3, 0, 0.2, 1] as const) }),
      onUpdate: (v) => {
        spinSpeed.current = v;
      },
    });
    return () => ctrl.stop();
  }, [playing, draggingArm, scrubbing]);

  useEffect(() => {
    /* fuori schermo e senza musica non serve girare (niente lavoro a vuoto, soprattutto su Firefox) */
    if (!inView && !playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const speed = spinSpeed.current;
      const moving = !scrubbingRef.current && Math.abs(speed) > 0.001;
      if (moving) {
        const degPerMs = 360 / (SEC_PER_REV * 1000);
        platterRotate.set(platterRotate.get() + degPerMs * dt * speed);
      }
      /* fermo: niente rAF a vuoto (su Gecko teneva il main thread caldo anche a riposo) */
      if (moving || Math.abs(speed) > 0.001) raf = requestAnimationFrame(tick);
      else raf = 0;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [platterRotate, playing, inView]);

  useEffect(() => {
    if (draggingArmRef.current) return;
    animate(armAngle, playing ? ARM_ON : ARM_OFF, {
      duration: playing ? 1.2 : 0.9,
      ease,
    });
  }, [playing, draggingArm, armAngle]);

  const endArmDrag = useCallback(() => {
    if (!draggingArmRef.current) return;
    draggingArmRef.current = false;
    setDraggingArm(false);
    vinyl?.setScrubbing(false);
    const a = armAngle.get();
    const on = a > (ARM_OFF + ARM_ON) / 2;
    vinyl?.setPlaying(on);
    animate(armAngle, on ? ARM_ON : ARM_OFF, { duration: 0.35, ease });
  }, [armAngle, vinyl]);

  const beginScrub = useCallback(
    (clientX: number, clientY: number, audioT: number) => {
      if (scrubbingRef.current) return;
      scrubbingRef.current = true;
      setScrubbing(true);
      vinyl?.setScrubbing(true);
      const el = platterEl.current;
      const rect = el?.getBoundingClientRect();
      const nearHub = rect ? pointerRadiusRatio(clientX, clientY, rect) < SCRUB_MIN_RADIUS : true;
      scrubStart.current = {
        lastRad: !nearHub && rect ? pointerAngle(clientX, clientY, rect) : 0,
        hasAngle: !nearHub && !!rect,
        deg: platterRotate.get(),
        audio: audioT,
        moved: false,
        pendingSeek: audioT,
        turns: 0,
        vel: 0,
        lastT: performance.now(),
      };
    },
    [platterRotate, vinyl],
  );

  const endScrub = useCallback(() => {
    if (!scrubbingRef.current) return;
    /* lancio: il piatto continua con la velocità della mano (anche al contrario), poi la molla
       dell'effetto sotto lo riporta alla velocità normale (o a fermo se in pausa) */
    const st = scrubStart.current;
    if (st.moved && performance.now() - st.lastT < 90) {
      const normal = 360 / (SEC_PER_REV * 1000);
      spinSpeed.current = Math.max(-8, Math.min(8, st.vel / normal));
    }
    scrubbingRef.current = false;
    setScrubbing(false);
    if (scrubStart.current.moved) {
      const dur = vinyl?.getDuration() || 0;
      let t = scrubStart.current.pendingSeek;
      if (dur > 0) t = ((t % dur) + dur) % dur;
      vinyl?.seekTo(Math.max(0, t));
    }
    vinyl?.setScrubbing(false);
  }, [vinyl]);

  const endPlatterGesture = useCallback(() => {
    const tap = platterTap.current;
    platterTap.current = null;
    if (scrubbingRef.current) {
      endScrub();
      return;
    }
    if (!tap?.active) return;
    vinyl?.toggle();
  }, [endScrub, vinyl]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (draggingArmRef.current) {
        const dx = e.clientX - dragStart.current.x;
        const next = Math.max(ARM_OFF, Math.min(ARM_ON + 4, dragStart.current.angle - dx * 0.22));
        armAngle.set(next);
        const shouldPlay = next > ARM_OFF + 10;
        if (shouldPlay !== playingRef.current) vinyl?.setPlaying(shouldPlay);
        return;
      }
      const tap = platterTap.current;
      if (tap?.active && !scrubbingRef.current) {
        const dist = Math.hypot(e.clientX - tap.x, e.clientY - tap.y);
        if (dist >= SCRUB_MOVE_PX) {
          platterTap.current = null;
          beginScrub(e.clientX, e.clientY, tap.audio);
        } else {
          return;
        }
      }
      if (scrubbingRef.current) {
        const el = platterEl.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (pointerRadiusRatio(e.clientX, e.clientY, rect) < SCRUB_MIN_RADIUS) {
          scrubStart.current.hasAngle = false;
          return;
        }
        const rad = pointerAngle(e.clientX, e.clientY, rect);
        if (!scrubStart.current.hasAngle) {
          scrubStart.current.lastRad = rad;
          scrubStart.current.hasAngle = true;
          return;
        }
        const dRad = unwrapDelta(scrubStart.current.lastRad, rad);
        scrubStart.current.lastRad = rad;
        if (Math.abs(dRad) < 1e-6) return;
        {
          const now = performance.now();
          const dt = Math.max(1, now - scrubStart.current.lastT);
          const v = (dRad * 180) / Math.PI / dt;
          scrubStart.current.vel = scrubStart.current.vel * 0.6 + v * 0.4;
          scrubStart.current.lastT = now;
        }
        scrubStart.current.turns += dRad / (Math.PI * 2);
        if (Math.abs(scrubStart.current.turns) > 0.01) scrubStart.current.moved = true;
        platterRotate.set(scrubStart.current.deg + scrubStart.current.turns * 360);
        scrubStart.current.pendingSeek =
          scrubStart.current.audio + scrubStart.current.turns * SEC_PER_REV * SCRUB_TIME_GAIN;
      }
    };
    const onUp = () => {
      endArmDrag();
      endPlatterGesture();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [armAngle, beginScrub, endArmDrag, endPlatterGesture, platterRotate, vinyl]);

  const onArmPointerDown = (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    draggingArmRef.current = true;
    setDraggingArm(true);
    dragStart.current = { x: e.clientX, angle: armAngle.get() };
    vinyl?.setScrubbing(true);
  };

  const onPlatterPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const audioT = vinyl?.getCurrentTime() || 0;
    scrubStart.current.moved = false;
    platterTap.current = { active: true, x: e.clientX, y: e.clientY, audio: audioT };
  };

  return (
    <motion.div
      ref={rootRef}
      initial={reduce ? false : { opacity: 0, y: 28, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: 0.12, duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      className={cn("relative mx-auto w-full max-w-[21.5rem] sm:max-w-[25rem]", className)}
    >
      {/* Alone decorativo: classe senza blur-2xl/3xl nel parent della UI (gate opacity). */}
      {orbs ? (
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-10 -z-10 rounded-[3rem] bg-[radial-gradient(circle_at_50%_40%,rgba(226, 85, 255,0.42),transparent_62%)] opacity-90"
          style={{ filter: "blur(42px)" }}
        />
      ) : (
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-8 -z-10 rounded-[3rem] bg-[radial-gradient(circle_at_50%_40%,rgba(226, 85, 255,0.28),transparent_62%)] opacity-80"
        />
      )}

      <motion.div
        animate={liveFx ? { transform: ["translateY(0px)", "translateY(-6px)", "translateY(0px)"] } : { transform: "translateY(0px)" }}
        transition={liveFx ? { duration: 7, repeat: Infinity, ease: "easeInOut" } : { duration: 0 }}
        className={cn(
          "relative overflow-visible rounded-[1.9rem]",
          /* opaco: niente glass / backdrop-blur (matchava gate opacity 0.14) */
          "bg-[linear-gradient(155deg,#3b2270_0%,#1f1240_42%,#0b0617_100%)]",
          "p-5 shadow-[0_44px_96px_-36px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(240, 228, 255,0.14),inset_0_-2px_0_rgba(0,0,0,0.45)]",
          "ring-1 ring-[#e255ff]/25 sm:p-6",
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[1.9rem] bg-[repeating-linear-gradient(100deg,rgba(200,170,255,0.035)_0_2px,transparent_2px_9px)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[1.9rem] bg-[radial-gradient(ellipse_at_90%_0%,rgba(95,230,255,0.14),transparent_42%),radial-gradient(ellipse_at_0%_100%,rgba(226,85,255,0.16),transparent_50%)]"
        />

        <div className="relative z-[1] flex items-start justify-between gap-3">
          <a
            href={DISCORD_INVITE}
            target="_blank"
            rel="noopener"
            aria-label={t("common.discord")}
            className={cn(
              "inline-flex size-[3.15rem] items-center justify-center overflow-hidden rounded-full bg-[radial-gradient(circle_at_35%_30%,#3a1d6e,#140b28_70%)] p-1.5",
              "shadow-[0_16px_32px_-10px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.25)]",
              "ring-2 ring-[#e255ff]/35 transition-transform hover:-translate-y-0.5 active:scale-95",
            )}
          >
            { }
            <img
              key={guildIcon}
              src={guildIcon}
              alt=""
              width={56}
              height={56}
              className="size-full object-contain drop-shadow-[0_0_6px_rgba(226,85,255,0.45)]"
              onError={() => setGuildIcon(GUILD_ICON_FALLBACK)}
            />
          </a>
          <div className="pointer-events-none flex flex-col items-end gap-2 pt-0.5" aria-hidden>
            <ChatBubble className="scale-[0.88] opacity-90" delay={0.4} live={liveFx} />
            <ChatBubble large delay={0} live={liveFx} />
          </div>
        </div>

        <div className="relative mt-5">
          <div
            className={cn(
              "relative mx-auto aspect-square w-[88%] max-w-[18rem]",
              "rounded-[1.35rem]",
              "bg-[linear-gradient(135deg,#24154a_0%,#140b28_45%,#1b1036_70%,#09050f_100%)]",
              "p-[6%]",
              "shadow-[0_26px_48px_-16px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(240, 228, 255,0.12),inset_0_-12px_24px_rgba(0,0,0,0.55)]",
              "ring-1 ring-[#5fe6ff]/15",
            )}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-[1.35rem] bg-[radial-gradient(ellipse_at_25%_15%,rgba(240, 228, 255,0.14),transparent_48%)]"
            />

            {/* piatto ancorato ai bordi (inset = vecchio padding 6%): con «size-full» dentro un riquadro
                «aspect-square» Safari su iPhone non sempre ricava l'altezza e il disco diventava ovale */}
            <div
              className={cn(
                "absolute inset-[6%] rounded-full",
                "bg-[conic-gradient(#8b8f96,#e4e7eb,#7a7e85,#d6d9dd,#8b8f96,#eceff2,#7a7e85)]",
                "p-[2.4%] shadow-[0_18px_30px_-10px_rgba(0,0,0,0.9)]",
              )}
            >
              <motion.div
                ref={platterEl}
                style={{ rotate: platterRotate }}
                onPointerDown={onPlatterPointerDown}
                className={cn(
                  "relative size-full touch-none rounded-full bg-[repeating-conic-gradient(#2b2d31_0_4deg,#3a3d42_4deg_8deg)] p-[1.5%] will-change-transform outline-none",
                  scrubbing ? "cursor-grabbing" : "cursor-grab active:cursor-grabbing",
                )}
                role="button"
                tabIndex={0}
                aria-label={
                  playing
                    ? "Ferma (trascina per avanti/indietro)"
                    : "Avvia la musica (o trascina il braccio)"
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    vinyl?.toggle();
                  }
                }}
              >
                <VinylRecord className="pointer-events-none aspect-square size-full rounded-full shadow-[0_0_0_1px_rgba(0,0,0,0.7)]" />
              </motion.div>
            </div>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-[8%] rounded-full bg-[conic-gradient(from_200deg,transparent_0deg,rgba(245, 238, 255,0.2)_35deg,transparent_75deg)]"
            />

            {/* braccio: stesso pivot/SVG del Turntable — trascina per play/stop */}
            <motion.svg
              viewBox="0 0 118 100"
              className="pointer-events-none absolute inset-0 z-[5] size-full overflow-visible"
              style={{ transformOrigin: "95.5% 15%", rotate: armAngle }}
              aria-hidden
            >
              <defs>
                <linearGradient id="vc-hero-arm-metal" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#f3ecff" />
                  <stop offset="0.5" stopColor="#b7a3e6" />
                  <stop offset="1" stopColor="#7b3cff" />
                </linearGradient>
                <filter id="vc-hero-arm-soft" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="1.2" stdDeviation="1.1" floodColor="#000" floodOpacity="0.45" />
                </filter>
              </defs>
              <g filter="url(#vc-hero-arm-soft)">
                <rect x="108.5" y="2" width="8" height="9" rx="2" fill="#140b28" stroke="#b7a3e6" strokeWidth="0.6" />
                <circle cx="112.7" cy="15" r="7" fill="#140b28" stroke="#e255ff" strokeWidth="1" />
                <circle cx="112.7" cy="15" r="3.4" fill="url(#vc-hero-arm-metal)" />
              </g>
              <path
                d="M112.7 15 L110.2 48 Q109.2 56 102.5 61 L86 68.5"
                fill="none"
                stroke="url(#vc-hero-arm-metal)"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.95"
              />
              <g transform="rotate(-28 84 70)" filter="url(#vc-hero-arm-soft)">
                <ellipse cx="84" cy="72.2" rx="7" ry="2.2" fill="#000" opacity="0.28" />
                <rect x="78" y="67.2" width="11" height="5.8" rx="1.2" fill="url(#vc-hero-arm-metal)" stroke="#140b28" strokeWidth="0.55" />
                <rect x="79.2" y="72.6" width="2.2" height="1.6" rx="0.4" fill="#140b28" />
              </g>
            </motion.svg>
            <motion.div
              className="pointer-events-none absolute inset-0 z-20"
              style={{ transformOrigin: "95.5% 15%", rotate: armAngle }}
            >
              <button
                type="button"
                aria-label={playing ? "Alza la puntina" : "Metti la puntina sul vinile"}
                onPointerDown={onArmPointerDown}
                className={cn(
                  "pointer-events-auto absolute touch-none rounded-full",
                  draggingArm ? "cursor-grabbing" : "cursor-grab",
                )}
                style={{ left: "66%", top: "60%", width: "12%", height: "14%" }}
              />
            </motion.div>

            <span
              aria-hidden
              className="absolute bottom-[5.5%] right-[8%] size-2.5 rounded-[3px] bg-gradient-to-b from-[#e255ff] to-[#5b1f8a] shadow-[0_0_8px_rgba(226,85,255,0.7)] shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_1px_2px_rgba(0,0,0,0.7)]"
            />
          </div>
        </div>

        <div className="relative z-[1] mt-6 flex items-center justify-between gap-3">
          {faces.length ? (
            <AvatarCircles people={faces} max={3} className="min-w-0" />
          ) : (
            <span className="size-8" aria-hidden />
          )}

          <Magnet strength={0.38} padding={64} disabled={!!reduce}>
            <motion.a
              href={DISCORD_INVITE}
              target="_blank"
              rel="noopener"
              whileHover={reduce ? undefined : { y: -3, scale: 1.035 }}
              whileTap={{ scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 22 }}
              className={cn(
                "inline-flex min-w-[8.5rem] items-center justify-center rounded-full",
                "bg-gradient-to-b from-[#ef7bff] to-[#8a2bb0]",
                "px-8 py-3.5 text-[0.95rem] font-semibold tracking-wide text-white",
                "shadow-[0_16px_34px_-12px_rgba(226,85,255,0.9),0_0_22px_-4px_rgba(226,85,255,0.55),inset_0_1px_0_rgba(255,240,255,0.55),inset_0_-3px_0_rgba(60,10,90,0.4)]",
                "ring-1 ring-white/20",
              )}
            >
              Entra
              <span className="sr-only"> — {t("common.discord")}</span>
            </motion.a>
          </Magnet>
        </div>
      </motion.div>
    </motion.div>
  );
}
