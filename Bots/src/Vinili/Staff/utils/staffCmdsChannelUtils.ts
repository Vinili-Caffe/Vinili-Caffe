const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getStaffCmdsThreadIds } = require("../../Community/services/globalSettingsBucket") as typeof import("../../Community/services/globalSettingsBucket");

let threadIdsCache = { pm: null, high: null };

function staffCmdsChannelId() {
  return String(IDs.channels?.staffCmds || "").trim();
}

function partnerCmdsChannelId() {
  return String(IDs.channels?.partnerCmds || "").trim();
}

function setStaffCmdsThreadIdsCache(ids: Record<string, any> = {}) {
  const partnerCmds = partnerCmdsChannelId();
  threadIdsCache = {
    /* Preferisci il canale dedicato PM cmds; fallback legacy thread id. */
    pm: partnerCmds || (ids?.pm ? String(ids.pm) : null),
    high: ids?.high ? String(ids.high) : null,
  };
}

function getStaffCmdsThreadIdsCache() {
  const partnerCmds = partnerCmdsChannelId();
  return {
    pm: partnerCmds || threadIdsCache.pm,
    high: threadIdsCache.high,
  };
}

function isChannelOrThreadUnderStaffCmds(channel?) {
  const cmds = staffCmdsChannelId();
  const partnerCmds = partnerCmdsChannelId();
  if (!channel) return false;
  const id = String(channel.id);
  if (partnerCmds && id === partnerCmds) return true;
  if (cmds && id === cmds) return true;
  if (typeof channel.isThread === "function" && channel.isThread()) {
    const parent = String(channel.parentId || "");
    if (cmds && parent === cmds) return true;
    if (partnerCmds && parent === partnerCmds) return true;
  }
  return false;
}

function isStaffCmdsMainChannel(channel?) {
  const cmds = staffCmdsChannelId();
  if (!channel || !cmds) return false;
  return String(channel.id) === cmds;
}

function isPmCommandsThreadName(channel?) {
  const name = String(channel?.name || "").trim().toLowerCase();
  return (
    name.includes("partner manager") ||
    name.includes("comandi partner") ||
    name.includes("comandi pm") ||
    name.includes("partner cmds") ||
    name.includes("partner᲼cmds")
  );
}

function isHighCommandsThreadName(channel?) {
  const name = String(channel?.name || "").trim().toLowerCase();
  return name.includes("high staff") || name.includes("comandi high");
}

function isPartnerCmdsChannel(channel?) {
  const partnerCmds = partnerCmdsChannelId();
  if (!partnerCmds || !channel) return false;
  return String(channel.id) === partnerCmds;
}

function isStaffCmdsPmCommandsThreadSync(channel?) {
  if (!channel) return false;
  if (isPartnerCmdsChannel(channel)) return true;
  const cached = getStaffCmdsThreadIdsCache().pm;
  if (cached && String(channel.id) === String(cached)) return true;
  if (typeof channel.isThread !== "function" || !channel.isThread()) return false;
  const parentId = staffCmdsChannelId();
  if (!parentId || String(channel.parentId || "") !== parentId) return false;
  return isPmCommandsThreadName(channel);
}

function isHighStaffCommandsThread(channel?) {
  if (!channel || typeof channel.isThread !== "function" || !channel.isThread()) return false;
  const parentId = staffCmdsChannelId();
  if (!parentId || String(channel.parentId || "") !== parentId) return false;
  const cached = getStaffCmdsThreadIdsCache().high;
  if (cached && String(channel.id) === String(cached)) return true;
  return isHighCommandsThreadName(channel);
}

async function isStaffCmdsPmCommandsThread(channel?) {
  if (!channel) return false;
  if (isPartnerCmdsChannel(channel)) return true;
  const cached = getStaffCmdsThreadIdsCache().pm;
  if (cached && String(channel.id) === String(cached)) return true;
  if (typeof channel.isThread === "function" && channel.isThread()) {
    const parentId = staffCmdsChannelId();
    if (parentId && String(channel.parentId || "") === parentId) {
      if (isPmCommandsThreadName(channel)) return true;
    }
  }
  try {
    const ids = await getStaffCmdsThreadIds();
    if (ids?.pm && String(channel.id) === String(ids.pm)) return true;
  } catch (_) {}
  return false;
}

async function isStaffCmdsHighCommandsThread(channel?) {
  if (!channel || typeof channel.isThread !== "function" || !channel.isThread()) return false;
  const parentId = staffCmdsChannelId();
  if (!parentId || String(channel.parentId || "") !== parentId) return false;
  const cached = getStaffCmdsThreadIdsCache().high;
  if (cached && String(channel.id) === String(cached)) return true;
  if (isHighCommandsThreadName(channel)) return true;
  try {
    const ids = await getStaffCmdsThreadIds();
    if (ids?.high && String(channel.id) === String(ids.high)) return true;
  } catch (_) {}
  return false;
}

async function isStaffCmdsManagedCommandsThread(channel?) {
  return (await isStaffCmdsPmCommandsThread(channel)) || (await isStaffCmdsHighCommandsThread(channel));
}

let staffCmdsThreadIdsHydratePromise = null;

async function ensureStaffCmdsThreadIdsHydrated() {
  const cache = getStaffCmdsThreadIdsCache();
  if (cache.pm && cache.high) return cache;
  if (!staffCmdsThreadIdsHydratePromise) {
    staffCmdsThreadIdsHydratePromise = (async () => {
      try {
        const ids = await getStaffCmdsThreadIds();
        setStaffCmdsThreadIdsCache(ids);
      } catch (err) {
        global.logger?.warn?.("[staffCmdsChannelUtils] hydrate thread ids:", err?.message || err);
      } finally {
        staffCmdsThreadIdsHydratePromise = null;
      }
    })();
  }
  await staffCmdsThreadIdsHydratePromise;
  return getStaffCmdsThreadIdsCache();
}

function resolveStaffCmdsThreadSpecKeySync(channel?, ids: Record<string, any> = {}) {
  if (!channel) return null;
  if (isPartnerCmdsChannel(channel)) return "pm";
  if (typeof channel.isThread !== "function" || !channel.isThread()) return null;
  const parentId = staffCmdsChannelId();
  if (!parentId || String(channel.parentId || "") !== parentId) return null;
  const threadId = String(channel.id);
  if (ids.pm && threadId === String(ids.pm)) return "pm";
  if (ids.high && threadId === String(ids.high)) return "high";
  if (isPmCommandsThreadName(channel)) return "pm";
  if (isHighCommandsThreadName(channel)) return "high";
  return null;
}

export = {
  staffCmdsChannelId,
  partnerCmdsChannelId,
  setStaffCmdsThreadIdsCache,
  getStaffCmdsThreadIdsCache,
  isChannelOrThreadUnderStaffCmds,
  isStaffCmdsMainChannel,
  isStaffCmdsPmCommandsThreadSync,
  isHighStaffCommandsThread,
  isStaffCmdsPmCommandsThread,
  isStaffCmdsManagedCommandsThread,
  ensureStaffCmdsThreadIdsHydrated,
  resolveStaffCmdsThreadSpecKeySync,
};
