import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { pageSocialMeta } from "@/lib/og";
import { SiteShell } from "@/components/SiteShell";

const ReferralLanding = dynamic(
  () => import("@/components/referral/ReferralLanding").then((m) => m.ReferralLanding),
  { loading: () => null },
);

export const metadata: Metadata = {
  ...pageSocialMeta({
    path: "/r/",
    title: "Referral staff",
    description: "Link referral dello staff Vinili per donazioni e sponsor.",
  }),
  robots: { index: false },
};

export default function Page() {
  return (
    <SiteShell>
      <DiscordComponentEmbed path="/r/" title="Referral staff" description="Link referral dello staff Vinili." />
      <ReferralLanding />
    </SiteShell>
  );
}
