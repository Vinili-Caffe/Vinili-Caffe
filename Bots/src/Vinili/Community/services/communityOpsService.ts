/** Community ops: facade tenure, voto Discadia e numbering categorie (API invariata). */
const {
  upsertVoteRole,
  cleanupExpiredVoteRoles,
  startVoteRoleExpiryLoop,
} = require("./communityOpsVoteRole") as typeof import("./communityOpsVoteRole");
const { upsertVerifiedMember, applyTenureForMember, backfillVerificationTenure } = require("./communityOpsTenure") as typeof import("./communityOpsTenure");
const { queueCategoryRenumber, runAllGuilds } = require("./communityOpsCategoryRenumber") as typeof import("./communityOpsCategoryRenumber");
const { isCategoryNumberingBotRename } = require("./communityOpsCategoryRename") as typeof import("./communityOpsCategoryRename");

export = {
  upsertVoteRole,
  cleanupExpiredVoteRoles,
  startVoteRoleExpiryLoop,
  upsertVerifiedMember,
  applyTenureForMember,
  backfillVerificationTenure,
  queueCategoryRenumber,
  runAllGuilds,
  isCategoryNumberingBotRename,
};
