"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, Check, Clapperboard, Eye, Globe, Hash, Info, Minus, MousePointerClick, Newspaper, Percent, Plus, Radio, Sparkles, Ticket, Users, Wallet } from "lucide-react";
import { Reveal } from "@/components/Reveal";
import { ReferralBanner } from "@/components/referral/ReferralBanner";
import { RichText } from "@/components/RichText";
import { SmartLink } from "@/components/SmartLink";
import {
  BLOG,
  CHANNEL,
  EVENTS,
  EXTRA_EVERYONE,
  REQUIREMENTS,
  USER_PING_PERM,
  USER_PING_TEMP,
  WEBSITE,
  eur,
  type EventPack,
  type SponsorDuration,
} from "@/lib/sponsor";
import { loadSiteAnalytics, type SiteAnalytics } from "@/lib/siteAnalytics";
import { page } from "@/lib/site";
import { cn } from "@/lib/cn";
import { Disclosure } from "@/components/ui/Disclosure";
import { PromoBanner, PromoInline, SupporterDiscountBanner } from "@/components/promo/Promo";
import { usePromo } from "@/lib/promo";
import { useShopDiscounts, useSupporterDiscount } from "@/lib/supporter-discount";
import { formatEuroIt } from "@/lib/paypalCheckout";
import { PaymentCheckoutModal, type PaymentCheckoutPayload } from "@/components/checkout/PaymentCheckoutModal";
import { isEventoPublicWindowOpen } from "@/lib/evento-starwars";

type Kind = "channel" | "blog" | "website" | "events";

const KINDS: { id: Kind; title: string; short: string; badge: string; text: string; icon: React.ReactNode }[] = [
  { id: "channel", title: CHANNEL.title, short: "Canale privato", badge: CHANNEL.badge, text: CHANNEL.text, icon: <Hash /> },
  { id: "blog", title: BLOG.title, short: "Blog", badge: BLOG.badge, text: BLOG.text, icon: <Newspaper /> },
  { id: "website", title: WEBSITE.title, short: WEBSITE.title, badge: WEBSITE.badge, text: WEBSITE.text, icon: <Globe /> },
  { id: "events", title: EVENTS.title, short: "Passaggi", badge: EVENTS.badge, text: EVENTS.text, icon: <Radio /> },
];

function Chip({ active, onClick, children, disabled, title }: { active: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
      className={cn(
        "rounded-full px-4 py-2 text-sm font-semibold lining-nums transition-colors disabled:cursor-not-allowed disabled:opacity-35",
        active ? "bg-caramel text-ink" : "bg-crema/6 text-crema/70 ring-1 ring-sand/20 hover:bg-crema/10 hover:text-crema",
      )}
    >
      {children}
    </button>
  );
}

function Stepper({ value, set, min = 0, max = 5 }: { value: number; set: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="inline-flex items-center rounded-full bg-crema/6 ring-1 ring-sand/20">
      <button type="button" aria-label="Uno in meno" disabled={value <= min} onClick={() => set(value - 1)} className="flex size-9 items-center justify-center text-crema/70 hover:text-crema disabled:opacity-30">
        <Minus className="size-4" />
      </button>
      <span className="w-6 text-center font-semibold lining-nums">{value}</span>
      <button type="button" aria-label="Uno in più" disabled={value >= max} onClick={() => set(value + 1)} className="flex size-9 items-center justify-center text-crema/70 hover:text-crema disabled:opacity-30">
        <Plus className="size-4" />
      </button>
    </div>
  );
}

/** Interruttore acceso/spento: aggiunge il prezzo al preventivo. */
function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => set(!on)}
      className={cn(
        "relative inline-flex h-9 w-16 shrink-0 items-center rounded-full p-1 ring-1 transition-[background-color,box-shadow] duration-300",
        on
          ? "bg-gradient-to-r from-caramel to-ember ring-caramel/50 shadow-[0_0_22px_-6px_rgba(226,85,255,0.75)]"
          : "bg-crema/6 ring-sand/20 hover:bg-crema/10",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 520, damping: 32 }}
        className={cn(
          "grid size-7 place-items-center rounded-full shadow-md",
          on ? "ml-auto bg-white text-caramel" : "bg-crema/80 text-espresso/60",
        )}
      >
        {on ? <Check className="size-4" strokeWidth={3} /> : <Plus className="size-3.5" />}
      </motion.span>
    </button>
  );
}

const fmt = (n: number) => n.toLocaleString("it-IT");

function durationLabel(d: SponsorDuration) {
  return d.label;
}

function packLabel(p: EventPack) {
  return p.label;
}

/** Il preventivo: scegli formato, durata e ping, il totale si aggiorna come uno scontrino. */
export function SponsorBoard() {
  const [kind, setKind] = useState<Kind>("channel");
  const [durationId, setDurationId] = useState("7");
  const [packId, setPackId] = useState("1");
  const [extraEveryone, setExtraEveryone] = useState(0);
  const [newUserPing, setNewUserPing] = useState(false);
  const [analytics, setAnalytics] = useState<SiteAnalytics | null>(null);
  const promo = usePromo();
  const supporter = useSupporterDiscount();
  const { price } = useShopDiscounts();
  const [checkout, setCheckout] = useState<PaymentCheckoutPayload | null>(null);

  useEffect(() => {
    let alive = true;
    loadSiteAnalytics().then((a) => alive && setAnalytics(a));
    return () => {
      alive = false;
    };
  }, []);

  const durations = kind === "channel" ? CHANNEL.durations : kind === "blog" ? BLOG.durations : WEBSITE.durations;
  const duration = durations.find((d) => d.id === durationId) || durations[0]!;
  /* l'evento stagionale si compra solo quando un evento è in corso (es. Star Wars) */
  const seasonOpen = isEventoPublicWindowOpen();
  const pack = EVENTS.packs.find((p) => p.id === packId && (p.id !== "season" || seasonOpen)) || EVENTS.packs[0]!;
  /* negli eventi i ping extra valgono solo con l'evento stagionale */
  /* i passaggi promozionali non hanno ping */
  const allowPings = kind === "channel" || kind === "blog";
  /** Ping nuovo utente permanente (€10) solo con durata permanente (canale/blog). */
  const newUserPermanent = (kind === "channel" || kind === "blog") && duration.id === "perm";
  const newUserUnit = newUserPermanent ? USER_PING_PERM : USER_PING_TEMP;

  const lines: { label: string; price: number; permanent?: boolean }[] = [];
  if (kind === "channel") {
    lines.push({
      label: `Canale privato · ${durationLabel(duration)} · 1 ping @everyone`,
      price: duration.price,
      permanent: duration.days == null,
    });
  } else if (kind === "blog") {
    lines.push({
      label: `Post nel blog · ${durationLabel(duration)} · 1 ping @everyone`,
      price: duration.price,
      permanent: duration.days == null,
    });
  } else if (kind === "website") {
    lines.push({
      label: `Pop-up sul sito · ${durationLabel(duration)}`,
      price: duration.price,
      permanent: duration.days == null,
    });
  } else {
    lines.push({
      label: `Passaggio · ${packLabel(pack)} · ${pack.scope}`,
      price: pack.price,
    });
  }
  if (allowPings && extraEveryone > 0) {
    lines.push({ label: `Ping @everyone aggiuntivi ×${extraEveryone}`, price: EXTRA_EVERYONE * extraEveryone });
  }
  if (allowPings && newUserPing) {
    lines.push({
      label: "Ping nuovo utente",
      price: newUserUnit,
      permanent: newUserPermanent,
    });
  }

  const subtotal = lines.reduce((s, l) => s + l.price, 0);
  const total = lines.reduce((s, l) => s + price(l.price, { permanent: l.permanent }), 0);
  const hasAnyDiscount = total < subtotal - 0.001;
  const sponsorLabel =
    kind === "channel"
      ? `Sponsor canale ${durationLabel(duration)}`
      : kind === "blog"
        ? `Sponsor blog ${durationLabel(duration)}`
        : kind === "website"
          ? `Sponsor sito ${durationLabel(duration)}`
          : `Sponsor ${packLabel(pack)}`;

  const byVisitor = analytics?.sessions == null;
  const pps = analytics?.pagesPerSession ?? (analytics ? analytics.pageViews / Math.max(1, (byVisitor ? analytics.users : analytics.sessions) || 1) : 0);
  const audience = [
    { icon: <Eye />, label: "Pagine viste", value: analytics ? fmt(analytics.pageViews) : "—" },
    { icon: <Users />, label: byVisitor ? "Visitatori" : "Utenti", value: analytics ? fmt(analytics.users) : "—" },
    byVisitor
      ? { icon: <CalendarDays />, label: "Pagine al giorno", value: analytics ? fmt(Math.round(analytics.pageViews / Math.max(1, analytics.periodDays))) : "—" }
      : { icon: <MousePointerClick />, label: "Sessioni", value: analytics?.sessions != null ? fmt(analytics.sessions) : "—" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-20 px-6 pb-20">
      <Reveal>
        <PromoBanner />
      </Reveal>
      <Reveal>
        <SupporterDiscountBanner />
      </Reveal>
      <ReferralBanner kind="sponsor" />

      <Reveal>
        <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <div className="rounded-3xl bg-gradient-to-br from-mocha/70 to-roast p-7 ring-1 ring-sand/15">
            <p className="font-display text-2xl font-semibold leading-snug">Con una sponsorizzazione presenti il tuo server ai membri di Vinili, in cambio di un compenso.</p>
            <p className="mt-3 text-crema/60">Hai quattro spazi a disposizione: un canale tutto tuo, un post nel blog del server, il sito e le attività in vocale con la community.</p>
          </div>
          <div className="rounded-3xl bg-gradient-to-b from-caramel/[0.12] via-roast/90 to-roast p-7 ring-1 ring-sand/15">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-caramel">Requisiti</p>
            <ul className="mt-4 space-y-3">
              {REQUIREMENTS.map((r) => (
                <li key={r} className="flex gap-2.5 text-crema/75">
                  <Check className="mt-1 size-4 shrink-0 text-caramel" />
                  <span>
                    <RichText text={r} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Reveal>

      <section>
        <Reveal className="mb-10 text-center">
          <p className="font-script text-4xl text-caramel">Il listino</p>
          <h2 className="mt-1 font-display text-4xl font-semibold sm:text-5xl">Componi la tua sponsor</h2>
        </Reveal>

        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-6">
            <div role="radiogroup" aria-label="Formato" className="grid grid-cols-2 gap-2 sm:gap-3">
              {KINDS.map((k) => {
                const on = k.id === kind;
                return (
                  <button
                    key={k.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setKind(k.id);
                      setExtraEveryone(0);
                      setNewUserPing(false);
                      if (k.id !== "events") setDurationId("7");
                      else setPackId("1");
                    }}
                    className={cn(
                      "relative flex flex-col rounded-2xl p-3 text-left ring-1 transition-[transform,background-color,box-shadow,opacity] duration-200 ease-out sm:rounded-3xl sm:p-5",
                      on ? "bg-gradient-to-b from-caramel/15 to-roast shadow-[0_20px_50px_-25px_rgba(226, 85, 255,0.6)] ring-caramel/60" : "bg-roast/70 ring-sand/12 hover:ring-sand/30",
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span className={cn("flex size-10 items-center justify-center rounded-xl ring-1 [&>svg]:size-5", on ? "bg-caramel text-ink ring-caramel" : "bg-crema/6 text-sand ring-sand/20")}>{k.icon}</span>
                      <span className="hidden rounded-full bg-crema/8 px-2.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-[0.15em] text-sand sm:inline">{k.badge}</span>
                    </span>
                    <span className="mt-3 font-display text-base font-semibold leading-tight sm:mt-4 sm:text-xl">
                      <span className="sm:hidden">{k.short}</span>
                      <span className="hidden sm:inline">{k.title}</span>
                    </span>
                    <span className="mt-1 hidden text-sm leading-relaxed text-crema/55 sm:block">{k.text}</span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={kind}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
                className="space-y-5 rounded-3xl bg-gradient-to-b from-caramel/[0.1] via-roast/85 to-roast p-6 ring-1 ring-sand/12"
              >
                <p className="text-sm leading-relaxed text-crema/60 sm:hidden">{KINDS.find((k) => k.id === kind)!.text}</p>
                {kind !== "events" ? (
                  <>
                    <div>
                      <p className="mb-2.5 text-sm font-semibold text-crema/60">Durata</p>
                      <div className="flex flex-wrap gap-2">
                        {durations.map((d) => (
                          <Chip
                            key={d.id}
                            active={durationId === d.id}
                            onClick={() => {
                              setDurationId(d.id);
                              /* passando da permanente a una durata a tempo, azzera i ping nuovo utente (prezzo diverso) */
                              if (d.id !== "perm" && durationId === "perm") setNewUserPing(false);
                            }}
                          >
                            {d.label}
                          </Chip>
                        ))}
                      </div>
                      {(kind === "channel" || kind === "blog") && (
                        <p className="mt-2 text-xs text-crema/45">Include 1 ping @everyone.</p>
                      )}
                      {kind === "website" && (
                        <p className="mt-2 text-xs text-crema/45">Niente ping e niente annunci sul server.</p>
                      )}
                    </div>
                    {allowPings && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-sm font-semibold text-crema/60">
                            Ping @everyone aggiuntivi <span className="font-normal text-crema/40">· <PromoInline value={EXTRA_EVERYONE} /> l&apos;uno</span>
                          </p>
                          <Stepper value={extraEveryone} set={setExtraEveryone} />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-sm font-semibold text-crema/60">
                            Ping nuovo utente <span className="font-normal text-crema/40">· <PromoInline value={newUserUnit} /></span>
                          </p>
                          <Toggle on={newUserPing} set={setNewUserPing} label="Ping nuovo utente" />
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div>
                      <p className="mb-2.5 text-sm font-semibold text-crema/60">Pacchetto</p>
                      <div className="flex flex-wrap gap-2">
                        {EVENTS.packs.map((p) => (
                          <Chip
                            key={p.id}
                            active={pack.id === p.id}
                            onClick={() => setPackId(p.id)}
                            disabled={p.id === "season" && !seasonOpen}
                            title={p.id === "season" && !seasonOpen ? "Disponibile solo quando c’è un evento in corso" : undefined}
                          >
                            {p.label} · <PromoInline value={p.price} />
                          </Chip>
                        ))}
                      </div>
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={pack.id === "season" ? "season" : "film"}
                          initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                          exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                          className={cn(
                            "relative mt-4 overflow-hidden rounded-2xl p-4 ring-1",
                            pack.id === "season"
                              ? "bg-gradient-to-br from-caramel/15 via-espresso/40 to-ember/10 ring-caramel/30"
                              : "bg-gradient-to-br from-ember/10 via-espresso/40 to-espresso/20 ring-ember/20",
                          )}
                        >
                          <div
                            aria-hidden
                            className={cn(
                              "pointer-events-none absolute -right-10 -top-12 size-36 rounded-full blur-3xl",
                              pack.id === "season" ? "bg-caramel/25" : "bg-ember/20",
                            )}
                          />
                          <div className="relative flex items-start gap-3.5">
                            <span
                              className={cn(
                                "grid size-11 shrink-0 place-items-center rounded-xl ring-1",
                                pack.id === "season"
                                  ? "bg-caramel/15 text-caramel ring-caramel/30 shadow-[0_0_24px_-6px_rgba(226,85,255,0.6)]"
                                  : "bg-ember/10 text-ember ring-ember/25 shadow-[0_0_24px_-8px_rgba(95,230,255,0.55)]",
                              )}
                            >
                              {pack.id === "season" ? <Sparkles className="size-5" /> : <Clapperboard className="size-5" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-crema">
                                {pack.id === "season" ? "Per tutto l’evento stagionale" : "Durante le serate film"}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {(pack.id === "season"
                                  ? [
                                      "Evento Discord + serate film",
                                      "Circa 3 mesi",
                                      "Ringraziamento negli annunci dell’evento",
                                      "Pubblicità a metà film",
                                      "Annuncio a fine serata con il tuo link",
                                    ]
                                  : [
                                      pack.count === 1 ? "1 passaggio" : `${pack.count} passaggi`,
                                      "Pubblicità a metà film",
                                      "Annuncio a fine serata con il tuo link",
                                    ]
                                ).map((t) => (
                                  <span key={t} className="inline-flex items-center gap-1 rounded-full bg-crema/[0.06] px-2.5 py-1 text-xs text-crema/70 ring-1 ring-sand/15">
                                    <Check className="size-3 text-caramel" />
                                    {t}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>
                    {!seasonOpen ? (
                      <p className="text-xs leading-relaxed text-crema/45">L’evento stagionale si può prendere solo quando c’è un evento in corso sul server.</p>
                    ) : null}
                  </>
                )}
              </motion.div>
            </AnimatePresence>

            <Disclosure
              className="rounded-3xl bg-crema/[0.03] ring-1 ring-sand/10"
              titleClassName="px-5 py-4 text-crema/70 hover:text-crema sm:px-6"
              title="Vedi tutto il listino"
            >
              <div className="space-y-3 px-1 pb-2 sm:px-2">
                <div className="overflow-hidden rounded-2xl bg-espresso/40 ring-1 ring-sand/10">
                  <div className="flex items-center gap-2 border-b border-sand/10 px-4 py-3">
                    <Hash className="size-4 text-caramel" />
                    <p className="text-sm font-semibold text-crema">{CHANNEL.title}</p>
                  </div>
                  <ul className="divide-y divide-sand/8 px-4 text-sm lining-nums">
                    {CHANNEL.durations.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-crema/75">{d.label} <span className="text-crema/40">· 1 @everyone</span></span>
                        <PromoInline value={d.price} permanent={d.days == null} className="font-semibold text-sand" />
                      </li>
                    ))}
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping @everyone aggiuntivo</span>
                      <PromoInline value={EXTRA_EVERYONE} className="font-semibold text-sand" />
                    </li>
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping nuovo utente <span className="text-crema/40">· durata a tempo</span></span>
                      <PromoInline value={USER_PING_TEMP} className="font-semibold text-sand" />
                    </li>
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping nuovo utente <span className="text-crema/40">· durata Permanente</span></span>
                      <PromoInline value={USER_PING_PERM} permanent className="font-semibold text-sand" />
                    </li>
                  </ul>
                </div>

                <div className="overflow-hidden rounded-2xl bg-espresso/40 ring-1 ring-sand/10">
                  <div className="flex items-center gap-2 border-b border-sand/10 px-4 py-3">
                    <Newspaper className="size-4 text-caramel" />
                    <p className="text-sm font-semibold text-crema">{BLOG.title}</p>
                  </div>
                  <ul className="divide-y divide-sand/8 px-4 text-sm lining-nums">
                    {BLOG.durations.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-crema/75">{d.label} <span className="text-crema/40">· 1 @everyone</span></span>
                        <PromoInline value={d.price} permanent={d.days == null} className="font-semibold text-sand" />
                      </li>
                    ))}
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping @everyone aggiuntivo</span>
                      <PromoInline value={EXTRA_EVERYONE} className="font-semibold text-sand" />
                    </li>
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping nuovo utente <span className="text-crema/40">· durata a tempo</span></span>
                      <PromoInline value={USER_PING_TEMP} className="font-semibold text-sand" />
                    </li>
                    <li className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-crema/75">Ping nuovo utente <span className="text-crema/40">· durata Permanente</span></span>
                      <PromoInline value={USER_PING_PERM} permanent className="font-semibold text-sand" />
                    </li>
                  </ul>
                </div>

                <div className="overflow-hidden rounded-2xl bg-espresso/40 ring-1 ring-sand/10">
                  <div className="flex items-center gap-2 border-b border-sand/10 px-4 py-3">
                    <Globe className="size-4 text-caramel" />
                    <p className="text-sm font-semibold text-crema">{WEBSITE.title}</p>
                  </div>
                  <ul className="divide-y divide-sand/8 px-4 text-sm lining-nums">
                    {WEBSITE.durations.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-crema/75">{d.label}</span>
                        <PromoInline value={d.price} permanent={d.days == null} className="font-semibold text-sand" />
                      </li>
                    ))}
                    <li className="py-2.5 text-xs text-crema/45">Niente ping e niente annunci sul server.</li>
                  </ul>
                </div>

                <div className="overflow-hidden rounded-2xl bg-espresso/40 ring-1 ring-sand/10">
                  <div className="flex items-center gap-2 border-b border-sand/10 px-4 py-3">
                    <Radio className="size-4 text-caramel" />
                    <p className="text-sm font-semibold text-crema">{EVENTS.title}</p>
                  </div>
                  <ul className="divide-y divide-sand/8 px-4 text-sm lining-nums">
                    {EVENTS.packs.map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-4 py-2.5">
                        <span className="min-w-0 text-crema/75">
                          {p.label}
                          <span className="mt-0.5 block text-xs text-crema/40">{p.scope}</span>
                        </span>
                        <PromoInline value={p.price} className="shrink-0 font-semibold text-sand" />
                      </li>
                    ))}
                    <li className="py-2.5 text-xs text-crema/45">Niente ping. L’evento stagionale solo quando c’è un evento in corso.</li>
                  </ul>
                </div>
              </div>
            </Disclosure>
          </div>

          <div className="lg:sticky lg:top-28 lg:self-start">
            <div className="relative rounded-t-3xl bg-paper px-7 pb-8 pt-7 font-mono text-ink shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
              {hasAnyDiscount && (
                <motion.span
                  aria-hidden
                  initial={{ scale: 2, opacity: 0, rotate: 0 }}
                  whileInView={{ scale: 1, opacity: 1, rotate: 14 }}
                  viewport={{ once: true }}
                  transition={{ type: "spring", stiffness: 500, damping: 20, delay: 0.4 }}
                  className="absolute -right-2 top-16 rounded-lg border-[3px] border-[#ae16c9] px-2.5 py-1 font-display text-sm font-black uppercase tracking-widest text-[#ae16c9] opacity-80 mix-blend-multiply"
                >
                  {promo && promo.percent >= (supporter?.percent || 0) ? `${promo.name} -${promo.percent}%` : `${supporter?.role || "VIP"} -${supporter?.percent || 0}%`}
                </motion.span>
              )}
              <p className="text-center font-display text-2xl font-bold uppercase tracking-[0.04em]">VINILI</p>
              <p className="text-center text-[0.7rem] uppercase tracking-[0.3em] text-ink/50">preventivo sponsor</p>
              <div className="my-5 border-t-2 border-dashed border-ink/20" />
              <ul className="space-y-3 text-sm">
                <AnimatePresence initial={false}>
                  {lines.map((l) => (
                    <motion.li key={l.label} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex justify-between gap-4">
                      <span className="text-ink/75">{l.label}</span>
                      <span className="shrink-0 font-semibold lining-nums">{eur(l.price)}</span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              {hasAnyDiscount && (
                <div className="mt-3 space-y-1 text-sm font-semibold text-[#ae16c9]">
                  {promo ? (
                    <div className="flex justify-between gap-4">
                      <span>Sconto {promo.name} -{promo.percent}%</span>
                    </div>
                  ) : null}
                  {supporter ? (
                    <div className="flex justify-between gap-4">
                      <span>Sconto {supporter.role} -{supporter.percent}% su tempo determinato</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-4">
                    <span>Risparmi</span>
                    <span className="shrink-0 lining-nums">-{eur(subtotal - total)}</span>
                  </div>
                </div>
              )}
              <div className="my-5 border-t-2 border-dashed border-ink/20" />
              {hasAnyDiscount && <p className="-mb-1 text-right text-sm text-ink/45 line-through decoration-[#ae16c9] decoration-2 lining-nums">{eur(subtotal)}</p>}
              <div className="flex items-end justify-between">
                <span className="text-sm font-bold uppercase tracking-widest">Totale</span>
                <motion.span key={total} initial={{ scale: 1.15 }} animate={{ scale: 1 }} className="font-display text-4xl font-bold lining-nums">
                  {eur(total)}
                </motion.span>
              </div>
              <p className="mt-4 text-[0.7rem] leading-relaxed text-ink/50">Paghi, scrivi il tuo annuncio e la sponsor parte da sola appena lo staff vede il pagamento. Alla fine ti avvisiamo noi.</p>
              <p className="mt-3 text-[0.7rem] leading-relaxed text-ink/55">
                Acquistando o pagando accetti i{" "}
                <SmartLink href={page("/terms/#donazioni-e-crediti")} className="font-semibold text-[#ae16c9] underline-offset-2 hover:underline">
                  Termini di Servizio · Donazioni, sponsor e prezzi
                </SmartLink>
                . I pagamenti non sono rimborsabili.
              </p>
            </div>
            <div className="h-3 bg-[linear-gradient(135deg,var(--color-paper)_33%,transparent_33%),linear-gradient(225deg,var(--color-paper)_33%,transparent_33%)] bg-[length:16px_12px] bg-repeat-x" />

            <div className="mt-6 grid gap-3">
              <button
                type="button"
                onClick={() =>
                  setCheckout({
                    kind: "sponsor",
                    label: sponsorLabel,
                    amountEuro: total,
                    sponsor: {
                      product: kind === "channel" ? "channel" : kind === "blog" ? "blog" : kind === "website" ? "website" : "events",
                      durationDays: kind === "events" ? null : duration.days,
                      eventsCount: kind === "events" ? pack.count : null,
                      extraEveryone: allowPings ? extraEveryone : 0,
                      newUserPing: allowPings && newUserPing,
                    },
                  })
                }
                className="group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-caramel to-ember px-6 py-4 font-semibold text-ink shadow-[0_14px_36px_-10px_var(--color-ember)] transition-[transform,filter,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.97]"
              >
                <span aria-hidden className="absolute inset-y-0 -left-1/3 w-1/3 skew-x-[-20deg] bg-white/25 blur-md transition-transform duration-700 group-hover:translate-x-[400%]" />
                <Wallet className="size-4" /> Compra · {eur(total)}
              </button>
              <SmartLink
                href={page("/tickets/")}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-crema/8 px-6 py-3 text-sm font-semibold text-crema/80 ring-1 ring-sand/20 transition-colors hover:bg-crema/12"
              >
                <Ticket className="size-4" /> Hai dubbi? Scrivi allo staff
              </SmartLink>
              <p className="text-center text-xs leading-snug text-crema/45">
                Pagamento con PayPal · {formatEuroIt(total)}. Con il pagamento accetti i{" "}
                <SmartLink href={page("/terms/#donazioni-e-crediti")} className="font-semibold text-ember underline-offset-2 hover:underline">
                  Termini · Donazioni, sponsor e prezzi
                </SmartLink>
                .
              </p>
            </div>
          </div>
        </div>
      </section>

      <PaymentCheckoutModal open={!!checkout} onClose={() => setCheckout(null)} payload={checkout} />

      <section>
        <Reveal className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-caramel">Pop-up sul sito · {(analytics?.label || "periodo recente").toLowerCase()}</p>
          <h2 className="mt-2 font-display text-4xl font-semibold sm:text-5xl">Quanta gente ti vede</h2>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-3">
          {audience.map((s, i) => (
            <Reveal key={s.label} delay={i * 0.08}>
              <div className="rounded-3xl bg-gradient-to-b from-caramel/[0.1] via-roast/85 to-roast p-6 ring-1 ring-sand/12">
                <span className="flex size-10 items-center justify-center rounded-xl bg-caramel/15 text-ember ring-1 ring-caramel/25 [&>svg]:size-5">{s.icon}</span>
                <p className="mt-4 font-display text-5xl font-semibold lining-nums">{s.value}</p>
                <p className="mt-1 text-sm text-crema/55">{s.label}</p>
              </div>
            </Reveal>
          ))}
        </div>
        {analytics && (
          <p className="mt-4 flex items-center gap-2 text-sm text-crema/45">
            <Percent className="size-3.5 shrink-0 text-caramel" />
            In media {pps.toLocaleString("it-IT", { maximumFractionDigits: 2 })} {byVisitor ? "pagine a persona" : "pagine per visita"}
          </p>
        )}
      </section>

      <Reveal>
        <div className="flex gap-3 rounded-3xl bg-caramel/10 p-7 text-sm leading-relaxed text-crema/80 ring-1 ring-caramel/25">
          <Info className="mt-0.5 size-5 shrink-0 text-caramel" />
          <p>
            <strong className="text-crema">Importante:</strong> i pagamenti per le sponsor <strong className="text-crema">non sono rimborsabili</strong>. Acquistando accetti i{" "}
            <SmartLink href={page("/terms/#donazioni-e-crediti")} className="font-semibold text-ember underline-offset-2 hover:underline">
              Termini · Donazioni, sponsor e prezzi
            </SmartLink>
            : i listini possono variare in base alle esigenze del servizio, anche con aggiornamenti sul listino. Se esci dal server principale, la sponsor viene rimossa e{" "}
            <strong className="text-crema">non verrà rimessa</strong>.
          </p>
        </div>
      </Reveal>
    </div>
  );
}
