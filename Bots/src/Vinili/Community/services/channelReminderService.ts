const crypto = require("crypto") as typeof import("crypto");
const { ChannelReminder } = require("../schemas/channelReminderSchema") as typeof import("../schemas/channelReminderSchema");

const MAX_PENDING_PER_USER = 10;
const MAX_REASON_LENGTH = 500;
const SHORT_ID_BYTES = 3;
const DUE_BATCH_LIMIT = 100;
/** Dopo downtime: reminder scaduti da troppo non vanno dumpati tutti insieme. */
const STALE_DUE_EXPIRE_MS = 36 * 60 * 60 * 1000;

function makeShortId() {
  return crypto.randomBytes(SHORT_ID_BYTES).toString("hex");
}

async function countPendingForUser(userId?) {
  return ChannelReminder.countDocuments({
    userId: String(userId),
    sentAt: null,
  }).catch(() => 0);
}

async function createChannelReminder({
  guildId,
  channelId,
  userId,
  reason,
  sendAt,
}: {
  guildId?;
  channelId?;
  userId?;
  reason?;
  sendAt?;
} = {}) {
  const gid = String(guildId || "").trim();
  const cid = String(channelId || "").trim();
  const uid = String(userId || "").trim();
  const text = String(reason || "").trim();
  const when = sendAt instanceof Date ? sendAt : new Date(sendAt);

  if (!gid || !cid || !uid || !text || !Number.isFinite(when.getTime())) {
    return { ok: false, error: "invalid_input" };
  }
  if (text.length > MAX_REASON_LENGTH) {
    return { ok: false, error: "reason_too_long", max: MAX_REASON_LENGTH };
  }
  if (when.getTime() <= Date.now()) {
    return { ok: false, error: "not_future" };
  }

  const pending = await countPendingForUser(uid);
  if (pending >= MAX_PENDING_PER_USER) {
    return { ok: false, error: "limit", max: MAX_PENDING_PER_USER, pending };
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const shortId = makeShortId();
    try {
      const doc = await ChannelReminder.create({
        guildId: gid,
        channelId: cid,
        userId: uid,
        reason: text,
        sendAt: when,
        sentAt: null,
        shortId,
        createdAt: new Date(),
      });
      return { ok: true, reminder: doc };
    } catch (err: any) {
      if (err?.code === 11000) continue;
      global.logger?.error?.("[CHANNEL-REMINDER] create failed", err);
      return { ok: false, error: "db" };
    }
  }
  return { ok: false, error: "short_id" };
}

async function listPendingForUser(userId?) {
  const uid = String(userId || "").trim();
  if (!uid) return [];
  return ChannelReminder.find({ userId: uid, sentAt: null })
    .sort({ sendAt: 1 })
    .lean()
    .catch(() => []);
}

async function cancelByShortId({ userId, shortId }: { userId?; shortId? } = {}) {
  const uid = String(userId || "").trim();
  const sid = String(shortId || "").trim().toLowerCase();
  if (!uid || !sid) return { ok: false, error: "invalid_input" };

  const deleted = await ChannelReminder.findOneAndDelete({
    userId: uid,
    shortId: sid,
    sentAt: null,
  })
    .lean()
    .catch(() => null);

  if (!deleted) return { ok: false, error: "not_found" };
  return { ok: true, reminder: deleted };
}

async function loadDueChannelReminders(now?, limit = DUE_BATCH_LIMIT) {
  return ChannelReminder.find({
    sentAt: null,
    sendAt: { $lte: now },
  })
    .sort({ sendAt: 1 })
    .limit(limit)
    .lean()
    .catch(() => []);
}

async function claimChannelReminder(row?, now?) {
  if (!row?._id) return null;
  const claimed = await ChannelReminder.findOneAndUpdate(
    { _id: row._id, sentAt: null },
    { $set: { sentAt: now } },
    { new: true },
  )
    .lean()
    .catch(() => null);
  return claimed || null;
}

async function unclaimChannelReminder(row?) {
  if (!row?._id) return false;
  const out = await ChannelReminder.findOneAndUpdate(
    { _id: row._id, sentAt: { $ne: null } },
    { $set: { sentAt: null } },
    { new: true },
  )
    .lean()
    .catch(() => null);
  return Boolean(out);
}

function channelLooksUnwritable(channel?) {
  if (!channel || typeof channel.send !== "function") return true;
  try {
    if (typeof channel.permissionsFor === "function" && channel.guild?.members?.me) {
      const perms = channel.permissionsFor(channel.guild.members.me);
      if (perms && !perms.has?.("SendMessages")) return true;
    }
  } catch {
    /* ignore — REST client senza me: non bloccare, prova comunque send */
  }
  return false;
}

async function runDueChannelReminders(client?) {
  if (!client) return;
  const now = new Date();
  const due = await loadDueChannelReminders(now, DUE_BATCH_LIMIT);
  if (!due || !due.length) return;

  let expiredStale = 0;
  for (const row of due) {
    /* Claim solo dopo send ok: altrimenti canale mancante / REST fail brucia il reminder. */
    let claimed = null;
    try {
      const sendAtMs = row?.sendAt ? new Date(row.sendAt).getTime() : NaN;
      if (Number.isFinite(sendAtMs) && now.getTime() - sendAtMs > STALE_DUE_EXPIRE_MS) {
        claimed = await claimChannelReminder(row, now);
        if (claimed) expiredStale += 1;
        continue;
      }

      const channel =
        client.channels?.cache?.get?.(String(row.channelId)) ||
        (await client.channels?.fetch?.(String(row.channelId)).catch(() => null));

      if (!channel || typeof channel.send !== "function") {
        global.logger?.warn?.(
          `[CHANNEL-REMINDER] Channel missing, retry later shortId=${row.shortId} channelId=${row.channelId}`,
        );
        continue;
      }
      const reason = String(row.reason || "").trim() || "(nessun motivo)";
      /* Canale dove il bot non può più scrivere (es. canale comandi diventato di sola lettura): prima il
         reminder restava in coda per sempre («retry later» a ogni giro) e non arrivava mai. Ora si prova
         comunque il canale e, se Discord rifiuta, il reminder arriva in privato. */
      /* il controllo permessi è solo un indizio (nei worker può sbagliare): si prova sempre il canale */
      if (channelLooksUnwritable(channel)) {
        global.logger?.info?.(`[CHANNEL-REMINDER] Canale forse non scrivibile, provo comunque shortId=${row.shortId}`);
      }
      let sentInChannel = false;
      {
        sentInChannel = await channel
          .send({
            content: `<@${row.userId}> Reminder: ${reason}`,
            allowedMentions: { users: [String(row.userId)] },
          })
          .then(() => true)
          .catch((err?) => {
            const code = Number(err?.code || err?.rawError?.code || 0);
            /* 50001 accesso mancante, 50013 permessi mancanti: si passa ai DM; altri errori → riprova al giro dopo */
            if (code === 50001 || code === 50013) return false;
            throw err;
          });
      }
      if (!sentInChannel) {
        const user = await client.users?.fetch?.(String(row.userId)).catch(() => null);
        const where = row.channelId ? ` (impostato in <#${row.channelId}>)` : "";
        const dm = user
          ? await user.send({ content: `⏰ Reminder${where}: ${reason}` }).then(() => true).catch(() => false)
          : false;
        if (!dm) {
          global.logger?.warn?.(
            `[CHANNEL-REMINDER] Canale non scrivibile e DM chiusi, segnato come inviato shortId=${row.shortId} channelId=${row.channelId}`,
          );
        }
      }

      claimed = await claimChannelReminder(row, now);
      if (!claimed) {
        global.logger?.warn?.(
          `[CHANNEL-REMINDER] Sent but claim raced shortId=${row.shortId}`,
        );
      }
    } catch (error) {
      global.logger?.error?.(
        `[CHANNEL-REMINDER] Failed to send shortId=${row.shortId}`,
        error,
      );
      if (claimed) await unclaimChannelReminder(row).catch(() => false);
    }
  }
  if (expiredStale > 0) {
    global.logger?.info?.(`[CHANNEL-REMINDER] expired stale backlog without send: ${expiredStale}`);
  }
}

export = {
  MAX_PENDING_PER_USER,
  MAX_REASON_LENGTH,
  createChannelReminder,
  listPendingForUser,
  cancelByShortId,
  runDueChannelReminders,
};
