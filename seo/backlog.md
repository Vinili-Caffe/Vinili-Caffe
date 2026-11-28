# Backlog (ordinato per ingressi attesi nel server per ora di lavoro)

1. **Titoli con la pagina davanti** · tutte le pagine · `lib/page-title.ts`: oggi «Vinili & Caffè • Italia • Social • Gaming ǀ Classifiche», su Google il nome della pagina resta tagliato. Proposta: «Classifiche ǀ Vinili & Caffè» e in home «Vinili & Caffè ǀ Server Discord italiano». **Serve il sì del proprietario** (formato voluto uguale al sito vecchio).
2. **Music Quiz indicizzabile** · «music quiz online italiano», «indovina la canzone» · `/music-quiz/` ha noindex dal 2026-11-22. È la pagina gioco più forte: togliere il noindex e rimetterla in sitemap. **Serve il sì del proprietario** (il noindex potrebbe essere voluto).
3. **/notifications/ compare su DuckDuckGo** (4° per «vinili e caffè discord») · la pagina è bloccata in robots.txt, quindi Google non può leggere il noindex. Togliere `/notifications/` dal Disallow e lasciare il noindex nella pagina, così esce dall'indice.
4. **Pagina «server Discord italiano»** · «server discord italiani», «server discord italiano chill/musica» · oggi vincono solo gli elenchi (DISBOARD, DiscordItalia…). Una pagina che risponde subito (cos'è, cosa si fa, numeri veri, come entrare) con link dalla home e da /chi-siamo/.
5. **Iscrizione agli elenchi** · DISBOARD (già presente), DiscordItalia, Discadia, top.gg, myserver.gg: vedi `directories.md`. Da inviare a mano dal proprietario.
6. **Vetrina senza H1 nell'HTML** · `/vetrina/`, `/vetrina/bot/`, `/vetrina/server/`, `/vetrina/scheda/` · contenuto solo lato client; ora la vetrina è chiusa, da sistemare quando apre.
7. **/chi-siamo/ descrizione lunga (192 caratteri)** · accorciarla sotto 160 senza perdere il senso.
8. **Titoli giochi più cercabili** · `/wordle/quattro/` «Quordle» → «Quordle in italiano», `/quiz/canzone/` → «Indovina la canzone del giorno» (titoli pagina, non il marchio).
