"use client";

import { buildPayPalMeUrl, formatEuroIt, PAYPAL_ME_BASE } from "@/lib/paypalCheckout";

type Props = {
  amountEuro: number;
  className?: string;
  children?: React.ReactNode;
};

/** Link PayPal.me con solo importo (niente note). Preferire PaymentCheckoutModal per il flusso completo. */
export function PayPalCheckoutButton({ amountEuro, className, children }: Props) {
  const href = buildPayPalMeUrl({ base: PAYPAL_ME_BASE, amount: amountEuro });
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={
        className ||
        "inline-flex items-center justify-center rounded-xl bg-[#0070ba] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#005ea6]"
      }
    >
      {children || `Paga ${formatEuroIt(amountEuro)} con PayPal`}
    </a>
  );
}
