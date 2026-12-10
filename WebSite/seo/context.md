# Contesto (seo-autopilot)

Impostazioni del giro:

```
Site:        https://www.viniliecaffe.it
Product:     community italiana su Discord (si parla di tutto, musica in vocale con bot propri, giochi ed eventi), per chi cerca un server italiano dove stare
Conversion:  entrare nel server Discord (invito https://discord.gg/viniliecaffe)
Competitors: elenchi di server (DISBOARD, DiscordItalia, Discadia, top.gg, myserver.gg) e grandi server italiani (/italia, Italia Gaming Club); per i giochi, siti di Wordle/Quordle/quiz musicali
Ship mode:   commit in locale, pubblico (push su main) solo dopo il sì del proprietario
```

## Prodotto (con la fonte di ogni fatto)

- Community italiana su Discord, solo online: niente locale fisico. Fonte: `src/lib/faq.ts` («cose-vinili»).
- Entrare e partecipare è gratis; donazioni e boost sono facoltativi e danno vantaggi, nessuna parte chiusa a chi non paga. Fonte: `lib/faq.ts` («gratis»).
- Musica insieme nelle stanze vocali con i bot del server. Fonte: `lib/faq.ts` («musica»).
- Livelli ed EXP, classifiche (livello, messaggi, vocale, minigames, giochi del giorno). Fonte: `/classifiche/`, `lib/leaderboard.ts`.
- Giochi sul sito: Wordle, Quordle, Angle, Canzone del giorno, Copertina del giorno, Music Quiz, Number Quiz. Fonte: `lib/daily.ts`, `app/quiz/`.
- Eventi e stagioni a tema, serata film del sabato. Fonte: `lib/faq.ts` («season»), `/seratafilm/`.
- Vetrina di server e bot (ora «ancora chiusa» al pubblico). Fonte: pagina live `/vetrina/` del 2026-11-28.
- Numeri live (fonte: `live-stats-extra.json` sul server, 2026-11-28): circa 2456 membri, 39 boost, ~572 online, 196 membri attivi in 7 giorni.
- Recensioni: media 4,9 su 57 recensioni (fonte: home, sezione recensioni, 2026-11-28).

## Come è fatto il sito (per aggiungere pagine allo stesso modo)

- Next.js 16 export statico su Cloudflare Pages. Deploy Git (root `WebSite`, `npm run build`, out `out`) oppure `node scripts/pubblica-sito.mjs`. API via `functions/_middleware.js` → VPS. Non mettere il `.env` bot nelle Variables di Pages.
- Metadati: `pageSocialMeta()` in `src/lib/og.ts` (title, description, canonical, Open Graph).
- Titoli: modello in `src/lib/page-title.ts` = «Vinili & Caffè • Italia • Social • Gaming ǀ Pagina» (voluto dal proprietario, uguale al sito vecchio).
- Sitemap: `src/app/sitemap.ts` da `REACT_PAGES` (`lib/site.ts`); robots: `src/app/robots.ts`.
- Dati strutturati: `src/components/seo/JsonLd.tsx` (home: Organization + WebSite; FAQ: FAQPage).
- Testi: regole in `.agents/skills/italiano-scrittura-anti-ai`; niente tecnicismi, niente locale fisico; `/evento` non si tocca.
