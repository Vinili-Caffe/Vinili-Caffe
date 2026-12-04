import type { Metadata } from "next";
import { Flag } from "lucide-react";
import { EventoPage } from "@/components/evento/EventoPage";
import { EventoSortGate } from "@/components/evento/EventoSortGate";
import { eventoPageMeta } from "@/lib/evento-starwars";
import { pageSocialMeta } from "@/lib/og";
/* Import diretto: il codice del gioco arriva con la pagina invece che dopo i controlli d'accesso. */
import { GaraGame, GaraPrefetch } from "@/components/evento/GaraGame";

const meta = eventoPageMeta("gara");

export const metadata: Metadata = {
  ...pageSocialMeta({ path: meta.path, title: "Podracing Championship", description: meta.description }),
};

export default function EventoGaraPage() {
  return (
    <EventoPage
      pageId="gara"
      path={meta.path}
      title="Podracing"
      accent="Championship"
      text="Mos Espa ti aspetta. Scegli il pilota e punta a vincere il Gran Premio di Tatooine."
      icon={<Flag />}
    >
      <GaraPrefetch />
      <EventoSortGate mode="redirect">
        <GaraGame />
      </EventoSortGate>
    </EventoPage>
  );
}
