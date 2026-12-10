import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { pageSocialMeta } from "@/lib/og";
import { VetrinaGate, VetrinaShell } from "@/components/vetrina/VetrinaChrome";
import { VetrinaSeoHeading } from "@/components/vetrina/VetrinaSeoHeading";

const VetrinaHome = dynamic(() => import("@/components/vetrina/VetrinaHome").then((m) => m.VetrinaHome), { loading: () => null });

const DESC = "Server Discord italiani da scoprire, divisi per categoria e lingua, con voti e recensioni dei membri.";

export const metadata: Metadata = {
  ...pageSocialMeta({ path: "/vetrina/server/", title: "Vetrina · Server", description: DESC }),
};

export default function Page() {
  return (
    <VetrinaShell>
      <DiscordComponentEmbed path="/vetrina/server/" title="Vetrina · Server" description={DESC} />
      <VetrinaSeoHeading title="Vetrina · Server" text={DESC} />
      <VetrinaGate>
        <VetrinaHome initialKind="server" />
      </VetrinaGate>
    </VetrinaShell>
  );
}