/** Link PayPal.me con solo importo — niente note (le note spingono «Beni e servizi»). */

export const PAYPAL_ME_BASE = "https://paypal.me/vinilishop";

function moneyPath(amount?: number | null): string {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return "";
  /* PayPal.me: /user/12.50 — due decimali, punto */
  return `/${n.toFixed(2)}`;
}

/**
 * URL PayPal.me con prezzo già impostato.
 * Nessuna query `note`: il pagamento va fatto come Amici e famiglia, senza messaggio.
 */
export function buildPayPalMeUrl(opts: { base?: string; amount?: number | null }): string {
  const base = String(opts.base || PAYPAL_ME_BASE).replace(/\/+$/, "");
  return `${base}${moneyPath(opts.amount)}`;
}

export function formatEuroIt(amount: number): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
