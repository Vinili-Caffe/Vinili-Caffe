/** Conta articoli Blogger approvati nel forum nella finestra settimanale (anche via REST client). */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { ChannelType, Routes } = require("discord.js") as typeof import("discord.js");

function articoliForumId() {
  return String(IDs.channels?.approvazioneArticoli || IDs.channels?.automodExemptExtra || "").trim();
}

function approvatoTagId() {
  return String(IDs.forumTags?.articoliApprovato || "").trim();
}

function daPubblicareTagId() {
  return String(IDs.forumTags?.articoliDaPubblicare || "").trim();
}

function approvedTagIds() {
  return [approvatoTagId(), daPubblicareTagId()].filter((id?) => /^\d{16,22}$/.test(id));
}

function resolveRest(guild?) {
  return (
    guild?.client?._rest ||
    guild?.client?.rest ||
    global.botClient?._rest ||
    global.botClient?.rest ||
    null
  );
}

function snowflakeToMs(id?) {
  const n = BigInt(String(id || "0"));
  if (n <= 0n) return 0;
  return Number((n >> 22n) + 1420070400000n);
}

function normalizeThreadRow(raw?) {
  if (!raw) return null;
  const id = String(raw.id || "").trim();
  if (!/^\d{16,22}$/.test(id)) return null;
  const appliedTags = Array.isArray(raw.applied_tags)
    ? raw.applied_tags.map(String)
    : Array.isArray(raw.appliedTags)
      ? raw.appliedTags.map(String)
      : [];
  const ownerId = String(raw.owner_id || raw.ownerId || "").trim();
  const parentId = String(raw.parent_id || raw.parentId || "").trim();
  const createdMs =
    Number(raw.createdTimestamp || 0) ||
    (raw.createdAt ? new Date(raw.createdAt).getTime() : 0) ||
    snowflakeToMs(id);
  return {
    id,
    name: String(raw.name || ""),
    ownerId,
    parentId,
    appliedTags,
    createdMs,
    archived: Boolean(raw.thread_metadata?.archived ?? raw.archived),
  };
}

function threadHasApprovedTag(row?) {
  const wanted = new Set(approvedTagIds());
  if (!wanted.size) return false;
  return (row?.appliedTags || []).some((t?) => wanted.has(String(t)));
}

async function fetchForumThreadsViaRest(rest?, guildId?, forumId?) {
  const out = [];
  const seen = new Set();
  const pushAll = (threads?) => {
    for (const raw of threads || []) {
      const row = normalizeThreadRow(raw);
      if (!row || seen.has(row.id)) continue;
      if (row.parentId && row.parentId !== String(forumId)) continue;
      seen.add(row.id);
      out.push(row);
    }
  };

  try {
    const active: any = await rest.get(Routes.guildActiveThreads(String(guildId)));
    pushAll(active?.threads);
  } catch (_) {}

  for (const type of ["public", "private"]) {
    let before;
    for (let page = 0; page < 10; page += 1) {
      try {
        const qs = new URLSearchParams({ limit: "100" });
        if (before) qs.set("before", String(before));
        const archived: any = await rest.get(
          `${Routes.channelThreads(String(forumId), type)}?${qs.toString()}`,
        );
        const threads = Array.isArray(archived?.threads) ? archived.threads : [];
        if (!threads.length) break;
        pushAll(threads);
        before = threads[threads.length - 1]?.id;
        if (!archived?.has_more && !archived?.hasMore) break;
      } catch (_) {
        break;
      }
    }
  }

  return out;
}

async function fetchForumThreadsViaDiscordJs(forum?) {
  const out = [];
  const seen = new Set();
  const push = (thread?) => {
    const row = normalizeThreadRow({
      id: thread?.id,
      name: thread?.name,
      owner_id: thread?.ownerId,
      parent_id: thread?.parentId,
      applied_tags: thread?.appliedTags,
      createdTimestamp: thread?.createdTimestamp,
      archived: thread?.archived,
    });
    if (!row || seen.has(row.id)) return;
    seen.add(row.id);
    out.push(row);
  };

  try {
    const active = await forum.threads?.fetchActive?.().catch(() => null);
    for (const t of active?.threads?.values?.() || []) push(t);
  } catch {}

  for (const type of ["public", "private"]) {
    try {
      let before;
      for (let page = 0; page < 10; page += 1) {
        const archived = await forum.threads
          ?.fetchArchived?.({ before, limit: 100, type })
          .catch(() => null);
        const threads = [...(archived?.threads?.values?.() || [])];
        if (!threads.length) break;
        for (const t of threads) push(t);
        before = threads[threads.length - 1]?.id;
        if (!archived?.hasMore) break;
      }
    } catch {}
  }
  return out;
}

async function resolveApprovalTimestampMs(rest?, threadRow?) {
  const created = Number(threadRow?.createdMs || 0);
  if (!rest || !threadRow?.id) return created;
  try {
    const msgs: any = await rest.get(Routes.channelMessages(String(threadRow.id)), {
      query: { limit: 30 },
    });
    const list = Array.isArray(msgs) ? msgs : [];
    let best = 0;
    for (const msg of list) {
      if (!msg?.author?.bot) continue;
      const text = String(msg.content || "");
      if (!/articolo\s+\*?\*?approvato\*?\*?/i.test(text)) continue;
      const ts = snowflakeToMs(msg.id) || (msg.timestamp ? new Date(msg.timestamp).getTime() : 0);
      if (ts > best) best = ts;
    }
    if (best > 0) return best;
  } catch {}
  return created;
}

/**
 * Articoli con tag Approvato/Da Pubblicare dell’autore, approvati (o creati) nella finestra.
 */
async function countBloggerWeeklyApprovedArticles(guild?, userId?, weekStart?, weekEnd?) {
  const forumId = articoliForumId();
  const tagIds = approvedTagIds();
  const uid = String(userId || "").trim();
  if (!guild || !forumId || !tagIds.length || !/^\d{16,22}$/.test(uid)) return 0;
  const weekStartMs = Number(weekStart?.getTime?.() || 0);
  const weekEndMs = Number(weekEnd?.getTime?.() || 0);
  if (!weekStartMs || !weekEndMs || weekEndMs < weekStartMs) return 0;

  const rest = resolveRest(guild);
  let rows = [];
  if (rest) {
    rows = await fetchForumThreadsViaRest(rest, guild.id, forumId);
  } else {
    const forum =
      guild.channels?.cache?.get?.(forumId) ||
      (await guild.channels?.fetch?.(forumId).catch(() => null));
    if (!forum || forum.type !== ChannelType.GuildForum) return 0;
    rows = await fetchForumThreadsViaDiscordJs(forum);
  }

  let count = 0;
  for (const row of rows) {
    if (!threadHasApprovedTag(row)) continue;
    if (String(row.ownerId || "") !== uid) continue;
    const approvedAt = await resolveApprovalTimestampMs(rest, row);
    if (!approvedAt || approvedAt < weekStartMs || approvedAt > weekEndMs) continue;
    count += 1;
  }
  return count;
}

export = {
  articoliForumId,
  approvatoTagId,
  daPubblicareTagId,
  countBloggerWeeklyApprovedArticles,
};
