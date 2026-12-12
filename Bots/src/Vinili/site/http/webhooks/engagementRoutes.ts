function mountUsersLeaderboardWebhookRoutes(app?, client?) {
  const { handleSiteUsersLeaderboardGet } = require("../siteUsersLeaderboardApi") as typeof import("../siteUsersLeaderboardApi");
  const { handleSiteBotsLeaderboardGet } = require("../siteBotsLeaderboardApi") as typeof import("../siteBotsLeaderboardApi");
  app.get("/webhooks/site-users", (req?, res?) => {
    return handleSiteUsersLeaderboardGet(client, req, res);
  });
  app.get("/webhooks/site-bots-leaderboard", (req?, res?) => {
    return handleSiteBotsLeaderboardGet(client, req, res);
  });
}

function mountVoteWordleWebhookRoutes(app?, client?) {
  const { handleSiteVoteGet } = require("../siteVoteApi") as typeof import("../siteVoteApi");
  const {
    handleSiteWordleTodayGet,
    handleSiteWordleGuessPost,
    handleSiteWordleClaimPost,
    handleSiteWordleRemindPost,
  } = require("../siteWordleApi") as typeof import("../siteWordleApi");
  const {
    handleSiteWordleQuadTodayGet,
    handleSiteWordleQuadGuessPost,
    handleSiteWordleQuadClaimPost,
  } = require("../siteWordleQuadApi") as typeof import("../siteWordleQuadApi");

  app.get("/webhooks/site-vote", (req?, res?) => {
    return handleSiteVoteGet(client, req, res);
  });
  app.get("/webhooks/site-wordle/today", (req?, res?) => handleSiteWordleTodayGet(client, req, res));
  app.post("/webhooks/site-wordle/guess", (req?, res?) => handleSiteWordleGuessPost(client, req, res));
  app.post("/webhooks/site-wordle/claim", (req?, res?) => handleSiteWordleClaimPost(client, req, res));
  app.post("/webhooks/site-wordle/remind", (req?, res?) => handleSiteWordleRemindPost(client, req, res));
  /* wordleStatsSync1: statistiche Wordle sul profilo (stesse su telefono e PC) */
  app.get("/webhooks/site-wordle/stats", (req?, res?) => require("../siteWordleStatsApi").handleSiteWordleStatsGet(client, req, res));
  app.post("/webhooks/site-wordle/stats", (req?, res?) => require("../siteWordleStatsApi").handleSiteWordleStatsPost(client, req, res));
  /* wordleDailySync1: partita del giorno sul profilo (no rifarla da altro device) */
  app.get("/webhooks/site-wordle/daily", (req?, res?) => require("../siteWordleDailyApi").handleSiteWordleDailyGet(client, req, res));
  app.post("/webhooks/site-wordle/daily", (req?, res?) => require("../siteWordleDailyApi").handleSiteWordleDailyPost(client, req, res));

  /* Wordle ×4 (4 griglie simultanee) */
  app.get("/webhooks/site-wordle-quad/today", (req?, res?) => handleSiteWordleQuadTodayGet(client, req, res));
  app.post("/webhooks/site-wordle-quad/guess", (req?, res?) => handleSiteWordleQuadGuessPost(client, req, res));
  app.post("/webhooks/site-wordle-quad/claim", (req?, res?) => handleSiteWordleQuadClaimPost(client, req, res));
  app.get("/webhooks/site-wordle-quad/daily", (req?, res?) =>
    require("../siteWordleQuadDailyApi").handleSiteWordleQuadDailyGet(client, req, res),
  );
  app.post("/webhooks/site-wordle-quad/daily", (req?, res?) =>
    require("../siteWordleQuadDailyApi").handleSiteWordleQuadDailyPost(client, req, res),
  );
  /* wordleQuadStatsSync1: statistiche ×4 sul profilo (stesse su telefono e PC) */
  app.get("/webhooks/site-wordle-quad/stats", (req?, res?) =>
    require("../siteWordleQuadStatsApi").handleSiteWordleQuadStatsGet(client, req, res),
  );
  app.post("/webhooks/site-wordle-quad/stats", (req?, res?) =>
    require("../siteWordleQuadStatsApi").handleSiteWordleQuadStatsPost(client, req, res),
  );
}

function mountMusicQuizWebhookRoutes(app?, client?) {
  const quiz = require("../siteMusicQuizApi") as typeof import("../siteMusicQuizApi");
  const packs = require("../siteMusicQuizPacksApi") as typeof import("../siteMusicQuizPacksApi");
  const scores = require("../siteMusicQuizScoresApi") as typeof import("../siteMusicQuizScoresApi");
  const comments = require("../siteMusicQuizCommentsApi") as typeof import("../siteMusicQuizCommentsApi");
  const party = require("../siteMusicQuizPartyApi") as typeof import("../siteMusicQuizPartyApi");

  app.get("/webhooks/site-music-quiz/hub", (req?, res?) => quiz.handleMusicQuizHubGet(client, req, res));
  app.get("/webhooks/site-music-quiz/search", (req?, res?) => quiz.handleMusicQuizSearchGet(client, req, res));
  /* copertine dei quiz salvate su disco quando il CDN non risponde */
  app.get("/webhooks/site-music-quiz/files/:userId/:fileName", (req?, res?) =>
    (require("../siteMusicQuizMeta") as typeof import("../siteMusicQuizMeta")).serveQuizCover(req, res),
  );
  /* import di una playlist Spotify / Apple Music / YouTube */
  app.get("/webhooks/site-music-quiz/import", (req?, res?) =>
    (require("../siteMusicQuizSpotify") as typeof import("../siteMusicQuizSpotify")).handleMusicQuizSpotifyImportGet(client, req, res),
  );
  app.get("/webhooks/site-music-quiz/artist/:id", (req?, res?) => quiz.handleMusicQuizArtistGet(client, req, res));
  app.get("/webhooks/site-music-quiz/artist-titles/:id", (req?, res?) => quiz.handleMusicQuizArtistTitlesGet(client, req, res));
  app.get("/webhooks/site-music-quiz/similar/:slug", (req?, res?) => quiz.handleMusicQuizSimilarGet(client, req, res));
  app.get("/webhooks/site-music-quiz/playlist/:id", (req?, res?) => quiz.handleMusicQuizPlaylistGet(client, req, res));
  app.get("/webhooks/site-music-quiz/pack/:slug", (req?, res?) => packs.handleMusicQuizPackGet(client, req, res));
  app.post("/webhooks/site-music-quiz/pack", (req?, res?) => packs.handleMusicQuizPackCreatePost(client, req, res));
  app.put("/webhooks/site-music-quiz/pack/:slug", (req?, res?) => packs.handleMusicQuizPackUpdatePut(client, req, res));
  app.delete("/webhooks/site-music-quiz/pack/:slug", (req?, res?) => packs.handleMusicQuizPackDelete(client, req, res));
  app.post("/webhooks/site-music-quiz/session/start", (req?, res?) => quiz.handleMusicQuizSessionStartPost(client, req, res));
  app.post("/webhooks/site-music-quiz/session/answer", (req?, res?) => quiz.handleMusicQuizSessionAnswerPost(client, req, res));
  app.post("/webhooks/site-music-quiz/session/finish", (req?, res?) => quiz.handleMusicQuizSessionFinishPost(client, req, res));
  app.get("/webhooks/site-music-quiz/scores", (req?, res?) => scores.handleMusicQuizScoresGet(client, req, res));
  app.get("/webhooks/site-music-quiz/comments", (req?, res?) => comments.handleMusicQuizCommentsGet(client, req, res));
  app.post("/webhooks/site-music-quiz/comments", (req?, res?) => comments.handleMusicQuizCommentsPost(client, req, res));
  app.post("/webhooks/site-music-quiz/party", (req?, res?) => party.handleMusicQuizPartyCreatePost(client, req, res));
  app.get("/webhooks/site-music-quiz/party/public", (req?, res?) => party.handleMusicQuizPartyPublicGet(client, req, res));
  app.get("/webhooks/site-music-quiz/party/activity/:instanceId", (req?, res?) => party.handleMusicQuizPartyActivityGet(client, req, res));
  app.get("/webhooks/site-music-quiz/party/:roomId", (req?, res?) => party.handleMusicQuizPartyGet(client, req, res));
  app.post("/webhooks/site-music-quiz/party/:roomId/join", (req?, res?) => party.handleMusicQuizPartyJoinPost(client, req, res));
  app.post("/webhooks/site-music-quiz/party/:roomId/action", (req?, res?) => party.handleMusicQuizPartyActionPost(client, req, res));
  /* Number Quiz («più o meno»): categorie da API pubbliche, preparate e tenute su disco */
  const numberQuiz = require("../siteNumberQuizApi") as typeof import("../siteNumberQuizApi");
  (require("../siteNumberQuizData") as typeof import("../siteNumberQuizData")).warmNumberQuiz();
  app.get("/webhooks/site-number-quiz/categories", (req?, res?) => numberQuiz.handleNumberQuizCategoriesGet(client, req, res));
  app.get("/webhooks/site-number-quiz/category/:id", (req?, res?) => numberQuiz.handleNumberQuizCategoryGet(client, req, res));
  app.post("/webhooks/site-number-quiz/category/:id/play", (req?, res?) => numberQuiz.handleNumberQuizPlayPost(client, req, res));
  app.get("/webhooks/site-number-quiz/img", (req?, res?) => numberQuiz.handleNumberQuizImageGet(client, req, res));
  app.post("/webhooks/site-number-quiz/result", (req?, res?) => numberQuiz.handleNumberQuizResultPost(client, req, res));
  app.post("/webhooks/site-number-quiz/best-sync", (req?, res?) => numberQuiz.handleNumberQuizBestSyncPost(client, req, res));
  app.get("/webhooks/site-number-quiz/me", (req?, res?) => numberQuiz.handleNumberQuizMeGet(client, req, res));
  /* giochi del giorno: Canzone e Copertina, riepilogo (serie) e classifica della settimana */
  const dailyMusic = require("../siteDailyMusicApi") as typeof import("../siteDailyMusicApi");
  app.get("/webhooks/site-daily/me", (req?, res?) => dailyMusic.handleDailyMeGet(client, req, res));
  app.get("/webhooks/site-daily/week", (req?, res?) => dailyMusic.handleDailyWeekGet(client, req, res));
  app.get("/webhooks/site-daily/search", (req?, res?) => dailyMusic.handleDailySearchGet(client, req, res));
  app.get("/webhooks/site-daily/cover/img", (req?, res?) => dailyMusic.handleDailyCoverImgGet(client, req, res));
  app.get("/webhooks/site-daily/:kind/history", (req?, res?) => dailyMusic.handleDailyHistoryGet(client, req, res));
  app.get("/webhooks/site-daily/:kind/today", (req?, res?) => dailyMusic.handleDailyTodayGet(client, req, res));
  app.get("/webhooks/site-daily/:kind/me", (req?, res?) => dailyMusic.handleDailyKindMeGet(client, req, res));
  app.post("/webhooks/site-daily/:kind/guess", (req?, res?) => dailyMusic.handleDailyGuessPost(client, req, res));
  /* Attività: chi della chiamata sta giocando e a cosa (anteprima senza risposte) */
  const live = require("../siteActivityLiveApi") as typeof import("../siteActivityLiveApi");
  app.post("/webhooks/site-activity/live", (req?, res?) => live.handleActivityLivePost(client, req, res));
  app.get("/webhooks/site-activity/live/:instanceId", (req?, res?) => live.handleActivityLiveGet(client, req, res));
  /* allenamento e sfide anonime (Wordle, Quordle, Angle) */
  const duel = require("../siteDuelApi") as typeof import("../siteDuelApi");
  app.post("/webhooks/site-duel/create", (req?, res?) => duel.handleDuelCreate(client, req, res));
  app.post("/webhooks/site-duel/call", (req?, res?) => duel.handleDuelCallPost(client, req, res));
  app.get("/webhooks/site-duel/call/:instanceId", (req?, res?) => duel.handleDuelCallGet(client, req, res));
  app.post("/webhooks/site-duel/:id/join", (req?, res?) => duel.handleDuelJoin(client, req, res));
  app.post("/webhooks/site-duel/:id/guess", (req?, res?) => duel.handleDuelGuess(client, req, res));
  app.get("/webhooks/site-duel/:id", (req?, res?) => duel.handleDuelGet(client, req, res));
  /* Angolo: l'angolo del giorno */
  const angle = require("../siteAngleApi") as typeof import("../siteAngleApi");
  app.post("/webhooks/site-angle/result", (req?, res?) => angle.handleAngleResultPost(client, req, res));
  app.post("/webhooks/site-angle/progress", (req?, res?) => angle.handleAngleProgressPost(client, req, res));
  app.get("/webhooks/site-angle/me", (req?, res?) => angle.handleAngleMeGet(client, req, res));
  const streamChat = require("../siteMusicQuizStreamChatApi") as typeof import("../siteMusicQuizStreamChatApi");
  app.get("/webhooks/site-music-quiz/stream-chat/youtube", (req?, res?) =>
    streamChat.handleMusicQuizYoutubeChatGet(client, req, res),
  );
  /* Attività di Discord: scambio del codice di login con il token */
  app.post("/webhooks/site-activity/token", (req?, res?) =>
    (require("../siteDiscordActivityApi") as typeof import("../siteDiscordActivityApi")).handleSiteActivityTokenPost(req, res),
  );
  /* all'avvio: via le iscrizioni Kick rimaste da prima del riavvio (es. canali di prova) */
  (require("../siteMusicQuizKick") as typeof import("../siteMusicQuizKick")).startKickStartupCleanup();
  /* Kick manda qui i messaggi della chat (firma verificata con la chiave pubblica di Kick) */
  app.post("/webhooks/kick/events", (req?, res?) =>
    (require("../siteMusicQuizKick") as typeof import("../siteMusicQuizKick")).handleKickWebhookPost(req, res),
  );
  app.get("/webhooks/site-music-quiz/stream-chat/kick", (req?, res?) =>
    streamChat.handleMusicQuizKickChatGet(client, req, res),
  );
}

export = { mountUsersLeaderboardWebhookRoutes, mountVoteWordleWebhookRoutes, mountMusicQuizWebhookRoutes };
