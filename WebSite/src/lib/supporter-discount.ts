"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { apiUrl } from "@/lib/api";
import type { Promo } from "@/lib/promo";
import { promoPrice, usePromo } from "@/lib/promo";

export type SupporterDiscount = {
  percent: number;
  tier: "vip" | "vipplus";
  role: string;
  text: string;
};

export type OwnedDonationTier = "donator" | "vip" | "vipPlus" | null;

const TIER_RANK: Record<string, number> = { donator: 1, vip: 2, vipPlus: 3 };

export function normalizeDonationTier(raw?: string | null): Exclude<OwnedDonationTier, null> | null {
  const t = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/[^a-z]/g, "");
  if (t === "vipplus" || t === "vippluss") return "vipPlus";
  if (t === "vip") return "vip";
  if (t === "donator" || t === "donor") return "donator";
  return null;
}

/** Upgrade = pacchetto più alto di quello che hai → regalo facoltativo. Altrimenti obbligatorio. */
export function giftRequiredForTier(owned: OwnedDonationTier, target?: string | null) {
  const want = normalizeDonationTier(target);
  if (!want) return false;
  const ownedRank = owned ? TIER_RANK[owned] || 0 : 0;
  return ownedRank >= (TIER_RANK[want] || 0);
}

/** Sconto effettivo per una riga: promo e/o VIP (VIP non vale sulle sponsor permanenti). */
export function shopPrice(n: number, promo: Promo | null, supporter: SupporterDiscount | null, opts?: { permanent?: boolean }) {
  const pct = Math.max(promo?.percent || 0, opts?.permanent ? 0 : supporter?.percent || 0);
  if (pct <= 0) return n;
  return Math.round(n * (100 - pct)) / 100;
}

export function shopDiscountPercent(promo: Promo | null, supporter: SupporterDiscount | null, opts?: { permanent?: boolean }) {
  return Math.max(promo?.percent || 0, opts?.permanent ? 0 : supporter?.percent || 0);
}

export type SupporterShopInfo = {
  discount: SupporterDiscount | null;
  ownedTier: OwnedDonationTier;
};

/** Carica sconto VIP/VIP+ e pacchetto già posseduto (per il regalo). */
export function useSupporterShopInfo(): SupporterShopInfo {
  const { token, ready } = useAuth();
  const [info, setInfo] = useState<SupporterShopInfo>({ discount: null, ownedTier: null });

  useEffect(() => {
    if (!ready || !token) {
      setInfo({ discount: null, ownedTier: null });
      return;
    }
    let alive = true;
    (async () => {
      try {
        const r = await fetch(apiUrl("/webhooks/site-supporter-discount"), {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          credentials: "include",
          cache: "no-store",
        });
        const j = await r.json().catch(() => null);
        if (!alive) return;
        if (!r.ok || !j?.ok) {
          setInfo({ discount: null, ownedTier: null });
          return;
        }
        const d = j.discount && Number(j.discount.percent) > 0 ? j.discount : null;
        setInfo({
          discount: d
            ? {
                percent: Number(d.percent) || 0,
                tier: d.tier === "vipplus" ? "vipplus" : "vip",
                role: String(d.role || (d.tier === "vipplus" ? "VIP+" : "VIP")),
                text: String(d.text || ""),
              }
            : null,
          ownedTier: normalizeDonationTier(j.ownedTier),
        });
      } catch {
        if (alive) setInfo({ discount: null, ownedTier: null });
      }
    })();
    return () => {
      alive = false;
    };
  }, [ready, token]);

  return info;
}

/** Carica lo sconto VIP/VIP+ acquistato per l’utente loggato. */
export function useSupporterDiscount(): SupporterDiscount | null {
  return useSupporterShopInfo().discount;
}

/** Promo + sconto VIP insieme (per i componenti prezzo). */
export function useShopDiscounts() {
  const promo = usePromo();
  const { discount: supporter } = useSupporterShopInfo();
  return { promo, supporter, price: (n: number, opts?: { permanent?: boolean }) => shopPrice(n, promo, supporter, opts) };
}

/** Compat: prezzo scontato solo promo (le card usano useShopDiscounts). */
export { promoPrice };
