import { staffFetch, type ApiRes } from "@/lib/staff";

const COOKIE = "vc_staff_ref";
const COOKIE_DAYS = 30;

export type ReferralStaff = {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
};

export type ReferralPending = {
  code: string;
  staffUserId: string;
  at: string;
  source?: string;
};

export type ReferralSale = {
  id: string;
  staffUserId: string;
  buyerUserId: string;
  kind: string;
  amountEur: number;
  percent: number;
  commissionEur: number;
  status: string;
  sponsorMeta?: { days?: number | null; event?: boolean; label?: string } | null;
  code?: string;
  correctedBy?: string | null;
  note?: string;
  createdAt?: string | null;
  staff?: ReferralStaff | null;
  buyer?: ReferralStaff | null;
};

export type StaffReferralMe = {
  ok: true;
  me: ReferralStaff & { userId: string };
  links: { code: string; landing: string; donazioni: string; sponsor: string };
  sales: ReferralSale[];
  totals: { pendingEur: number; paidEur: number };
  isHighStaff: boolean;
  allSales: ReferralSale[] | null;
  allTotals: { pendingEur: number; paidEur: number } | null;
  packagePrices: Record<string, number>;
  commissionHints: Record<string, string>;
};

function cookieExpire(): string {
  return new Date(Date.now() + COOKIE_DAYS * 864e5).toUTCString();
}

export function readReferralCookie(): string {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]).trim().toLowerCase() : "";
}

export function writeReferralCookie(code: string) {
  if (typeof document === "undefined") return;
  const c = String(code || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 32);
  if (!c) return;
  document.cookie = `${COOKIE}=${encodeURIComponent(c)}; Path=/; Expires=${cookieExpire()}; SameSite=Lax`;
}

export function clearReferralCookie() {
  if (typeof document === "undefined") return;
  document.cookie = `${COOKIE}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
}

export async function resolveReferralPublic(code: string): Promise<ApiRes<{ code: string; staff: ReferralStaff }>> {
  try {
    const r = await fetch(`/webhooks/site-referral/${encodeURIComponent(code)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin",
    });
    const data = (await r.json().catch(() => null)) as any;
    if (!r.ok || !data?.ok) {
      return { ok: false, message: String(data?.message || "Link non valido."), status: r.status, error: data?.error };
    }
    return { ok: true, data: { code: String(data.code || code), staff: data.staff } };
  } catch {
    return { ok: false, message: "Rete non disponibile." };
  }
}

export async function bindReferral(token: string | null | undefined, code: string): Promise<ApiRes<{ pending: ReferralPending; staff: ReferralStaff }>> {
  if (!token) return { ok: false, message: "Accedi per collegare il referral al tuo account." };
  try {
    const r = await fetch(`/webhooks/site-referral/${encodeURIComponent(code)}/bind`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    });
    const data = (await r.json().catch(() => null)) as any;
    if (!r.ok || !data?.ok) {
      return { ok: false, message: String(data?.message || "Bind non riuscito."), status: r.status, error: data?.error };
    }
    return { ok: true, data: { pending: data.pending, staff: data.staff } };
  } catch {
    return { ok: false, message: "Rete non disponibile." };
  }
}

export async function loadReferralPending(token?: string | null): Promise<{ pending: ReferralPending | null; staff: ReferralStaff | null }> {
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch("/webhooks/site-referral-pending", { headers, cache: "no-store", credentials: "same-origin" });
    const data = (await r.json().catch(() => null)) as any;
    if (!r.ok || !data?.ok) return { pending: null, staff: null };
    return { pending: data.pending || null, staff: data.staff || null };
  } catch {
    return { pending: null, staff: null };
  }
}

export async function clearReferralPending(token: string): Promise<void> {
  clearReferralCookie();
  await fetch("/webhooks/site-referral-clear", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    credentials: "same-origin",
  }).catch(() => null);
}

export function loadStaffReferralMe(token: string) {
  return staffFetch<StaffReferralMe>("/webhooks/site-staff-referral", token);
}

export function staffReferralAction(token: string, body: Record<string, unknown>) {
  return staffFetch<{ ok: boolean; sale?: ReferralSale; message?: string }>("/webhooks/site-staff-referral", token, {
    method: "POST",
    body,
  });
}

/** Applica cookie/ref da URL e opzionalmente bind se loggato. */
export async function applyReferralFromCode(code: string, token?: string | null) {
  const c = String(code || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  if (!c) return { ok: false as const, message: "Codice mancante." };
  writeReferralCookie(c);
  const pub = await resolveReferralPublic(c);
  if (!pub.ok) return pub;
  if (token) {
    const b = await bindReferral(token, c);
    if (b.ok) return { ok: true as const, staff: b.data.staff, code: c };
    /* cookie resta anche se bind fallisce (es. self) */
    if (b.error === "self_referral") return b;
  }
  return { ok: true as const, staff: pub.data.staff, code: c };
}
