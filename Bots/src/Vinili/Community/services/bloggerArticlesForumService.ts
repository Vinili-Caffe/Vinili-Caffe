/** Forum articoli Blogger: auto-tag «In attesa» sui nuovi post. */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");

function approvazioneArticoliForumId() {
  return String(IDs.channels?.approvazioneArticoli || IDs.channels?.automodExemptExtra || "").trim();
}

function articoliInAttesaTagId() {
  return String(IDs.forumTags?.articoliInAttesa || "").trim();
}

function isBloggerArticoliForumThread(thread?) {
  const forumId = approvazioneArticoliForumId();
  if (!forumId || !thread) return false;
  return String(thread.parentId || "") === forumId;
}

/** Assegna subito il tag moderato «In attesa» (idempotente se già presente). */
async function ensureBloggerArticlePendingTag(thread?) {
  if (!isBloggerArticoliForumThread(thread)) return false;
  const tagId = articoliInAttesaTagId();
  if (!/^\d{16,22}$/.test(tagId)) return false;
  if (typeof thread.setAppliedTags !== "function") return false;

  const current = Array.isArray(thread.appliedTags)
    ? thread.appliedTags.map((id?) => String(id))
    : [];
  if (current.includes(tagId)) return true;

  try {
    await thread.setAppliedTags([tagId]);
    return true;
  } catch (err) {
    global.logger?.warn?.(
      "[bloggerArticlesForum] setAppliedTags in attesa failed:",
      thread?.id,
      err?.message || err,
    );
    return false;
  }
}

export = {
  approvazioneArticoliForumId,
  articoliInAttesaTagId,
  isBloggerArticoliForumThread,
  ensureBloggerArticlePendingTag,
};
