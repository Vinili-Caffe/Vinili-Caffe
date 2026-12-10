import type { Metadata } from "next";
import { Headphones, MessageCircle, Sparkles, Users } from "lucide-react";
import { DiscordButton } from "@/components/DiscordButton";
import { DiscordComponentEmbed } from "@/components/DiscordComponentEmbed";
import { PageHero } from "@/components/PageHero";
import { Reveal } from "@/components/Reveal";
import { RichText } from "@/components/RichText";
import { SiteShell } from "@/components/SiteShell";
import { pageSocialMeta } from "@/lib/og";

const DESCRIPTION =
  "Server Discord italiano chill: musica in vocale, chat aperte, eventi e bot fatti in casa. Entra gratis su Vinili.";

export const metadata: Metadata = {
  ...pageSocialMeta({
    path: "/server-discord-italiano/",
    title: "Server Discord italiano",
    description: DESCRIPTION,
  }),
};

const POINTS: { icon: typeof Users; title: string; text: string }[] = [
  {
    icon: MessageCircle,
    title: "Si parla di tutto",
    text: "Chat per musica, giochi e chiacchiere. Non serve un hobby fisso: basta entrare e presentarsi.",
  },
  {
    icon: Headphones,
    title: "Musica in vocale",
    text: "Nelle stanze si ascolta insieme con i bot Console e Groove: metti un brano in coda e resta in compagnia.",
  },
  {
    icon: Sparkles,
    title: "Eventi e livelli",
    text: "Serate film, stagioni a tema, minigiochi in chat e livelli che sbloccano ruoli. Tutto gratis.",
  },
];

export default function ServerDiscordItalianoPage() {
  return (
    <SiteShell>
      <DiscordComponentEmbed path="/server-discord-italiano/" title="Server Discord italiano" description={DESCRIPTION} />
      <PageHero
        icon={<Users />}
        kicker="Vinili"
        title="Server Discord"
        accent="italiano"
        text="Un posto online chill dove entrare senza stress: musica, chat e persone vere, senza locale fisico."
      />

      <article className="mx-auto max-w-3xl px-6 pb-16">
        <Reveal>
          <p className="text-lg leading-relaxed text-crema/75">
            <RichText text="Se cerchi un **server Discord italiano** chill — non un elenco generico — qui trovi una community attiva, bot scritti per questo server e un ingresso immediato con Discord. Maggiori dettagli su chi siamo nella pagina [[Chi siamo|/chi-siamo/]]." />
          </p>
        </Reveal>

        <div className="mt-12 grid gap-8 sm:grid-cols-3">
          {POINTS.map((p, i) => (
            <Reveal key={p.title} delay={0.04 * (i + 1)}>
              <div className="border-t border-sand/15 pt-5">
                <p.icon className="size-6 text-caramel" aria-hidden />
                <h2 className="mt-4 font-display text-2xl font-semibold text-crema">{p.title}</h2>
                <p className="mt-2 leading-relaxed text-crema/65">{p.text}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <Reveal delay={0.12}>
          <section className="mt-14 border-t border-sand/10 pt-10">
            <h2 className="font-display text-3xl font-semibold text-crema">Come entrare</h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-lg leading-relaxed text-crema/72">
              <li>Apri Discord (app o browser) con un account tuo.</li>
              <li>Clicca «Entra su Discord» qui sotto: ti porta all’invito ufficiale.</li>
              <li>
                <RichText text="Leggi le [[regole|/regole/]], scegli i ruoli e presentati. Se ti perdi, chiedi in chat o apri un [[ticket|/tickets/]]." />
              </li>
            </ol>
            <p className="mt-4 text-crema/60">
              Età minima 13 anni (come Discord). Partecipare è gratis; voti e donazioni sono facoltativi.
            </p>
          </section>
        </Reveal>

        <Reveal delay={0.16}>
          <div className="mt-10 flex flex-wrap items-center gap-4 rounded-3xl bg-gradient-to-br from-mocha to-roast p-8 ring-1 ring-sand/15">
            <div className="min-w-0 flex-1">
              <p className="font-display text-2xl font-semibold text-crema">Pronto a entrare?</p>
              <p className="mt-1 text-sm text-crema/55">
                <RichText text="Oppure esplora [[FAQ|/faq/]], [[classifiche|/classifiche/]] e [[giochi|/wordle/]] sul sito." />
              </p>
            </div>
            <DiscordButton label="Entra su Discord" />
          </div>
        </Reveal>

        <Reveal delay={0.2}>
          <p className="mt-8 text-sm text-crema/45">
            <RichText text="Torna alla [[home|/]] · [[Chi siamo|/chi-siamo/]] · [[Vetrina|/vetrina/]]" />
          </p>
        </Reveal>
      </article>
    </SiteShell>
  );
}
