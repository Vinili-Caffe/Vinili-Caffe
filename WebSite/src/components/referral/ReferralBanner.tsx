"use client";

import { Link2, X } from "lucide-react";
import { clearReferralCookie, clearReferralPending } from "@/lib/staffReferral";
import { useActiveReferral } from "@/lib/useActiveReferral";
import { Avatar } from "@/components/Avatar";

/** Banner su donazioni/sponsor: referral attivo (il codice va nel wizard, non su PayPal). */
export function ReferralBanner({ kind }: { kind: "donazioni" | "sponsor" }) {
  const { staff, code, token, setStaff, setCode } = useActiveReferral();

  if (!staff) return null;

  return (
    <div className="mb-8 rounded-2xl bg-caramel/10 px-4 py-3 ring-1 ring-caramel/30 sm:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar src={staff.avatarUrl} name={staff.displayName} className="size-9 shrink-0 rounded-full" userId={staff.userId} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-crema">
            Acquisto tramite <span className="text-ember">{staff.displayName}</span>
          </p>
          <p className="mt-0.5 text-xs text-crema/55">
            {kind === "sponsor" ? "Sponsor" : "Donazione"} collegata al referral. Nel pagamento PayPal{" "}
            <strong className="text-crema/75">non</strong> mettere note: il codice{" "}
            <code className="rounded bg-espresso/60 px-1.5 py-0.5 text-crema/80">{code}</code> resta sul sito (wizard + ticket).
          </p>
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-full bg-crema/8 px-3 py-1.5 text-xs font-semibold text-crema/70 hover:bg-crema/12"
          onClick={() => {
            setStaff(null);
            setCode("");
            if (token) void clearReferralPending(token);
            else clearReferralCookie();
          }}
        >
          <X className="size-3.5" /> Rimuovi
        </button>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[0.7rem] text-crema/40">
        <Link2 className="size-3" /> Codice <span className="font-mono text-crema/55">{code}</span>
      </p>
    </div>
  );
}
