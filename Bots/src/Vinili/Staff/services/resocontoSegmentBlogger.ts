/** Resoconti settimanali: segmento Blogger (articoli approvati nel forum). */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { STAFF_NEW_EMOJI } = require("../../Community/utils/staffListUtils") as typeof import("../../Community/utils/staffListUtils");
const { getBloggerResocontoWindow, resolveResocontoWeekKey, getCurrentResocontoPexWeekWindowUtc } = require("./resocontoTime") as typeof import("./resocontoTime");
const { wasPromotedToRoleInWindow } = require("./resocontoMembers") as typeof import("./resocontoMembers");
const { computeBloggerAction, bloggerActionToKey } = require("./resocontoGrades") as typeof import("./resocontoGrades");
const { countBloggerWeeklyApprovedArticles } = require("./bloggerArticlesCount") as typeof import("./bloggerArticlesCount");
const { hasSiteResocontoThisWeek } = require("./resocontoSegmentPosted") as typeof import("./resocontoSegmentPosted");
const { SiteDocument, SITE_DOCUMENT_TYPE } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { getGuildMemberCached } = require("../../../shared/discord/interactionEntityCache") as typeof import("../../../shared/discord/interactionEntityCache");
const { ensureStaff } = require("../utils/staffDocUtils") as typeof import("../utils/staffDocUtils");
const { getStaffDoc } = require("../utils/valutazionePanelActions") as typeof import("../utils/valutazionePanelActions");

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

  const window = getBloggerResocontoWindow(new Date());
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

/**
 * Ricalcola articoli + esito (Nulla/Depex) sui resoconti Blogger ancora pending della settimana.
 * Corregge conteggi a 0 e proposte «Richiamo» errate.
 */
async function repairPendingBloggerResoconti(client?) {
  const guildId = String(IDs.guilds?.main || "").trim();
  if (!guildId || !client) return { updated: 0 };
  /* Non usare la cache “lite” del REST client (manca client/_rest → conteggio sempre 0). */
  const guild =
    (typeof client.guilds?.fetch === "function"
      ? await client.guilds.fetch(guildId).catch(() => null)
      : null) || client.guilds?.cache?.get(guildId);
  if (!guild) return { updated: 0 };
  if (!guild.client && client) guild.client = client;

  const now = new Date();
  const weekKey = resolveResocontoWeekKey(now);
  const window = getBloggerResocontoWindow(now);
  const pexSkip = getCurrentResocontoPexWeekWindowUtc(now);
  const bloggerRoleId = String(IDs.roles?.Blogger || "").trim();

  const docs = await SiteDocument.find({
    docType: SITE_DOCUMENT_TYPE.STAFF_WORKFLOW,
    guildId,
    workflowQueue: "resoconti",
    workflowKind: "b",
    workflowWeekKey: weekKey,
    status: "pending",
  })
    .select("userId workflowMessageId workflowChannelId workflowRoleId workflowActionKey workflowFields content")
    .lean()
    .catch(() => []);

  if (!Array.isArray(docs) || !docs.length) return { updated: 0 };

  const { persistResocontoWorkflowFromPayload } = require("../../site/workflow/siteStaffWorkflowStore") as typeof import("../../site/workflow/siteStaffWorkflowStore");
  let updated = 0;

  for (const doc of docs) {
    const userId = String(doc?.userId || "").trim();
    const messageId = String(doc?.workflowMessageId || "").trim();
    if (!userId || !messageId) continue;

    const member = await getGuildMemberCached(guild, userId).catch(() => null);
    const weeklyArticles = await countBloggerWeeklyApprovedArticles(
      guild,
      userId,
      window.weekStart,
      window.weekEnd,
    );

    let bloggerPexedInWeek = false;
    try {
      const staffRaw = await getStaffDoc(guildId, userId).catch(() => null);
      const staffDoc = staffRaw ? ensureStaff(staffRaw) : null;
      if (staffDoc && bloggerRoleId) {
        bloggerPexedInWeek = wasPromotedToRoleInWindow(
          staffDoc,
          bloggerRoleId,
          pexSkip.windowStart,
          pexSkip.windowEndExclusive,
        );
      }
    } catch (_) {}

    const baseAction = computeBloggerAction(weeklyArticles, bloggerPexedInWeek);
    let action = baseAction;
    if (bloggerPexedInWeek) action = "Nulla — nuovo Blogger";
    const actionKey = bloggerActionToKey(baseAction);

    const prevArticles = Number(doc?.workflowFields?.weeklyArticles);
    const prevKey = String(doc?.workflowActionKey || "").trim().toLowerCase();
    const prevActionText = String(doc?.workflowFields?.azioneDisplay || "").trim();
    if (
      Number.isFinite(prevArticles) &&
      prevArticles === weeklyArticles &&
      prevKey === actionKey &&
      prevKey !== "rc" &&
      prevActionText === String(action || "")
    ) {
      continue;
    }

    const newBadge =
      bloggerPexedInWeek && String(action).startsWith("Nulla") ? ` ${STAFF_NEW_EMOJI}` : "";
    const contentBody = [
      `${E.VC_Blogger} **Blogger:** __<@${userId}>__${newBadge}`,
      `${E.reportmessage} **Articoli approvati:** __${weeklyArticles}__`,
      `${E.VC_BanHammer} **Azione:** __${action}__`,
    ].join("\n");

    await persistResocontoWorkflowFromPayload(guild, {
      messageId,
      channelId: String(doc?.workflowChannelId || "site"),
      userId,
      kind: "b",
      roleId: String(doc?.workflowRoleId || bloggerRoleId || ""),
      actionKey,
      content: contentBody,
      status: "pending",
      weekKey,
      workflowFields: {
        ...(doc?.workflowFields && typeof doc.workflowFields === "object" ? doc.workflowFields : {}),
        weeklyArticles,
        azioneDisplay: String(action || ""),
        isNewStaff: Boolean(bloggerPexedInWeek),
        inPause: false,
      },
    });
    updated += 1;
  }

  return { updated };
}

export = { processBloggerResocontoMember, repairPendingBloggerResoconti };
