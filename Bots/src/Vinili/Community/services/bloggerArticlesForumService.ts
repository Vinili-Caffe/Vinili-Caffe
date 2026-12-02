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
  const parentId = String(thread.parentId || thread.parent?.id || "").trim();
  return parentId === forumId;
}

async function resolveForumThread(thread?) {
  if (!thread?.id) return null;
  if (thread.parentId || thread.parent?.id) return thread;
  if (typeof thread.fetch === "function") {
    const fresh = await thread.fetch().catch(() => null);
    if (fresh) return fresh;
  }
  return thread;
}

async function setPendingTagOnce(thread?, tagId?) {
  if (!thread || !tagId) return false;
  if (thread.archived && typeof thread.setArchived === "function") {
    await thread.setArchived(false).catch(() => null);
  }

  const current = Array.isArray(thread.appliedTags)
    ? thread.appliedTags.map((id?) => String(id))
    : [];
  if (current.includes(tagId)) return true;

  if (typeof thread.setAppliedTags === "function") {
    await thread.setAppliedTags([tagId]);
    return true;
  }

  /* Fallback REST (worker / partial senza helper d.js). */
  const client = thread.client;
  if (client?.rest?.patch && thread.id) {
    await client.rest.patch(`/channels/${thread.id}`, { body: { applied_tags: [tagId] } });
    return true;
  }
  return false;
}

/** Assegna subito il tag moderato «In attesa» (idempotente se già presente). */
async function ensureBloggerArticlePendingTag(thread?) {
  let target = await resolveForumThread(thread);
  if (!isBloggerArticoliForumThread(target)) return false;
  const tagId = articoliInAttesaTagId();
  if (!/^\d{16,22}$/.test(tagId)) {
    global.logger?.warn?.("[bloggerArticlesForum] missing articoliInAttesa tag id");
    return false;
  }

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      if (attempt > 0 && typeof target?.fetch === "function") {
        target = (await target.fetch().catch(() => target)) || target;
      }
      const ok = await setPendingTagOnce(target, tagId);
      if (ok) {
        if (attempt > 0) {
          global.logger?.info?.(
            `[bloggerArticlesForum] in attesa ok retry=${attempt} thread=${target?.id}`,
          );
        }
        return true;
      }
    } catch (err) {
      lastErr = err;
      const wait = 400 * (attempt + 1);
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  global.logger?.warn?.(
    "[bloggerArticlesForum] setAppliedTags in attesa failed:",
    target?.id,
    lastErr?.message || lastErr || "unknown",
  );
  return false;
}

export = {
  approvazioneArticoliForumId,
  articoliInAttesaTagId,
  isBloggerArticoliForumThread,
  ensureBloggerArticlePendingTag,
};
