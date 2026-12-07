/**
 * Guess the planet — immagine + hint prima/ultima lettera (stile impiccato).
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);

const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const {
  getStarWarsPlanetsBank,
  maskPlanetHint,
} = require("../../Utils/Eventi/starWarsMinigameBanks") as typeof import("../../Utils/Eventi/starWarsMinigameBanks");
const { normalizeRewardExp, buildRevealHint, compactNoSpaces } = require(__eventCoreVinili("Minigames/services/minigameText"));
const { normalizeCountryName, resolveMinigamePromptAttachment } = require(__eventCoreVinili("Minigames/services/minigameImages"));
const { MINIGAME_EMBED_COLOR, buildGuessPlanetEmbed } = require(__eventCoreVinili("Minigames/services/minigameEmbeds"));
const { getChannelCached } = require(__eventCoreVinili("Minigames/services/minigameUtils"));
const { activeGames, pickQuestionAvoidRecent } = require(__eventCoreVinili("Minigames/services/minigameState"));
const { sendMinigameRolePing } = require(__eventCoreVinili("Minigames/services/minigameRolePing"));
const { sendMinigameMessage } = require(__eventCoreVinili("Minigames/services/minigameDiscord"));
const {
  markSent,
  saveActiveGame,
  scheduleMinigameRoundTimeout,
  scheduleGenericHint,
} = require(__eventCoreVinili("Minigames/services/minigameRound"));
const { armPromptFlashAfterStart } = require(__eventCoreVinili("Minigames/services/minigamePromptFlash"));

function buildPlanetAnswers(planet?) {
  const names = [planet?.name, ...(Array.isArray(planet?.aliases) ? planet.aliases : [])]
    .map((n) => String(n || "").trim())
    .filter(Boolean);
  const out = new Set();
  for (const n of names) {
    const norm = normalizeCountryName(n);
    if (norm) out.add(norm);
    const compact = compactNoSpaces(norm || n);
    if (compact) out.add(compact);
  }
  return [...out];
}

function buildTimeoutPlanetEmbed(name?) {
  return new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle("Tempo scaduto")
    .setDescription(`Nessuno ha indovinato. Il pianeta era **${String(name || "?").trim()}**.`);
}

async function startStarWarsGuessPlanetGame(client?, cfg?) {
  const channelId = cfg?.channelId;
  if (!channelId || activeGames.has(channelId)) return false;

  const bank = getStarWarsPlanetsBank(true);
  if (!bank.length) return false;
  const pick =
    pickQuestionAvoidRecent(channelId, "starWarsGuessPlanet", bank, (p?) => p?.id || p?.name, 20) ||
    bank[Math.floor(Math.random() * bank.length)];
  if (!pick?.name || !pick?.imageUrl) return false;

  const rewardExp = normalizeRewardExp(cfg?.starWarsGuessPlanet?.rewardExp ?? cfg?.starWarsQuiz?.rewardExp ?? 50);
  const durationMs = Math.max(
    60000,
    Number(cfg?.starWarsGuessPlanet?.durationMs || cfg?.starWarsQuiz?.durationMs || 180000),
  );
  const channel = await getChannelCached(client, channelId);
  if (!channel) return false;

  const hint = maskPlanetHint(pick.name);
  const answers = buildPlanetAnswers(pick);
  if (!answers.length) return false;

  const malus = cfg?.__swMalus || null;
  let displayHint = hint;
  let promptLines = [hint ? `Hint: ${hint}` : "Osserva il pianeta", "Scrivi il nome in chat"];
  if (malus?.def?.transformsText) {
    try {
      const { applyMalusToTextLines, applyMalusToSingleText } = require("../Community/starWarsQuizMalusService") as typeof import("../Community/starWarsQuizMalusService");
      displayHint = applyMalusToSingleText(malus, hint);
      promptLines = applyMalusToTextLines(malus, promptLines);
    } catch (_) {}
  }

  await sendMinigameRolePing(channel, cfg);
  const { attachment, backgroundUrl } = await resolveMinigamePromptAttachment(
    cfg,
    "Indovina il pianeta",
    promptLines,
    "guess_planet",
    client,
    { forceStarWars: true, heroImageUrl: pick.imageUrl },
  );
  const embed = buildGuessPlanetEmbed(rewardExp, durationMs, displayHint);
  if (attachment) embed.setImage(`attachment://${attachment.name}`);
  else if (pick.imageUrl) embed.setImage(String(pick.imageUrl));
  if (malus?.def?.title) {
    embed.setFooter({ text: `Malus: ${malus.def.title}` });
  }

  /* con il tipo: ping ruolo minigiochi, messaggio della dashboard e premi evento come gli altri giochi */
  const gameMessage = await sendMinigameMessage(
    channel,
    {
      embeds: [embed],
      files: attachment ? [attachment] : [],
    },
    { type: "starWarsGuessPlanet", kind: "start", vars: require(__eventCoreVinili("Minigames/services/minigameDraftSend")).minigameDraftVars(channel, { exp: rewardExp, durationMs }) },
  ).catch(() => null);

  const timeout = scheduleMinigameRoundTimeout(client, cfg, channelId, channel, durationMs);
  const hintTimeout = await scheduleGenericHint(
    client,
    channelId,
    durationMs,
    `Pianeta: ${buildRevealHint(pick.name, 0.45, false)}`,
  );

  const gameState: Record<string, any> = {
    type: "starWarsGuessPlanet",
    planetId: pick.id,
    planetName: pick.name,
    answer: pick.name,
    answers,
    displayAnswer: pick.name,
    hint,
    displayHint,
    imageUrl: pick.imageUrl,
    swBackgroundUrl: backgroundUrl || null,
    rewardExp,
    malusId: malus?.malusId || null,
    malusTitle: malus?.def?.title || null,
    frozenUserIds: Array.isArray(malus?.frozenUserIds) ? malus.frozenUserIds : [],
    geoFactionId: malus?.geoFactionId || malus?.focusFaction || null,
    geonosianCorrectIds: [],
    startedAt: Date.now(),
    endsAt: Date.now() + durationMs,
    timeout,
    hintTimeout,
    gameMessageId: gameMessage?.id || null,
  };
  if (malus) gameState.swMalusAttached = true;
  activeGames.set(channelId, gameState);

  await saveActiveGame(client, cfg, {
    type: "starWarsGuessPlanet",
    target: JSON.stringify({
      planetId: pick.id,
      planetName: pick.name,
      answers,
      hint,
      displayHint,
      imageUrl: pick.imageUrl,
      swBackgroundUrl: backgroundUrl || null,
      malusId: gameState.malusId,
      malusTitle: gameState.malusTitle,
      frozenUserIds: gameState.frozenUserIds,
      geoFactionId: gameState.geoFactionId,
    }),
    rewardExp,
    startedAt: new Date(),
    endsAt: new Date(Date.now() + durationMs),
    gameMessageId: gameMessage?.id || null,
  });

  markSent(channelId);
  await armPromptFlashAfterStart(client, cfg, channel, channelId);
  return true;
}

export = {
  startStarWarsGuessPlanetGame,
  buildGuessPlanetEmbed,
  buildTimeoutPlanetEmbed,
  buildPlanetAnswers,
};
