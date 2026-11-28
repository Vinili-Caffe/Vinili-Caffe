import { SITE_DISCORD_INVITE, SITE_ORIGIN, siteLogoOgImage } from "@/lib/og";
import { FAQ_ITEMS } from "@/lib/faq";

/** Dati strutturati (schema.org) per Google e per le risposte delle IA. Renderizzati lato server nell'HTML. */
function JsonLdScript({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      /* "<" escapato: nessun testo può chiudere lo script */
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

/** Home: chi è Vinili & Caffè (Organization) e il sito (WebSite). */
export function HomeJsonLd() {
  const logo = siteLogoOgImage();
  return (
    <JsonLdScript
      data={{
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": `${SITE_ORIGIN}/#org`,
            name: "Vinili & Caffè",
            url: `${SITE_ORIGIN}/`,
            logo: { "@type": "ImageObject", url: logo.url, width: logo.width, height: logo.height },
            description:
              "Community italiana su Discord: si parla di tutto, si ascolta musica insieme in vocale, si gioca e si partecipa agli eventi. Esiste solo online.",
            sameAs: [
              SITE_DISCORD_INVITE,
              "https://discord.com/servers/vinili-caffe-italia-social-gaming-1329080093599076474",
              "https://disboard.org/it/server/1329080093599076474",
            ],
          },
          {
            "@type": "WebSite",
            "@id": `${SITE_ORIGIN}/#website`,
            name: "Vinili & Caffè",
            url: `${SITE_ORIGIN}/`,
            inLanguage: "it-IT",
            publisher: { "@id": `${SITE_ORIGIN}/#org` },
          },
        ],
      }}
    />
  );
}

/** [[Etichetta|/percorso/]] → «Etichetta» (testo semplice per le risposte). */
const plain = (s: string) => s.replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, "$1");

/** FAQ: le domande vere della pagina come FAQPage. */
export function FaqJsonLd() {
  return (
    <JsonLdScript
      data={{
        "@context": "https://schema.org",
        "@type": "FAQPage",
        inLanguage: "it-IT",
        mainEntity: FAQ_ITEMS.map((f) => ({
          "@type": "Question",
          name: f.title,
          acceptedAnswer: { "@type": "Answer", text: plain(f.body) },
        })),
      }}
    />
  );
}
