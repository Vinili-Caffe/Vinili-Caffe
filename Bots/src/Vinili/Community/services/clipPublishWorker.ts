"use strict";

const fs = require("fs") as typeof import("fs");
const { AttachmentBuilder } = require("discord.js") as typeof import("discord.js");
const {
  claimClipPublishJobs,
  completeClipPublishJob,
} = require("../../../shared/clip/clipPublishHandoff") as typeof import("../../../shared/clip/clipPublishHandoff");
const { nextClipCount } = require("../utils/Quote/quoteCounter") as typeof import("../utils/Quote/quoteCounter");
const { resolveBoardPostChannel } = require("../utils/Quote/quotePostChannel") as typeof import("../utils/Quote/quotePostChannel");
const { registerClipBoardPost } = require("./repostService") as typeof import("./repostService");

const POLL_MS = 1_250;

async function resolveRequester(client?, guildId?, requesterId?) {
  const gid = String(guildId || "").trim();
  const uid = String(requesterId || "").trim();
  if (!client || !gid || !uid) return { id: uid, user: { id: uid } };
  let guild = client.guilds.cache.get(gid);
  if (!guild) {
    guild = await client.guilds.fetch(gid).catch(() => null);
  }
  if (!guild) return { id: uid, user: { id: uid } };
  const member = await guild.members.fetch(uid).catch(() => null);
  if (member) return member;
  const user = await client.users.fetch(uid).catch(() => null);
  if (user) return { id: uid, user, guild };
  return { id: uid, user: { id: uid } };
}

async function publishJob(client?, job?) {
  const guildId = String(job?.guildId || "").trim();
  const requesterId = String(job?.requesterId || "").trim();
  const mp3Path = String(job?.mp3Path || "").trim();
  if (!guildId || !requesterId || !mp3Path || !fs.existsSync(mp3Path)) {
    return { ok: false as const, message: "Clip handoff incompleto." };
  }

  const requester = await resolveRequester(client, guildId, requesterId);
  const transcription = String(job?.transcription || "").trim();
  const voiceChannelName = String(job?.voiceChannelName || "Vocale");
  const durationSec = Math.max(1, Math.floor(Number(job?.durationSec) || 0));

  let totalPosts;
  try {
    totalPosts = await nextClipCount(guildId);
  } catch (err: any) {
    global.logger?.warn?.("[clip-publish] counter:", err?.message || err);
    return { ok: false as const, message: "Contatore clip non disponibile." };
  }

  const bachecaSite = require("../../site/bacheca/bachecaSite") as typeof import("../../site/bacheca/bachecaSite");
  if (bachecaSite.isBachecaSiteGuild(guildId)) {
    const { registerBachecaClip } = require("../../site/bacheca/bachecaClip") as typeof import("../../site/bacheca/bachecaClip");
    const saved = await registerBachecaClip({
      guildId,
      requester,
      requesterId,
      mp3Path,
      transcription,
      totalPosts,
    });
    if (!saved.ok) return { ok: false as const, message: "Non riesco a salvare la clip in Bacheca." };
    return { ok: true as const, boardUrl: saved.boardUrl, count: totalPosts };
  }

  const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) return { ok: false as const, message: "Server non raggiungibile da Vinili." };

  const postChannel = await resolveBoardPostChannel(guild, "clip");
  if (!postChannel?.isTextBased?.()) {
    return { ok: false as const, message: "Canale Bacheca clip non configurato." };
  }

  const {
    resolveCommandPrefixForGuild,
  } = require("../../../MultiGuild/core/tenantGuildSettings") as typeof import("../../../MultiGuild/core/tenantGuildSettings");
  const { buildClipBoardEmbed } = require("./voiceClipService") as typeof import("./voiceClipService");
  const prefix = resolveCommandPrefixForGuild(guildId, client);
  const boardEmbed = buildClipBoardEmbed({
    requester,
    requesterId,
    voiceChannelName,
    durationSec,
    transcription,
    totalPosts,
    prefix,
    guildId,
  });

  const registered = await registerClipBoardPost({
    guild,
    guildId,
    requesterId,
    requester,
    postChannel,
    boardEmbed,
    mp3Path,
    transcription,
    totalPosts,
  }).catch((err?) => {
    global.logger?.warn?.("[clip-publish] register:", err?.message || err);
    return null;
  });

  let boardMsg = registered?.ok ? registered.boardMessage : null;
  if (!boardMsg) {
    const attachment = new AttachmentBuilder(mp3Path, { name: "clip.mp3" });
    const { withBoardDraft } = require("../utils/boardDrafts") as typeof import("../utils/boardDrafts");
    boardMsg = await postChannel
      .send(
        withBoardDraft({
          files: [attachment],
          embeds: [boardEmbed],
          allowedMentions: { users: [requesterId] },
        }),
      )
      .catch(() => null);
  }

  if (!boardMsg?.id) return { ok: false as const, message: "Pubblicazione clip fallita." };
  const boardUrl = `https://discord.com/channels/${guildId}/${postChannel.id}/${boardMsg.id}`;
  return { ok: true as const, boardUrl, count: totalPosts };
}

async function tickClipPublishWorker(client?) {
  if (!client?.user) return;
  const jobs = await claimClipPublishJobs(5);
  for (const job of jobs) {
    let result: { ok: boolean; boardUrl?: string; message?: string; count?: number | null } = {
      ok: false,
      message: "Pubblicazione clip fallita.",
    };
    try {
      result = await publishJob(client, job);
    } catch (err: any) {
      global.logger?.warn?.("[clip-publish] job:", job?.jobId, err?.message || err);
      result = { ok: false, message: "Errore durante la pubblicazione della clip." };
    }
    await completeClipPublishJob(job.jobId, result, job.mp3Path).catch(() => {});
  }
}

function startClipPublishWorker(client?) {
  if (!client || client._clipPublishWorkerStarted) return;
  client._clipPublishWorkerStarted = true;
  const tick = () => {
    void tickClipPublishWorker(client).catch((err?) => {
      global.logger?.warn?.("[clip-publish] tick:", err?.message || err);
    });
  };
  tick();
  const timer = setInterval(tick, POLL_MS);
  timer.unref?.();
  client._clipPublishWorkerInterval = timer;
}

export = {
  startClipPublishWorker,
  tickClipPublishWorker,
};
