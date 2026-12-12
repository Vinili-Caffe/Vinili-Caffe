"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BadgeCheck,
  CalendarPlus,
  Check,
  BellRing,
  Clapperboard,
  Crown,
  ExternalLink,
  Globe,
  Hash,
  History,
  Loader2,
  Megaphone,
  MessageSquare,
  Newspaper,
  Power,
  RefreshCw,
  UserPlus,
  X,
} from "lucide-react";
import { useStaff } from "@/components/staff/StaffShell";
import { useLiveRefresh } from "@/lib/use-live-refresh";
import { Avatar } from "@/components/Avatar";
import { showToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { page } from "@/lib/site";
import {
  ago,
  dateTime,
  euro,
  loadStaffOrders,
  shortDate,
  staffOrderAction,
  type SponsorCampaign,
  type StaffOrder,
  type StaffOrderAction,
  type HistoryItem,
  type StaffOrdersData,
} from "@/lib/staffOrders";

type Tab = "pending" | "active" | "vip" | "history";

const PRODUCT_ICON = { channel: Hash, blog: Newspaper, website: Globe, events: Clapperboard } as const;

function ticketHref(id: string) {
  return `${page("/tickets/")}?ticketId=${encodeURIComponent(id)}#${id}`;
}

function useAct(reload: () => void) {
  const { token } = useStaff();
  const [busy, setBusy] = useState("");
  const run = useCallback(
    async (key: string, body: StaffOrderAction, ok: string) => {
      setBusy(key);
      const r = await staffOrderAction(token, body);
      setBusy("");
      if (!r.ok) return showToast(r.message, true);
      showToast(ok);
      reload();
    },
    [token, reload],
  );
  return { busy, run };
}

function Stat({ label, value, icon: Icon, glow, on, onClick }: { label: string; value: number; icon: typeof Hash; glow: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden rounded-3xl p-5 text-left ring-1 transition-[transform,box-shadow,background-color] duration-300 hover:-translate-y-0.5",
        on ? "bg-crema/[0.08] ring-caramel/50 shadow-[0_0_40px_-12px_var(--color-caramel)]" : "bg-crema/[0.03] ring-sand/15 hover:bg-crema/[0.06]",
      )}
    >
      <span aria-hidden className={cn("pointer-events-none absolute -right-8 -top-8 size-28 rounded-full blur-2xl transition-opacity duration-500", glow, on ? "opacity-70" : "opacity-25 group-hover:opacity-45")} />
      <Icon className={cn("relative size-5", on ? "text-caramel" : "text-crema/45")} />
      <p className="relative mt-3 font-display text-4xl font-bold lining-nums text-crema">{value}</p>
      <p className="relative mt-0.5 text-sm text-crema/55">{label}</p>
      {on ? <motion.span layoutId="orders-tab" className="absolute inset-x-5 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-caramel to-ember shadow-[0_0_10px_var(--color-caramel)]" /> : null}
    </button>
  );
}

function PendingCard({ o, reload }: { o: StaffOrder; reload: () => void }) {
  const { busy, run } = useAct(reload);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [zoom, setZoom] = useState<string | null>(null);
  const sp = o.shopOrderSponsor;
  const isSponsor = o.shopOrderKind === "sponsor";
  const Icon = sp ? PRODUCT_ICON[sp.product] || Megaphone : Crown;

  return (
    <motion.article layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-crema/[0.07] to-crema/[0.02] p-5 ring-1 ring-sand/15 sm:p-6">
      <span aria-hidden className="pointer-events-none absolute -left-16 -top-16 size-48 rounded-full bg-caramel/15 blur-3xl" />
      <div className="relative flex flex-wrap items-start gap-4">
        <Avatar src={o.authorAvatarUrl} name={o.authorName} userId={o.userId} className="size-12 rounded-full" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-crema">{o.authorName || "Utente"}</p>
          <p className="text-xs text-crema/45">
            Ticket #{o.ticketNumber} · {ago(o.createdAt)}
            {o.shopOrderRefCode ? ` · codice ${o.shopOrderRefCode}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="bg-gradient-to-r from-caramel to-ember bg-clip-text font-display text-3xl font-bold lining-nums text-transparent">{euro(o.shopOrderAmountEur)}</p>
          <p className="mt-0.5 inline-flex items-center gap-1.5 rounded-full bg-crema/[0.06] px-2.5 py-0.5 text-xs font-semibold text-crema/75 ring-1 ring-sand/15">
            <Icon className="size-3.5 text-caramel" /> {o.shopOrderLabel}
          </p>
        </div>
      </div>

      <div className="relative mt-5 grid gap-4 md:grid-cols-[auto_1fr]">
        <div>
          <p className="mb-2 text-[0.7rem] font-semibold uppercase tracking-widest text-crema/40">Screen</p>
          <div className="flex gap-2">
            {(o.proofUrls || []).length ? (
              (o.proofUrls || []).map((u) => (
                <button key={u} type="button" onClick={() => setZoom(u)} className="overflow-hidden rounded-xl ring-1 ring-sand/20 transition-[box-shadow,transform] hover:scale-[1.03] hover:shadow-[0_0_24px_-6px_var(--color-caramel)]">
                  <img src={u} alt="Screen del pagamento" className="h-24 w-20 object-cover" />
                </button>
              ))
            ) : (
              <p className="text-sm text-crema/40">Nessuno screen</p>
            )}
          </div>
        </div>
        {isSponsor && sp ? (
          <div className="min-w-0 rounded-2xl bg-espresso/60 p-4 ring-1 ring-sand/10">
            <p className="text-[0.7rem] font-semibold uppercase tracking-widest text-crema/40">Annuncio</p>
            <p className="mt-1 font-semibold text-crema">{sp.title || "—"}</p>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-crema/65">{sp.text || "—"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {sp.inviteUrl ? (
                <a href={sp.inviteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-[#5865f2]/20 px-2.5 py-0.5 font-semibold text-[#c9cdfb] ring-1 ring-[#5865f2]/40">
                  Invito <ExternalLink className="size-3" />
                </a>
              ) : null}
              {sp.pings?.length ? (
                <span className="rounded-full bg-crema/[0.06] px-2.5 py-0.5 text-crema/70 ring-1 ring-sand/15">
                  @everyone: {sp.pings.map((p) => dateTime(p)).join(" · ")}
                </span>
              ) : null}
              {sp.newUserPing ? <span className="rounded-full bg-crema/[0.06] px-2.5 py-0.5 text-crema/70 ring-1 ring-sand/15">Ping ai nuovi</span> : null}
              {sp.imageUrl ? <span className="rounded-full bg-crema/[0.06] px-2.5 py-0.5 text-crema/70 ring-1 ring-sand/15">Con immagine</span> : null}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-espresso/60 p-4 text-sm text-crema/65 ring-1 ring-sand/10">
            Alla conferma il bot dà il ruolo <strong className="text-crema">{o.shopOrderLabel}</strong> e manda il ringraziamento.
          </div>
        )}
      </div>

      <AnimatePresence initial={false}>
        {rejecting ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="relative overflow-hidden">
            <input
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 300))}
              placeholder="Perché? (es. non vedo il pagamento su PayPal)"
              className="mt-4 w-full rounded-2xl bg-espresso/70 px-4 py-3 text-sm text-crema outline-none ring-1 ring-[#a83a2c]/40 placeholder:text-crema/30 focus:ring-2 focus:ring-[#f0a493]/60"
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="relative mt-5 flex flex-wrap items-center gap-2">
        {!rejecting ? (
          <>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void run("ok", { action: "confirm", ticketId: o.ticketId }, isSponsor ? "Confermato: la sponsor è partita" : "Confermato: ruolo assegnato")}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#3fb67a] to-[#7be0a5] px-5 py-2.5 text-sm font-semibold text-ink shadow-[0_10px_30px_-10px_#3fb67a] transition-[transform,filter] hover:brightness-110 active:scale-[0.97] disabled:opacity-50"
            >
              {busy === "ok" ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />} Pagamento ricevuto
            </button>
            <button type="button" disabled={!!busy} onClick={() => setRejecting(true)} className="inline-flex items-center gap-2 rounded-full bg-crema/[0.05] px-4 py-2.5 text-sm font-semibold text-crema/70 ring-1 ring-sand/15 transition-colors hover:bg-[#a83a2c]/15 hover:text-[#f0a493]">
              <X className="size-4" /> Non lo trovo
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void run("no", { action: "reject", ticketId: o.ticketId, reason }, "Ordine segnato come non pagato")}
              className="inline-flex items-center gap-2 rounded-full bg-[#a83a2c]/80 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_30px_-12px_#a83a2c] disabled:opacity-50"
            >
              {busy === "no" ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />} Conferma: non pagato
            </button>
            <button type="button" onClick={() => setRejecting(false)} className="px-3 py-2 text-sm text-crema/50 hover:text-crema">
              Annulla
            </button>
          </>
        )}
        <a href={ticketHref(o.ticketId)} className="ml-auto inline-flex items-center gap-1.5 text-sm text-crema/50 transition-colors hover:text-crema">
          <MessageSquare className="size-4" /> Apri il ticket
        </a>
      </div>

      <AnimatePresence>
        {zoom ? (
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setZoom(null)}
            className="fixed inset-0 z-[90] grid place-items-center bg-black/80 p-6 backdrop-blur-sm"
            aria-label="Chiudi"
          >
            <motion.img initial={{ scale: 0.9 }} animate={{ scale: 1 }} src={zoom} alt="" className="max-h-full max-w-full rounded-2xl shadow-2xl" />
          </motion.button>
        ) : null}
      </AnimatePresence>
    </motion.article>
  );
}

function CampaignCard({ c, reload }: { c: SponsorCampaign; reload: () => void }) {
  const { busy, run } = useAct(reload);
  const [renewOpen, setRenewOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const Icon = PRODUCT_ICON[c.product] || Megaphone;
  const perm = c.endAt == null && c.product !== "events";
  const pct = c.totalDays && c.daysLeft != null ? Math.max(0, Math.min(100, (c.daysLeft / c.totalDays) * 100)) : 100;
  const soon = c.daysLeft != null && c.daysLeft <= 2;
  const ended = c.status === "ended";

  return (
    <motion.article layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn("relative overflow-hidden rounded-3xl p-5 ring-1", ended ? "bg-crema/[0.02] ring-sand/10" : "bg-gradient-to-br from-crema/[0.07] to-crema/[0.02] ring-sand/15")}>
      {!ended ? <span aria-hidden className={cn("pointer-events-none absolute -right-14 -top-14 size-40 rounded-full blur-3xl", soon ? "bg-[#f0a493]/25" : "bg-caramel/20")} /> : null}
      <div className="relative flex items-start gap-3">
        {c.imageUrl ? (
          <img src={c.imageUrl} alt="" className="size-12 shrink-0 rounded-2xl object-cover ring-1 ring-sand/20" />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-caramel/15 ring-1 ring-caramel/30">
            <Icon className="size-5 text-caramel" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-crema">{c.title}</p>
          <p className="truncate text-xs text-crema/50">
            {c.productName}
            {c.amountEur > 0 ? ` · ${euro(c.amountEur)}` : ""}
          </p>
        </div>
        {!ended ? (
          <span className="relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#3fb67a]/15 px-2.5 py-1 text-[0.7rem] font-semibold text-[#7be0a5] ring-1 ring-[#3fb67a]/30">
            <span className="size-1.5 rounded-full bg-[#7be0a5] shadow-[0_0_8px_#7be0a5] motion-safe:animate-pulse" /> Attiva
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-crema/[0.05] px-2.5 py-1 text-[0.7rem] font-semibold text-crema/50 ring-1 ring-sand/15">Finita</span>
        )}
      </div>

      {/* chi l'ha comprata */}
      <div className="relative mt-4 flex items-center gap-2.5 rounded-2xl bg-espresso/50 px-3 py-2 ring-1 ring-sand/10">
        {c.userId ? (
          <Avatar src={c.buyerAvatarUrl} name={c.buyerName} userId={c.userId} className="size-7 rounded-full" />
        ) : (
          <span className="grid size-7 place-items-center rounded-full bg-crema/[0.06] text-xs text-crema/45">?</span>
        )}
        <span className="min-w-0 flex-1 truncate text-sm text-crema/75">{c.userId ? c.buyerName || "Utente" : "Acquirente non noto"}</span>
        {c.channelId && c.guildId && !ended ? (
          <a
            href={`https://discord.com/channels/${c.guildId}/${c.channelId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#5865f2]/20 px-2.5 py-1 text-xs font-semibold text-[#c9cdfb] ring-1 ring-[#5865f2]/40 transition-colors hover:bg-[#5865f2]/30"
          >
            Apri su Discord <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>

      {c.channelName ? <p className="relative mt-2 truncate font-mono text-xs text-crema/45">{c.channelName}</p> : null}

      {c.activateError && !ended ? (
        <p className="relative mt-3 flex items-start gap-2 rounded-2xl bg-[#a83a2c]/15 px-3 py-2 text-xs text-[#f0a493] ring-1 ring-[#a83a2c]/30">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Il bot non è riuscito a pubblicarla: {c.activateError}
        </p>
      ) : null}

      <div className="relative mt-4">
        {c.product === "events" && c.eventsTotal != null ? (
          <>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-crema/60">Serate film usate (le conta il bot)</span>
              <span className="font-semibold lining-nums text-crema">
                {c.eventsDone} / {c.eventsTotal}
              </span>
            </div>
            <div className="mt-2 flex gap-1">
              {Array.from({ length: c.eventsTotal }).map((_, i) => (
                <span key={i} className={cn("h-2 flex-1 rounded-full", i < c.eventsDone ? "bg-gradient-to-r from-caramel to-ember shadow-[0_0_8px_var(--color-caramel)]" : "bg-crema/10")} />
              ))}
            </div>
          </>
        ) : perm ? (
          <p className="text-sm text-crema/60">
            Permanente · dal {shortDate(c.startAt)}
          </p>
        ) : (
          <>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-crema/60">{ended ? `Finita il ${shortDate(c.endedAt)}` : `Fino al ${shortDate(c.endAt)}`}</span>
              {!ended ? (
                <span className={cn("font-semibold lining-nums", soon ? "text-[#f0a493]" : "text-crema")}>
                  {c.daysLeft === 0 ? "ultimo giorno" : `${c.daysLeft} ${c.daysLeft === 1 ? "giorno" : "giorni"}`}
                </span>
              ) : null}
            </div>
            {!ended ? (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-crema/10">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                  className={cn("h-full rounded-full", soon ? "bg-gradient-to-r from-[#f0a493] to-[#ff6b6b] shadow-[0_0_10px_#ff6b6b]" : "bg-gradient-to-r from-caramel to-ember shadow-[0_0_10px_var(--color-caramel)]")}
                />
              </div>
            ) : null}
          </>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          {(c.pings || []).map((p, i) => (
            <span
              key={i}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ring-1",
                p.sentAt ? "bg-[#3fb67a]/12 text-[#7be0a5] ring-[#3fb67a]/25" : "bg-crema/[0.06] text-crema/70 ring-sand/15",
              )}
            >
              <BellRing className="size-3" /> {p.sentAt ? `fatto ${dateTime(p.sentAt)}` : dateTime(p.at)}
            </span>
          ))}
          {c.tonight ? <span className="rounded-full bg-caramel/20 px-2.5 py-0.5 font-semibold text-crema ring-1 ring-caramel/40">Sponsor di stasera</span> : null}
          {c.newUserPing ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-crema/[0.06] px-2.5 py-0.5 text-crema/70 ring-1 ring-sand/15">
              <UserPlus className="size-3" /> Ping ai nuovi
            </span>
          ) : null}
        </div>
      </div>

      {/* dettagli */}
      <dl className="relative mt-4 grid grid-cols-2 gap-2 text-xs">
        {(
          [
            ["Iniziata", c.startAt ? `${shortDate(c.startAt)} · da ${Math.max(0, Math.round((Date.now() - new Date(c.startAt).getTime()) / 86_400_000))} giorni` : "—"],
            [
              "Durata",
              c.product === "events"
                ? c.eventsTotal == null
                  ? "Evento stagionale"
                  : `${c.eventsTotal} serate film`
                : c.totalDays
                  ? `${c.totalDays} giorni`
                  : "Permanente",
            ],
            ...(c.product === "channel" || c.product === "blog"
              ? ([
                  ["@everyone", c.pings?.length ? `${c.pings.filter((p) => p.sentAt).length} fatti su ${c.pings.length}` : "—"],
                  ["Ping ai nuovi", c.newUserPing ? "Sì" : "No"],
                ] as [string, string][])
              : []),
          ] as [string, string][]
        ).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-crema/[0.03] px-3 py-2 ring-1 ring-sand/10">
            <dt className="text-crema/40">{k}</dt>
            <dd className="mt-0.5 font-semibold text-crema/85">{v}</dd>
          </div>
        ))}
      </dl>

      {c.inviteUrl || c.text ? (
        <details className="group relative mt-3 rounded-2xl bg-crema/[0.03] px-3 py-2 text-xs ring-1 ring-sand/10">
          <summary className="cursor-pointer list-none font-semibold text-crema/70 marker:hidden">
            <span className="group-open:hidden">Mostra l’annuncio</span>
            <span className="hidden group-open:inline">Nascondi l’annuncio</span>
          </summary>
          {c.text ? <p className="mt-2 whitespace-pre-wrap leading-relaxed text-crema/65">{c.text}</p> : null}
          {c.inviteUrl ? (
            <a href={c.inviteUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-[#00a8fc] hover:underline">
              {c.inviteUrl} <ExternalLink className="size-3" />
            </a>
          ) : null}
        </details>
      ) : null}

      {c.history?.length ? (
        <ul className="relative mt-3 space-y-1 border-l border-sand/15 pl-3 text-[0.7rem] text-crema/50">
          {c.history.slice(0, 4).map((h, i) => (
            <li key={i} className="relative">
              <span aria-hidden className="absolute -left-[0.95rem] top-1.5 size-1.5 rounded-full bg-caramel/70" />
              <span className="text-crema/35">{h.at ? shortDate(h.at) : ""}</span> {h.what}
            </li>
          ))}
        </ul>
      ) : null}

      <AnimatePresence initial={false}>
        {renewOpen ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="relative overflow-hidden">
            <div className="mt-4 flex flex-wrap gap-2">
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!!busy}
                  onClick={() => void run(`r${d}`, { action: "renew", campaignId: c.id, days: d }, ended ? "Sponsor riattivata" : `Rinnovata di ${d} giorni`)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-caramel/15 px-4 py-2 text-sm font-semibold text-crema ring-1 ring-caramel/40 transition-colors hover:bg-caramel/25 disabled:opacity-50"
                >
                  {busy === `r${d}` ? <Loader2 className="size-3.5 animate-spin" /> : null}+{d} giorni
                </button>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="relative mt-4 flex flex-wrap items-center gap-2">
        {c.product !== "events" || c.eventsTotal == null ? (
          <button type="button" onClick={() => setRenewOpen((x) => !x)} className="inline-flex items-center gap-1.5 rounded-full bg-crema/[0.06] px-3.5 py-2 text-xs font-semibold text-crema/80 ring-1 ring-sand/15 hover:bg-crema/10">
            <CalendarPlus className="size-3.5" /> {ended ? "Riattiva" : "Rinnova"}
          </button>
        ) : null}
        {!ended && c.product === "events" ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void run("ev", { action: "event_done", campaignId: c.id }, "Serata aggiunta a mano")}
            className="inline-flex items-center gap-1.5 rounded-full bg-caramel/15 px-3.5 py-2 text-xs font-semibold text-crema ring-1 ring-caramel/40 hover:bg-caramel/25 disabled:opacity-50"
          >
            {busy === "ev" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} +1 serata a mano
          </button>
        ) : null}
        {!ended && c.product === "events" ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void run("tn", { action: "tonight", campaignId: c.id }, c.tonight ? "Tolta dalla serata di stasera" : "Su /seratafilm stasera c’è la scritta dello sponsor")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold ring-1 disabled:opacity-50",
              c.tonight ? "bg-caramel/25 text-crema ring-caramel/50" : "bg-crema/[0.06] text-crema/80 ring-sand/15 hover:bg-crema/10",
            )}
          >
            {busy === "tn" ? <Loader2 className="size-3.5 animate-spin" /> : <Clapperboard className="size-3.5" />}
            {c.tonight ? "Togli da stasera" : "Sponsor di stasera"}
          </button>
        ) : null}
        {!ended && c.everyoneLeft > 0 && c.product !== "events" ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void run("ev1", { action: "everyone", campaignId: c.id }, "@everyone mandato adesso")}
            className="inline-flex items-center gap-1.5 rounded-full bg-crema/[0.06] px-3.5 py-2 text-xs font-semibold text-crema/80 ring-1 ring-sand/15 hover:bg-crema/10 disabled:opacity-50"
          >
            {busy === "ev1" ? <Loader2 className="size-3.5 animate-spin" /> : <Megaphone className="size-3.5" />}
            Anticipa il prossimo @everyone
          </button>
        ) : null}
        {!ended && c.activateError ? (
          <button type="button" disabled={!!busy} onClick={() => void run("re", { action: "retry", campaignId: c.id }, "Pubblicata")} className="inline-flex items-center gap-1.5 rounded-full bg-crema/[0.06] px-3.5 py-2 text-xs font-semibold text-crema/80 ring-1 ring-sand/15 hover:bg-crema/10">
            <RefreshCw className="size-3.5" /> Riprova
          </button>
        ) : null}
        {!ended ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => (confirmEnd ? void run("end", { action: "end", campaignId: c.id }, "Sponsor chiusa") : setConfirmEnd(true))}
            onMouseLeave={() => setConfirmEnd(false)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold ring-1 transition-colors",
              confirmEnd ? "bg-[#a83a2c]/80 text-white ring-[#a83a2c]" : "bg-crema/[0.04] text-crema/55 ring-sand/15 hover:text-[#f0a493]",
            )}
          >
            {busy === "end" ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />} {confirmEnd ? "Sicuro? Toglie tutto" : "Termina"}
          </button>
        ) : null}
        {c.ticketId ? (
          <a href={ticketHref(c.ticketId)} className="ml-auto text-xs text-crema/45 hover:text-crema">
            Ticket
          </a>
        ) : null}
      </div>
    </motion.article>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="grid place-items-center rounded-3xl border border-dashed border-sand/15 px-6 py-14 text-center">
      <Check className="size-8 text-caramel/60" />
      <p className="mt-3 text-sm text-crema/50">{text}</p>
    </div>
  );
}

const TIER_STYLE: Record<string, string> = {
  "VIP+": "bg-gradient-to-r from-[#f5c542] to-ember bg-clip-text text-transparent",
  VIP: "text-caramel",
  Donator: "text-[#7be0a5]",
};

const HISTORY_KIND: Record<HistoryItem["kind"], { label: string; cls: string; icon: typeof Hash }> = {
  order_paid: { label: "Pagato", cls: "bg-[#3fb67a]/15 text-[#7be0a5] ring-[#3fb67a]/30", icon: BadgeCheck },
  order_rejected: { label: "Non pagato", cls: "bg-[#a83a2c]/15 text-[#f0a493] ring-[#a83a2c]/30", icon: X },
  purchase: { label: "Acquisto", cls: "bg-[#f5c542]/12 text-[#f5d77a] ring-[#f5c542]/30", icon: Crown },
  sponsor_start: { label: "Sponsor iniziata", cls: "bg-caramel/15 text-crema ring-caramel/35", icon: Megaphone },
  sponsor_end: { label: "Sponsor finita", cls: "bg-crema/[0.06] text-crema/60 ring-sand/15", icon: Power },
};

function HistoryRow({ h }: { h: HistoryItem }) {
  const k = HISTORY_KIND[h.kind];
  const Icon = k.icon;
  const inner = (
    <>
      <span className={cn("relative grid size-9 shrink-0 place-items-center rounded-xl ring-1", k.cls)}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-crema">{h.title}</span>
        <span className="flex items-center gap-1.5 text-xs text-crema/45">
          {h.userId ? <Avatar src={h.avatarUrl} name={h.who} userId={h.userId} className="size-4 rounded-full" noPresence /> : null}
          <span className="truncate">{h.who || (h.kind.startsWith("sponsor") ? "acquirente non noto" : "—")}</span>
          <span>· {shortDate(h.at)}</span>
        </span>
      </span>
      {h.amountEur ? <span className="text-sm font-semibold lining-nums text-crema/80">{euro(h.amountEur)}</span> : null}
      <span className={cn("hidden rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 sm:inline", k.cls)}>{k.label}</span>
    </>
  );
  return (
    <li>
      {h.ticketId ? (
        <a href={ticketHref(h.ticketId)} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-crema/[0.04]">
          {inner}
        </a>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3">{inner}</div>
      )}
    </li>
  );
}

export function OrdersBoard() {
  const { token, access } = useStaff();
  const [data, setData] = useState<StaffOrdersData | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("pending");

  const reload = useCallback(async () => {
    const r = await loadStaffOrders(token);
    if (!r.ok) return setErr(r.message);
    setErr("");
    setData(r.data);
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /* tempo reale: il bot avvisa quando cambiano ordini, sponsor, acquisti o ticket; in più un controllo lento di riserva */
  useLiveRefresh(reload, { topics: ["sales", "tickets"], intervalMs: 90_000, boot: false, enabled: Boolean(access.isHighStaff) });

  if (!access.isHighStaff) return <Empty text="Questa pagina è solo per l’High Staff." />;
  if (err && !data) return <p className="rounded-2xl bg-[#a83a2c]/15 px-4 py-3 text-sm text-[#f0a493]">{err}</p>;
  if (!data)
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="size-6 animate-spin text-caramel" />
      </div>
    );

  const history = data.history || [];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Da controllare" value={data.pending.length} icon={BadgeCheck} glow="bg-ember" on={tab === "pending"} onClick={() => setTab("pending")} />
        <Stat label="Sponsor attive" value={data.active.length} icon={Megaphone} glow="bg-caramel" on={tab === "active"} onClick={() => setTab("active")} />
        <Stat label="Pacchetti comprati" value={data.vips.length} icon={Crown} glow="bg-[#f5c542]" on={tab === "vip"} onClick={() => setTab("vip")} />
        <Stat label="Storico" value={history.length} icon={History} glow="bg-sand" on={tab === "history"} onClick={() => setTab("history")} />
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
          {tab === "pending" ? (
            data.pending.length ? (
              <div className="grid gap-4">
                <AnimatePresence>
                  {data.pending.map((o) => (
                    <PendingCard key={o.ticketId} o={o} reload={reload} />
                  ))}
                </AnimatePresence>
              </div>
            ) : (
              <Empty text="Nessun pagamento da controllare. Tutto in ordine!" />
            )
          ) : null}

          {tab === "active" ? (
            data.active.length ? (
              <div className="grid gap-4 md:grid-cols-2">
                {data.active.map((c) => (
                  <CampaignCard key={c.id} c={c} reload={reload} />
                ))}
              </div>
            ) : (
              <Empty text="Nessuna sponsor attiva in questo momento." />
            )
          ) : null}

          {tab === "vip" ? (
            data.vips.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {data.vips.map((v) => (
                  <div key={v.userId} className="flex items-center gap-3 rounded-2xl bg-crema/[0.04] px-3 py-2.5 ring-1 ring-sand/15">
                    <Avatar src={v.avatarUrl} name={v.name} userId={v.userId} className="size-9 rounded-full" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-crema">{v.name}</p>
                      <p className="text-xs">
                        <span className={cn("font-bold", TIER_STYLE[v.tier] || "text-caramel")}>{v.tier}</span>
                        {v.boughtAt ? <span className="text-crema/40"> · dal {shortDate(v.boughtAt)}</span> : null}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty text="Nessun pacchetto comprato ancora (quelli regalati o vinti non contano)." />
            )
          ) : null}

          {tab === "history" ? (
            <div className="space-y-8">
              {history.length ? (
                <ul className="divide-y divide-sand/10 overflow-hidden rounded-3xl bg-crema/[0.03] ring-1 ring-sand/15">
                  {history.map((h) => (
                    <HistoryRow key={h.id} h={h} />
                  ))}
                </ul>
              ) : (
                <Empty text="Ancora niente nello storico." />
              )}
              {data.ended.length ? (
                <section>
                  <h3 className="mb-3 text-sm font-semibold text-crema/70">Sponsor finite (si possono riattivare)</h3>
                  <div className="grid gap-4 md:grid-cols-2">
                    {data.ended.map((c) => (
                      <CampaignCard key={c.id} c={c} reload={reload} />
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
