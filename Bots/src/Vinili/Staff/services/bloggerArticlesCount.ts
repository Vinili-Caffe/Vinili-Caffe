/** Conta articoli Blogger approvati nel forum nella finestra settimanale. */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { ChannelType } = require("discord.js") as typeof import("discord.js");

function articoliForumId() {
  return String(IDs.channels?.approvazioneArticoli || IDs.channels?.automodExemptExtra || "").trim();
}

function approvatoTagId() {
  return String(IDs.forumTags?.articoliApprovato || "").trim();
}

async function fetchForumThreads(forum?) {
  const out = [];
  if (!forum) return out;
  try {
    const active = await forum.threads?.fetchActive?.().catch(() => null);
    for (const t of active?.threads?.values?.() || []) out.push(t);
  } catch {}
  try {
    let before;
    for (let page = 0; page < 8; page += 1) {
      const archived = await forum.threads
        ?.fetchArchived?.({ before, limit: 100 })
        .catch(() => null);
      const threads = [...(archived?.threads?.values?.() || [])];
      if (!threads.length) break;
      out.push(...threads);
      before = threads[threads.length - 1]?.id;
      if (!archived?.hasMore) break;
    }
  } catch {}
  return out;
}

/**
 * Post creati nella settimana dal blogger con tag «Approvato».
 * Deduplica per thread id.
 */
async function countBloggerWeeklyApprovedArticles(guild?, userId?, weekStart?, weekEnd?) {
  const forumId = articoliForumId();
  const tagId = approvatoTagId();
  const uid = String(userId || "").trim();
  if (!guild || !forumId || !/^\d{16,22}$/.test(tagId) || !/^\d{16,22}$/.test(uid)) return 0;
  const weekStartMs = Number(weekStart?.getTime?.() || 0);
  const weekEndMs = Number(weekEnd?.getTime?.() || 0);
  if (!weekStartMs || !weekEndMs) return 0;

  const forum =
    guild.channels.cache.get(forumId) ||
    (await guild.channels.fetch(forumId).catch(() => null));
  if (!forum || forum.type !== ChannelType.GuildForum) return 0;

  const threads = await fetchForumThreads(forum);
  const seen = new Set();
  let count = 0;
  for (const thread of threads) {
    const id = String(thread?.id || "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (String(thread.ownerId || "") !== uid) continue;
    const tags = Array.isArray(thread.appliedTags)
      ? thread.appliedTags.map((t?) => String(t))
      : [];
    if (!tags.includes(tagId)) continue;
    const created = thread.createdTimestamp
      ? Number(thread.createdTimestamp)
      : thread.createdAt
        ? new Date(thread.createdAt).getTime()
        : 0;
    if (!created || created < weekStartMs || created > weekEndMs) continue;
    count += 1;
  }
  return count;
}

export = {
  articoliForumId,
  approvatoTagId,
  countBloggerWeeklyApprovedArticles,
};
