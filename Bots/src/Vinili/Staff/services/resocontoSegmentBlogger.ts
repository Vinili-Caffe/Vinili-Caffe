/** Resoconti settimanali: segmento Blogger (articoli approvati nel forum). */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { STAFF_NEW_EMOJI } = require("../../Community/utils/staffListUtils") as typeof import("../../Community/utils/staffListUtils");
const { getPmResocontoWindow } = require("./resocontoTime") as typeof import("./resocontoTime");
const { wasPromotedToRoleInWindow } = require("./resocontoMembers") as typeof import("./resocontoMembers");
const { computeBloggerAction, bloggerActionToKey } = require("./resocontoGrades") as typeof import("./resocontoGrades");
const { countBloggerWeeklyApprovedArticles } = require("./bloggerArticlesCount") as typeof import("./bloggerArticlesCount");
const { hasSiteResocontoThisWeek } = require("./resocontoSegmentPosted") as typeof import("./resocontoSegmentPosted");
const { getCurrentResocontoPexWeekWindowUtc } = require("./resocontoTime") as typeof import("./resocontoTime");

const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");

async function processBloggerResocontoMember({
  member,
  userId,
  staffDoc,
  jobsDebug,
  forceTarget,
  ignorePostedState,
  guild,
  guildId,
  resocontoWeekKey,
  newSiteWorkflowMessageId,
}) {
  const alreadyHad =
    !forceTarget &&
    !ignorePostedState &&
    (await hasSiteResocontoThisWeek(guildId, resocontoWeekKey, userId, "b"));
  const result = { sent: 0 };
  if (alreadyHad) {
    if (jobsDebug) {
      global.logger?.info?.(
        `[WEEKLY STAFF RESOCONTO] Blogger skipped: ${userId} reason=already_posted_this_cycle`,
      );
    }
    return result;
  }

  const bloggerRoleId = String(IDs.roles?.Blogger || "").trim();
  if (!bloggerRoleId || !member?.roles?.cache?.has?.(bloggerRoleId)) return result;

  const window = getPmResocontoWindow(new Date());
  const pexSkip = getCurrentResocontoPexWeekWindowUtc(new Date());
  const bloggerPexedInWeek = wasPromotedToRoleInWindow(
    staffDoc,
    bloggerRoleId,
    pexSkip.windowStart,
    pexSkip.windowEndExclusive,
  );

  const weeklyArticles = await countBloggerWeeklyApprovedArticles(
    guild,
    userId,
    window.weekStart,
    window.weekEnd,
  );
  const baseAction = computeBloggerAction(weeklyArticles, bloggerPexedInWeek);
  let action = baseAction;
  if (bloggerPexedInWeek) action = "Nulla — nuovo Blogger";

  const newBadge =
    bloggerPexedInWeek && String(action).startsWith("Nulla") ? ` ${STAFF_NEW_EMOJI}` : "";
  const contentBody = [
    `${E.VC_Blogger} **Blogger:** __<@${userId}>__${newBadge}`,
    `${E.reportmessage} **Articoli approvati:** __${weeklyArticles}__`,
    `${E.VC_BanHammer} **Azione:** __${action}__`,
  ].join("\n");

  const siteMessageId = newSiteWorkflowMessageId();
  try {
    const { persistResocontoWorkflowFromPayload } = require("../../site/workflow/siteStaffWorkflowStore") as typeof import("../../site/workflow/siteStaffWorkflowStore");
    await persistResocontoWorkflowFromPayload(guild, {
      messageId: siteMessageId,
      channelId: "site",
      userId,
      kind: "b",
      roleId: bloggerRoleId,
      actionKey: bloggerActionToKey(baseAction),
      content: contentBody,
      status: "pending",
      createdAt: new Date(),
      weekKey: resocontoWeekKey,
      workflowFields: {
        weeklyArticles,
        azioneDisplay: String(action || ""),
        isNewStaff: Boolean(bloggerPexedInWeek),
        inPause: false,
      },
    });
  } catch (err) {
    global.logger?.warn?.("[WEEKLY STAFF RESOCONTO] site Blogger persist failed:", err?.message || err);
    return result;
  }

  result.sent += 1;
  try {
    const { notifyInboxStaffNewItem } = require("../../site/workflow/siteStaffWorkflowNotifications") as typeof import("../../site/workflow/siteStaffWorkflowNotifications");
    const subjectName = String(member?.displayName || member?.user?.username || userId).trim();
    void notifyInboxStaffNewItem({
      guild,
      queue: "resoconti",
      subjectUserId: String(userId),
      subjectName,
      kind: "b",
      title: "Nuovo resoconto Blogger",
      body: `Resoconto Blogger di ${subjectName} in attesa di revisione.`,
      messageId: String(siteMessageId || ""),
      dedupeKey: `inbox:resoconti:new:${siteMessageId || userId}`,
    }).catch(() => 0);
  } catch (_) {}

  return result;
}

export = { processBloggerResocontoMember };
