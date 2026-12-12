import { staffFetch } from "./staff";
import type { ShopOrderSponsorInfo } from "./tickets";

/** Ordine arrivato dal checkout (ticket con pagamento da verificare). */
export type StaffOrder = {
  ticketId: string;
  ticketNumber: number;
  userId: string;
  authorName: string;
  authorAvatarUrl: string;
  createdAt: string | null;
  shopOrderKind: "donazione" | "sponsor" | string | null;
  shopOrderTier: string | null;
  shopOrderLabel: string | null;
  shopOrderAmountEur: number | null;
  shopOrderRefCode: string | null;
  shopOrderStatus: "pending" | "completed" | "rejected" | string | null;
  shopOrderCompletedAt: string | null;
  shopOrderRejectReason: string | null;
  shopOrderSponsor: ShopOrderSponsorInfo | null;
  proofUrls?: string[];
};

export type SponsorCampaign = {
  id: string;
  guildId: string;
  /** ultime voci della sua storia, dalla più recente */
  history: { at: string | null; what: string }[];
  userId: string;
  buyerName: string;
  buyerAvatarUrl: string;
  ticketId: string;
  product: "channel" | "blog" | "website" | "events";
  productName: string;
  label: string;
  amountEur: number;
  title: string;
  text: string;
  inviteUrl: string;
  imageUrl: string;
  emoji: string;
  /** ༄emoji︲nome᲼server (canale o post) */
  channelName: string;
  /** ping @everyone programmati: at null = appena online */
  pings: { at: string | null; sentAt: string | null }[];
  /** passaggi: è lo sponsor della serata film di stasera */
  tonight: boolean;
  startAt: string | null;
  endAt: string | null;
  daysLeft: number | null;
  totalDays: number | null;
  status: "active" | "ended";
  channelId: string;
  activateError: string;
  extraEveryone: number;
  everyoneLeft: number;
  newUserPing: boolean;
  eventsTotal: number | null;
  eventsDone: number;
  endedAt: string | null;
  endedReason: string;
};

/** Solo chi ha comprato Donator/VIP/VIP+ (non i ruoli regalati o vinti). */
export type VipBuyer = { userId: string; name: string; avatarUrl: string; tier: "Donator" | "VIP" | "VIP+"; boughtAt?: string };

/** Storico unico: ordini chiusi, acquisti registrati, sponsor iniziate e finite. */
export type HistoryItem = {
  id: string;
  at: string;
  kind: "order_paid" | "order_rejected" | "purchase" | "sponsor_start" | "sponsor_end";
  title: string;
  who: string;
  userId: string;
  avatarUrl: string;
  amountEur: number | null;
  ticketId: string;
};

export type StaffOrdersData = {
  pending: StaffOrder[];
  recent: StaffOrder[];
  active: SponsorCampaign[];
  ended: SponsorCampaign[];
  vips: VipBuyer[];
  history: HistoryItem[];
};

const PATH = "/webhooks/site-staff-orders";

export const loadStaffOrders = (token: string) => staffFetch<StaffOrdersData>(PATH, token);

export type StaffOrderAction =
  | { action: "confirm"; ticketId: string }
  | { action: "reject"; ticketId: string; reason?: string }
  | { action: "renew"; campaignId: string; days: number }
  | { action: "end" | "everyone" | "event_done" | "retry" | "tonight"; campaignId: string };

export const staffOrderAction = (token: string, body: StaffOrderAction) =>
  staffFetch<{ campaign?: SponsorCampaign }>(PATH, token, { method: "POST", body });

/** «20 dic, 21:00» */
export function dateTime(iso: string | null | undefined) {
  if (!iso) return "appena online";
  return new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function euro(n: number | null | undefined) {
  return `${Number(n || 0).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}

/** «2 ore fa», «3 giorni fa». */
export function ago(iso: string | null | undefined) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "adesso";
  if (m < 60) return `${m} min fa`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${h === 1 ? "ora" : "ore"} fa`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? "giorno" : "giorni"} fa`;
}
