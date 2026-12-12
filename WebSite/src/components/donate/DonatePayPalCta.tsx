"use client";

import { useState } from "react";
import { Heart } from "lucide-react";
import { useShopDiscounts } from "@/lib/supporter-discount";
import { PaymentCheckoutModal, type PaymentCheckoutPayload } from "@/components/checkout/PaymentCheckoutModal";
import { cn } from "@/lib/cn";

type Props = {
  role: string;
  amount: number;
  ctaLabel: string;
  starred?: boolean;
  /** donator | vip | vipplus */
  tierId?: string;
};

function tierFromId(id?: string, role?: string): string {
  const t = String(id || "").toLowerCase();
  if (t === "vipplus" || t === "vip+") return "vipPlus";
  if (t === "vip") return "vip";
  if (t === "donator") return "donator";
  const r = String(role || "").toLowerCase();
  if (r.includes("vip+")) return "vipPlus";
  if (r === "vip") return "vip";
  return "donator";
}

/** Apre il checkout donazione. */
export function DonatePayPalCta({ role, amount, ctaLabel, starred, tierId }: Props) {
  const { price } = useShopDiscounts();
  const pay = price(amount);
  const [open, setOpen] = useState(false);
  const payload: PaymentCheckoutPayload = {
    kind: "donazione",
    label: role,
    amountEuro: pay,
    tier: tierFromId(tierId, role),
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "relative mt-8 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 font-semibold transition-[transform,filter,box-shadow] duration-200 ease-out hover:-translate-y-0.5 active:scale-[0.97]",
          starred
            ? "bg-gradient-to-r from-caramel to-ember text-ink shadow-[0_12px_30px_-10px_rgba(226, 85, 255,0.7)] hover:brightness-110"
            : "bg-crema/8 text-crema ring-1 ring-sand/25 hover:bg-crema/12",
        )}
      >
        <Heart className="size-4" /> {ctaLabel}
      </button>
      <PaymentCheckoutModal open={open} onClose={() => setOpen(false)} payload={payload} />
    </>
  );
}
