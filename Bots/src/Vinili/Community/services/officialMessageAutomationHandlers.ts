const { channelAllowsMedia, hasMediaPermission, isDiscordInviteLinkMessage, isMediaMessage } = require("./officialMessageAutomationMedia") as typeof import("./officialMessageAutomationMedia");
const { getCachedOrFetchMember } = require("./officialMessageAutomationMemberCache") as typeof import("./officialMessageAutomationMemberCache");
const { handleMovieNightVoteMessage } = require("./officialMessageAutomationMovieNight") as typeof import("./officialMessageAutomationMovieNight");
const { handleDisboardBump, handleDiscadiaBump, handleMyServerBump } = require("./officialMessageAutomationBumps") as typeof import("./officialMessageAutomationBumps");
const { handleVoteManagerMessage, processDiscadiaVote } = require("./officialMessageAutomationVotes") as typeof import("./officialMessageAutomationVotes");
const { processRecentVoteChannelMessages, processRecentCommandsChannelMessages, processAllRecentAutomationMessages } = require("./officialMessageAutomationStartup") as typeof import("./officialMessageAutomationStartup");

/* interruttori dalla dashboard (Risposte automatiche → Automazioni del server): spenta = il messaggio passa oltre */
function gated<F extends (...args: any[]) => any>(key: string, fn: F): F {
  return (async (...args: any[]) => {
    const gid = String(args[0]?.guild?.id || args[0]?.guildId || "");
    try {
      const T = require("../../../MultiGuild/core/tenantCommunityTools") as typeof import("../../../MultiGuild/core/tenantCommunityTools");
      /* interruttori della dashboard solo per le automazioni ancora mostrate lì (serata film, titoli):
         per bump e voti uno stato vecchio rimasto salvato non deve più spegnerli */
      if (gid && (key === "movieNight" || key === "headingBlock") && !(await T.isAutomationEnabled(gid, key))) return false;
      /* modulo "Bump e voti" acceso per questo servizio: ci pensa lui */
      const service =
        key === "bumpDisboard" ? "disboard" : key === "bumpDiscadia" ? "discadia" : key === "bumpMyServer" ? "myserver" : null;
      if (gid && service) {
        const { moduleHandlesBump } = require("../../../MultiGuild/services/bumpVotesRuntime") as typeof import("../../../MultiGuild/services/bumpVotesRuntime");
        if (await moduleHandlesBump(gid, service)) return false;
      }
    } catch (_) {}
    return fn(...args);
  }) as unknown as F;
}

export = {
  channelAllowsMedia,
  getCachedOrFetchMember,
  handleDisboardBump: gated("bumpDisboard", handleDisboardBump),
  handleDiscadiaBump: gated("bumpDiscadia", handleDiscadiaBump),
  handleMyServerBump: gated("bumpMyServer", handleMyServerBump),
  handleMovieNightVoteMessage: gated("movieNight", handleMovieNightVoteMessage),
  handleVoteManagerMessage: gated("votes", handleVoteManagerMessage),
  hasMediaPermission,
  isDiscordInviteLinkMessage,
  isMediaMessage,
  processRecentVoteChannelMessages,
  processRecentCommandsChannelMessages,
  processAllRecentAutomationMessages,
  processDiscadiaVote,
};
