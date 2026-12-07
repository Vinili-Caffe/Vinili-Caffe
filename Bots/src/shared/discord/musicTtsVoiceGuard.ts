function sessionLooksLikeUserMusic(session?) {
  if (!session) return false;
  if (session.alwaysOn) return false;
  if (session.alwaysOnNative) return false;
  if (Array.isArray(session.tracks) && session.tracks.length > 0) return true;
  if (String(session.currentRequesterUserId || "").trim()) return true;
  return false;
}

function resolveMusicBlocksTts(client?, guildId?, musicModule?) {
  const gid = String(guildId || "").trim();
  if (!gid || !musicModule) {
    return { blocked: false, channelId: null, radioDuck: false, lavalinkDuck: false };
  }
  let base = { blocked: false, channelId: null as string | null };
  if (typeof musicModule.guildMusicSessionBlocksOtherVoiceChannels === "function") {
    base = musicModule.guildMusicSessionBlocksOtherVoiceChannels(client, gid) || base;
  } else {
    const active =
      typeof musicModule.guildHasMusicVoiceResumeHint === "function" &&
      musicModule.guildHasMusicVoiceResumeHint(gid);
    const channelId =
      typeof musicModule.getGuildMusicVoiceChannelId === "function"
        ? musicModule.getGuildMusicVoiceChannelId(gid)
        : null;
    base = { blocked: Boolean(active), channelId: channelId || null };
  }

  let session = null as any;
  try {
    const { guildQueues } = require("../music/services/musicVoice") as typeof import("../music/services/musicVoice");
    session = guildQueues.get(gid);
  } catch (_) {}

  /* Radio nativa (Vinili 24/7 o radio on twin): TTS permesso con duck PCM. */
  try {
    const {
      isNativeAlwaysOnRadioActive,
      isNativeAlwaysOnRadioPresent,
      getNativeAlwaysOnConnection,
    } = require("../music/services/nativeAlwaysOnRadio") as typeof import("../music/services/nativeAlwaysOnRadio");
    const nativeUp =
      isNativeAlwaysOnRadioActive(gid) ||
      isNativeAlwaysOnRadioPresent(gid) ||
      Boolean(session?.alwaysOnNative);
    if (nativeUp && !sessionLooksLikeUserMusic(session)) {
      const conn = getNativeAlwaysOnConnection(gid);
      const channelId =
        String(conn?.joinConfig?.channelId || base.channelId || session?.voiceChannelId || "").trim() ||
        null;
      return { blocked: false, channelId, radioDuck: true, lavalinkDuck: false };
    }
  } catch (_) {}

  /* +play / radio Lavalink: TTS permesso come spot (interrupt + resume), non blocco totale. */
  try {
    const player = client?.shoukaku?.players?.get(gid);
    const conn = client?.shoukaku?.connections?.get(gid);
    const hasTrack = Boolean(player?.track);
    const channelId =
      String(conn?.channelId || base.channelId || session?.voiceChannelId || "").trim() || null;
    if (hasTrack || (Boolean(conn?.channelId) && base.blocked)) {
      return {
        blocked: false,
        channelId,
        radioDuck: false,
        lavalinkDuck: true,
      };
    }
  } catch (_) {}

  if (!base.blocked) {
    return { ...base, radioDuck: false, lavalinkDuck: false };
  }
  return { ...base, radioDuck: false, lavalinkDuck: false };
}

function buildMusicBlocksTtsUserMessage(channelId?, stopPrefix = "+") {
  const safePrefix = String(stopPrefix || "+").trim() || "+";
  const where = channelId ? `<#${channelId}>` : "il canale vocale della musica";
  return [
    `La musica è attiva in ${where}.`,
    `Entra in quel canale per usare il TTS (la musica viene messa in pausa/spot durante la lettura).`,
    `Usa \`${safePrefix}stop\` per fermare la musica.`,
  ].join(" ");
}

export = {
  resolveMusicBlocksTts,
  buildMusicBlocksTtsUserMessage,
};
