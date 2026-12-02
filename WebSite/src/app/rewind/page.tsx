import type { Metadata } from "next";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { NavActivitySeen } from "@/components/NavActivitySeen";
import { SiteShell } from "@/components/SiteShell";
import { WrappedBoard } from "@/components/wrapped/WrappedBoard";
import { pageSocialMeta } from "@/lib/og";

export const metadata: Metadata = {
  ...pageSocialMeta({
    path: "/rewind/",
    title: "Vinili Rewind",
    description: "Il tuo disco community su Vinili & Caffè.",
  }),
};

/** Fuori menu — hero sito + story immersiva solo dopo “Gira il vinile”. */
export default function WrappedPage() {
  return (
    <SiteShell>
      <NavActivitySeen path="/rewind" />
      <DiscordComponentEmbed
        path="/rewind/"
        title="Vinili Rewind"
        description="Il tuo disco community su Vinili & Caffè."
      />
      <WrappedBoard />
    </SiteShell>
  );
}
