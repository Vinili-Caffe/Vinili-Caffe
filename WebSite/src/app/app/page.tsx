import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { Smartphone } from "lucide-react";
import { PageHero } from "@/components/PageHero";
import { SiteShell } from "@/components/SiteShell";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { AppJsonLd } from "@/components/seo/JsonLd";
import { pageSocialMeta } from "@/lib/og";
import { BoardSkeleton } from "@/components/ui/EmptyState";
import { DesktopAppDownload } from "@/components/install/DesktopAppDownload";

const InstallAppBoard = dynamic(
  () => import("@/components/install/InstallAppBoard").then((m) => m.InstallAppBoard),
  { loading: () => <BoardSkeleton className="mx-auto max-w-2xl px-6" /> },
);

export const metadata: Metadata = {
  ...pageSocialMeta({
    path: "/app/",
    title: "Installa l'app",
    description: "Installa Vinili sul telefono o scarica l'app per Windows: apertura rapida e notifiche più affidabili.",
  }),
};

export default function InstallAppPage() {
  return (
    <SiteShell>
      <AppJsonLd />
      <DiscordComponentEmbed
        path="/app/"
        title="Installa l'app"
        description="Installa Vinili sul telefono o sul PC: apertura rapida e notifiche più affidabili."
      />
      <PageHero
        icon={<Smartphone />}
        kicker="Web app"
        title="Portati"
        accent="Vinili"
        text="Scegli il tuo dispositivo e segui i passaggi: in pochi tocchi il sito si apre come un'app e le notifiche arrivano con più regolarità."
      />
      <InstallAppBoard />
      <DesktopAppDownload />
    </SiteShell>
  );
}
