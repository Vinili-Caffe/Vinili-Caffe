import type { Metadata } from "next";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { pageSocialMeta } from "@/lib/og";
import { Megaphone } from "lucide-react";
import { PageHero } from "@/components/PageHero";
import { SiteShell } from "@/components/SiteShell";
import { NavActivitySeen } from "@/components/NavActivitySeen";
import { SponsorBoard } from "@/components/sponsor/SponsorBoard";

export const metadata: Metadata = {
  ...pageSocialMeta({ path: "/sponsor/", title: "Sponsor", description: "Sponsorizza il tuo server su Vinili: un canale dedicato, un post nel blog e uno spazio sul sito, con durate e prezzi indicati." }),
};

export default function SponsorPage() {
  return (
    <SiteShell>
      <NavActivitySeen path="/sponsor" />
      <DiscordComponentEmbed
        path="/sponsor/"
        title="Sponsor"
        description="Sponsorizza il tuo server su Vinili: un canale dedicato, un post nel blog e uno spazio sul sito, con durate e prezzi indicati."
      />
      <PageHero
        icon={<Megaphone />}
        kicker="Collaborazioni"
        title="Metti in mostra"
        accent="il tuo server"
        text="Scegli il tipo di sponsorizzazione e quanto deve durare: il prezzo lo vedi subito. Quando hai deciso, scrivi il tuo annuncio, paghi e la sponsor parte da sola."
      />
      <SponsorBoard />
    </SiteShell>
  );
}
