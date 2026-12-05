/** Minigiochi: ripristino caccia al tesoro e trova il bot. */
const { buildTimeoutFindBotEmbed, buildTimeoutFindBotVoiceEmbed, buildTreasureHuntTimeoutEmbed } = require("./minigameEmbeds") as typeof import("./minigameEmbeds");
const { activeGames, clearActiveGame } = require("./minigameState") as typeof import("./minigameState");
const { sendMinigameMessage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
const { treasureHuntDisplayTexts, getTreasureHuntMessageUrl } = require("./minigameTreasureEmoji") as typeof import("./minigameTreasureEmoji");
const { parseStateTarget, scheduleMinuteHint } = require("./minigameRound") as typeof import("./minigameRound");
const { mountTreasureHuntGame } = require("./minigameTreasureHunt") as typeof import("./minigameTreasureHunt");
const {
  scheduleFindMinigameTimeout,
  joinFindBotVoiceChannel,
  catchUpFindBotFromReactions,
  seedFindBotClaimReaction,
} = require("./minigameFindBot") as typeof import("./minigameFindBot");

async function restoreFindGames(client?, cfg?, channel?, state?, remainingMs?, endsAt?) {
  if (state.type === "treasureHunt") {
    const parsed = parseStateTarget(state.target);
    const decoy = String(parsed?.decoy || "");
    const winner = String(parsed?.winner || "");
    const winnerMessageId = parsed?.winnerMessageId ? String(parsed.winnerMessageId) : null;
    if (!decoy || !winner) {
      await clearActiveGame(client, cfg);
      return true;
    }
    if (winnerMessageId) {
      const winnerExists = await channel.messages.fetch(winnerMessageId).catch(() => null);
      if (!winnerExists) {
        const url = getTreasureHuntMessageUrl(channel.guildId || channel.guild?.id, channel.id, winnerMessageId);
        const labels = await treasureHuntDisplayTexts(channel.guild, decoy, winner);
        await sendMinigameMessage(channel, {
            embeds: [
              buildTreasureHuntTimeoutEmbed(url),
            ],
          })
          .catch(() => {});
        await clearActiveGame(client, cfg);
        return true;
      }
    }
    await mountTreasureHuntGame(client, cfg, channel, state, remainingMs);
    return true;
  }
  if (state.type === "findBot" || state.type === "halloweenFindGhost") {
    const timeoutEmbedBuilder =
      state.type === "halloweenFindGhost"
        ? () => buildTimeoutFindBotEmbed().setTitle("Tempo scaduto — il fantasma è scappato 👻")
        : buildTimeoutFindBotEmbed;
    const timeout = scheduleFindMinigameTimeout(client, cfg, cfg.channelId, channel, state.customId, remainingMs, timeoutEmbedBuilder);
    const hintTimeout = await scheduleMinuteHint(client, state.targetChannelId, remainingMs, cfg.channelId,);
    const game = {
      type: state.type,
      rewardExp: Number(state.rewardExp || 0),
      startedAt: new Date(state.startedAt).getTime(),
      endsAt,
      timeout,
      hintTimeout,
      channelId: state.targetChannelId,
      messageId: state.gameMessageId || null,
      mainMessageId: state.mainMessageId || null,
      customId: state.customId,
    };
    activeGames.set(cfg.channelId, game);
    if (state.type === "findBot") {
      try {
        const target =
          channel.guild?.channels?.cache?.get(String(state.targetChannelId || "")) ||
          (await channel.guild?.channels?.fetch?.(String(state.targetChannelId || "")).catch(() => null));
        const hidden = target?.messages?.fetch
          ? await target.messages.fetch(String(state.gameMessageId || "")).catch(() => null)
          : null;
        if (hidden) await seedFindBotClaimReaction(hidden);
      } catch (_) {}
      const won = await catchUpFindBotFromReactions(client, cfg, game).catch(() => false);
      if (won) return true;
    }
    return true;
  }
  if (state.type === "findBotVoice") {
    const voiceChannelId = String(state.targetChannelId || "").trim();
    const guildId = String(channel.guild?.id || cfg.guildId || "");
    if (voiceChannelId && channel.guild) {
      const voiceChannel =
        channel.guild.channels.cache.get(voiceChannelId) ||
        (await channel.guild.channels.fetch(voiceChannelId).catch(() => null));
      if (voiceChannel?.isVoiceBased?.()) {
        /* nascosto Caffè/Groove: è ancora lì (la richiesta su Mongo vale fino a fine partita) */
        if (state.helperId) {
          const { findBotVoiceSessionByGuild } = require("./minigameRound") as typeof import("./minigameRound");
          findBotVoiceSessionByGuild.set(guildId, { channelId: voiceChannelId, connection: null, helperId: String(state.helperId) });
        } else {
          await joinFindBotVoiceChannel(channel.guild, voiceChannel).catch(() => null);
        }
      }
    }
    const sessionId = state.customId || `minigame_findbotvoice:restored:${Date.now()}`;
    const timeout = scheduleFindMinigameTimeout(
      client,
      cfg,
      cfg.channelId,
      channel,
      sessionId,
      remainingMs,
      buildTimeoutFindBotVoiceEmbed,
    );
    const hintTimeout = voiceChannelId
      ? await scheduleMinuteHint(client, voiceChannelId, remainingMs, cfg.channelId)
      : null;
    activeGames.set(cfg.channelId, {
      type: "findBotVoice",
      guildId,
      rewardExp: Number(state.rewardExp || 0),
      startedAt: new Date(state.startedAt).getTime(),
      endsAt,
      timeout,
      hintTimeout,
      channelId: voiceChannelId,
      voiceChannelId,
      mainMessageId: state.mainMessageId || null,
      customId: sessionId,
      helperId: state.helperId ? String(state.helperId) : null,
    });
    return true;
  }
  return false;
}

export = { restoreFindGames };
