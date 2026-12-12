import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { SiteShell } from "@/components/SiteShell";
import { pageSocialMeta } from "@/lib/og";
import { NavActivitySeen } from "@/components/NavActivitySeen";

const StaffShell = dynamic(() => import("@/components/staff/StaffShell").then((m) => m.StaffShell), { loading: () => null });
const SalesHub = dynamic(() => import("@/components/staff/SalesHub").then((m) => m.SalesHub), { loading: () => null });

const DESC = "Il tuo link referral e le tue vendite; per l’High Staff anche pagamenti, sponsor e VIP.";

export const metadata: Metadata = {
  ...pageSocialMeta({ path: "/staff/referral/", title: "Vendite · Staff", description: DESC }),
  robots: { index: false },
};

/* pagina unica Referral + Ordini (vecchio indirizzo, resta per i link già in giro) */
export default function Page() {
  return (
    <SiteShell>
      <NavActivitySeen path="/staff/vendite" />
      <DiscordComponentEmbed path="/staff/referral/" title="Vendite · Staff" description={DESC} pageLabel="Apri vendite" />
      <StaffShell title="Le" accent="vendite" text={DESC}>
        <SalesHub initial="referral" />
      </StaffShell>
    </SiteShell>
  );
}
