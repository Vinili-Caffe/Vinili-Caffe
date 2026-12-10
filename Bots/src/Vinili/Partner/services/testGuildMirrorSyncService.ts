"use strict";
/**
 * Keep test guild structure aligned with main.
 * Creates missing mirrored roles/channels; deletes mirrored ones removed on main.
 * Test-only roles/channels (not mirrored from main) are never deleted.
 */
const { ChannelType, PermissionsBitField, Routes } = require("discord.js") as typeof import("discord.js");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { shouldStartExternalWorkerLoop } = require("../../../shared/runtime/externalWorkerGate") as typeof import("../../../shared/runtime/externalWorkerGate");
const {
  getMainGuildId,
  getTestGuildId,
  isTestMirrorGuild,
  persistTestMirrorMaps,
  removeMirrorRemapEntries,
  buildLiveMirrorMaps,
  loadMaps,
  channelKey,
  categoryCoreLabel,
  remapDeepConfigForTestGuild,
} = require("../../Config/testGuildMirrorRemap") as typeof import("../../Config/testGuildMirrorRemap");

const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
let mirrorTimer = null;
let mirrorInFlight = false;
const joinRoleSyncInFlight = new Set();

function sleep(ms?) {
  return new Promise((r?) => setTimeout(r, ms));
}

function mapOverwrites(srcOverwrites?, roleMap?, testGuild?) {
  const out = [];
  for (const ow of srcOverwrites.cache.values()) {
    let mappedId = null;
    if (ow.type === 0) {
      mappedId = roleMap.get(String(ow.id)) || null;
      if (!mappedId && String(ow.id) === String(IDs.guilds?.main)) mappedId = testGuild.id;
    } else if (ow.type === 1) {
      if (testGuild.members.cache.has(String(ow.id))) mappedId = String(ow.id);
    }
    if (!mappedId) continue;
    out.push({ id: mappedId, allow: ow.allow.bitfield, deny: ow.deny.bitfield, type: ow.type });
  }
  return out;
}

function resolveGuildRest(guild?, client?) {
  /* site-api / bot-workers: createSiteApiRestClient espone `_rest`, non `.rest`. */
  return (
    client?._rest ||
    client?.rest ||
    guild?.client?._rest ||
    guild?.client?.rest ||
    null
  );
}

function rolePositionOf(role?) {
  const n = Number(role?.position);
  return Number.isFinite(n) ? n : 0;
}

/** Client REST non ha Role#comparePositionTo: confronta solo i numeri. */
function botCanReorderRole(botHighest?, role?) {
  if (!role) return false;
  if (!botHighest?.id) return true;
  if (String(role.id) === String(botHighest.id)) return false;
  if (typeof botHighest.comparePositionTo === "function") {
    try {
      return botHighest.comparePositionTo(role) > 0;
    } catch {
      /* fall through */
    }
  }
  return rolePositionOf(botHighest) > rolePositionOf(role);
}

/** Code per nome (asc): sul main ci sono N separatori uguali, serve 1:1 non “primo match”. */
function buildRoleNameQueues(roles?, { skipId = "", includeManaged = true } = {}) {
  const queues = new Map();
  const list = [...(roles || [])]
    .filter((r?) => r && String(r.id) !== String(skipId || "") && (includeManaged || !r.managed))
    .sort((a?, b?) => rolePositionOf(a) - rolePositionOf(b) || String(a.id).localeCompare(String(b.id)));
  for (const r of list) {
    const name = String(r.name || "");
    if (!queues.has(name)) queues.set(name, []);
    queues.get(name).push(r);
  }
  return queues;
}

function takeNextNamedRole(queues?, name?) {
  const q = queues?.get?.(String(name || ""));
  if (!q?.length) return null;
  return q.shift() || null;
}

function removeRoleFromNameQueues(queues?, role?) {
  if (!queues || !role) return;
  const q = queues.get(String(role.name || ""));
  if (!q?.length) return;
  const id = String(role.id);
  const idx = q.findIndex((r?) => String(r.id) === id);
  if (idx >= 0) q.splice(idx, 1);
}

async function mirrorRenameRole(role?, name?, reason?) {
  const next = String(name || "");
  if (!role || !next || String(role.name || "") === next) return role;
  if (typeof role.edit === "function") {
    return role.edit({ name: next }, reason || "testGuildMirrorSync: rename like main");
  }
  if (typeof role.setName === "function") {
    return role.setName(next, reason || "testGuildMirrorSync: rename like main");
  }
  const rest = role?.guild?.client?._rest || role?.guild?.client?.rest;
  if (!rest || !role.guild?.id) throw new Error("role rename unavailable");
  const { Routes: R } = require("discord.js") as typeof import("discord.js");
  const updated = await rest.patch(R.guildRole(role.guild.id, role.id), {
    body: { name: next },
    reason: reason ? String(reason).slice(0, 512) : undefined,
  });
  role.name = updated?.name || next;
  return role;
}

async function reorderTestRolesLikeMain(main?, test?, me?, roleMap?, client?) {
  const botHighest = me?.roles?.highest || null;
  const editable = [...test.roles.cache.values()].filter((r?) => {
    if (!r || r.id === test.id || r.managed) return false;
    return botCanReorderRole(botHighest, r);
  });
  if (!editable.length) {
    return {
      ok: false,
      moved: 0,
      error: `no_editable_roles highest=${botHighest?.name || "?"}:${rolePositionOf(botHighest)}`,
    };
  }
  const editableById = new Map(editable.map((r?) => [String(r.id), r]));
  const nameQueues = buildRoleNameQueues(editable, { skipId: test.id, includeManaged: false });
  const mainAsc = [...main.roles.cache.values()]
    .filter((r?) => r.id !== main.id && !r.managed)
    .sort((a?, b?) => rolePositionOf(a) - rolePositionOf(b) || String(a.id).localeCompare(String(b.id)));
  const desiredAsc = [];
  const seen = new Set();
  for (const src of mainAsc) {
    const mappedId = String(roleMap?.get?.(String(src.id)) || roleMap?.get?.(src.id) || "").trim();
    let dest = mappedId && !seen.has(mappedId) ? editableById.get(mappedId) : null;
    if (!dest) {
      dest = takeNextNamedRole(nameQueues, src.name);
      if (dest && seen.has(String(dest.id))) dest = null;
    } else {
      /* consuma anche dalla coda nome così i duplicati successivi non riprendono lo stesso */
      const q = nameQueues.get(String(src.name || ""));
      if (q?.length) {
        const idx = q.findIndex((r?) => String(r.id) === String(dest.id));
        if (idx >= 0) q.splice(idx, 1);
      }
    }
    if (!dest || seen.has(String(dest.id)) || !editableById.has(String(dest.id))) continue;
    desiredAsc.push(dest);
    seen.add(String(dest.id));
  }
  /* Extra test-only sotto; mirrored nello stesso ordine relativo del main (asc = dal basso). */
  const extras = editable.filter((r?) => !seen.has(String(r.id))).sort((a?, b?) => rolePositionOf(a) - rolePositionOf(b));
  const finalAsc = [...extras, ...desiredAsc];
  if (!finalAsc.length) return { ok: true, moved: 0, editable: editable.length };

  const botPos = botHighest ? rolePositionOf(botHighest) : finalAsc.length + 1;
  const maxPos = Math.max(1, botPos - 1);
  /*
   * MAI comprimere più ruoli sulla stessa position (prima: Math.min → 200 ruoli su pos 49).
   * Sotto il bot servono position uniche 1..count.
   */
  const count = Math.min(finalAsc.length, maxPos);
  if (count < 1) {
    return {
      ok: false,
      moved: 0,
      error: `bot_too_low highest=${botHighest?.name || "?"}:${botPos}`,
      editable: editable.length,
    };
  }
  /* Se non entrano tutti, tieni la cima (mirrored) e lascia fuori gli extra più bassi. */
  const toPlace = finalAsc.slice(finalAsc.length - count);
  const positions = toPlace.map((r?, idx?) => ({ role: r.id, position: idx + 1 }));

  const posSet = new Set(positions.map((p?) => p.position));
  if (posSet.size !== positions.length) {
    return { ok: false, moved: 0, error: "duplicate_positions_bug", editable: editable.length };
  }

  /* mirrorRealChange1: ruoli già al posto giusto → niente richiesta e niente "rolePos=212/212" nel log */
  const editableRoleById = new Map(editable.map((r?) => [String(r.id), r]));
  const wrong = positions.filter((p?) => rolePositionOf(editableRoleById.get(String(p.role))) !== Number(p.position)).length;
  if (!wrong) {
    return { ok: true, moved: 0, skipped: "already_ordered", editable: editable.length, botPos, count, mirrored: desiredAsc.length, extras: extras.length };
  }
  const body = positions.map((row?) => ({ id: String(row.role), position: Number(row.position) }));
  const rest = resolveGuildRest(test, client);
  try {
    if (rest) {
      await rest.patch(Routes.guildRoles(test.id), { body });
    } else if (typeof test.roles?.setPositions === "function") {
  await test.roles.setPositions(positions);
    } else {
      throw new Error("no_rest_client");
    }
  } catch (e) {
    return {
      ok: false,
      moved: 0,
      error: String(e?.message || e),
      editable: editable.length,
      botPos,
      count,
      mirrored: desiredAsc.length,
      extras: extras.length,
    };
  }
  return {
    ok: true,
    moved: wrong,
    editable: editable.length,
    botPos,
    count,
    mirrored: desiredAsc.length,
    extras: extras.length,
  };
}

async function resolveEditableChannel(guild?, dest?) {
  const id = String(dest?.id || "").trim();
  if (!guild?.channels || !id) return null;
  const cached = guild.channels.cache.get(id);
  if (cached && (typeof cached.setName === "function" || typeof cached.edit === "function")) {
    return cached;
  }
  const fetched = await guild.channels.fetch(id).catch(() => null);
  if (fetched && (typeof fetched.setName === "function" || typeof fetched.edit === "function")) {
    return fetched;
  }
  return cached || fetched || dest || null;
}

async function mirrorRenameChannel(guild?, dest?, name?, reason?) {
  const id = String(dest?.id || "").trim();
  if (!guild?.channels || !id) throw new Error("no dest channel");
  const ch = await resolveEditableChannel(guild, dest);
  const reasonText = String(reason || "testGuildMirrorSync");
  const nextName = String(name || "");
  if (typeof ch?.setName === "function") return ch.setName(nextName, reasonText);
  if (typeof ch?.edit === "function") return ch.edit({ name: nextName, reason: reasonText });
  if (typeof guild.channels?.edit === "function") {
    return guild.channels.edit(id, { name: nextName, reason: reasonText });
  }
  /* partial / DirectoryChannel / manager senza .edit → REST */
  if (!guild.client?.rest) throw new Error("channel not editable");
  return guild.client.rest.patch(Routes.channel(id), {
    body: { name: nextName },
    reason: reasonText,
  });
}

async function mirrorSetParent(guild?, dest?, parentId?, reason?) {
  const id = String(dest?.id || "").trim();
  if (!guild?.channels || !id) throw new Error("no dest channel");
  const ch = await resolveEditableChannel(guild, dest);
  const parent = parentId || null;
  const reasonText = String(reason || "testGuildMirrorSync");
  if (typeof ch?.setParent === "function") {
    return ch.setParent(parent, { lockPermissions: false, reason: reasonText });
  }
  if (typeof ch?.edit === "function") {
    return ch.edit({ parent, lockPermissions: false, reason: reasonText });
  }
  if (typeof guild.channels?.edit === "function") {
    return guild.channels.edit(id, {
      parent,
      lockPermissions: false,
      reason: reasonText,
    });
  }
  if (!guild.client?.rest) throw new Error("channel parent not editable");
  return guild.client.rest.patch(Routes.channel(id), {
    body: { parent_id: parent, lock_permissions: false },
    reason: reasonText,
  });
}

async function syncMirroredCategoryFields(src?, dest?, roleMap?, test?, stats?) {
  if (!src || !dest) return;
  try {
    if (String(dest.name || "") !== String(src.name || "")) {
      await mirrorRenameChannel(test, dest, src.name, "testGuildMirrorSync: rename category like main");
      stats.channelsUpdated = (stats.channelsUpdated || 0) + 1;
      await sleep(180);
    }
  } catch (e) {
    stats.errors.push(`catRename:${src.name}:${e.message || e}`);
  }
  try {
    const overs = mapOverwrites(src.permissionOverwrites, roleMap, test);
    if (overs.length && typeof dest.permissionOverwrites?.set === "function") {
      await dest.permissionOverwrites.set(overs, "testGuildMirrorSync: category overwrites");
    }
  } catch (e) {
    stats.errors.push(`catOw:${src.name}:${e.message || e}`);
  }
}

const MIRROR_ORDERABLE_CHANNEL_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
]);

/**
 * Allinea ordine categorie + canali del test al main.
 * Discord ordina per fratelli (categorie tra loro; canali dentro ogni parent):
 * non si possono copiare i rawPosition assoluti da un altro server.
 */
async function reorderTestChannelsLikeMain(main?, test?, channelMap?, client?) {
  const mainToTest = new Map();
  for (const [mainId, testId] of channelMap.entries()) {
    const mid = String(mainId || "").trim();
    const tid = String(testId || "").trim();
    if (mid && tid) mainToTest.set(mid, tid);
  }

  const payload = [];

  const mainCats = [...main.channels.cache.values()]
    .filter((c?) => c?.type === ChannelType.GuildCategory)
    .sort(
      (a?, b?) =>
        Number(a.rawPosition) - Number(b.rawPosition) ||
        Number(a.position) - Number(b.position) ||
        String(a.id).localeCompare(String(b.id)),
    );

  const mirroredCats = [];
  for (const src of mainCats) {
    const tid = mainToTest.get(String(src.id));
    const dest = tid ? test.channels.cache.get(tid) : null;
    if (dest?.type === ChannelType.GuildCategory) mirroredCats.push(dest);
  }
  const mirroredCatIds = new Set(mirroredCats.map((c?) => String(c.id)));
  const extraCats = [...test.channels.cache.values()]
    .filter((c?) => c?.type === ChannelType.GuildCategory && !mirroredCatIds.has(String(c.id)))
    .sort(
      (a?, b?) =>
        Number(a.rawPosition) - Number(b.rawPosition) || Number(a.position) - Number(b.position),
    );

  let catPos = 0;
  for (const dest of [...mirroredCats, ...extraCats]) {
    payload.push({ channel: dest.id, position: catPos });
    catPos += 1;
  }

  function appendChildrenOrder(mainParentId?, testParentId?) {
    const mainParentKey = String(mainParentId || "");
    const testParentKey = String(testParentId || "");
    const mainChildren = [...main.channels.cache.values()]
      .filter(
        (c?) =>
          MIRROR_ORDERABLE_CHANNEL_TYPES.has(c?.type) &&
          String(c.parentId || "") === mainParentKey,
      )
      .sort(
        (a?, b?) =>
          Number(a.rawPosition) - Number(b.rawPosition) ||
          Number(a.position) - Number(b.position) ||
          String(a.id).localeCompare(String(b.id)),
      );
    const mirrored = [];
    for (const src of mainChildren) {
      const tid = mainToTest.get(String(src.id));
      const dest = tid ? test.channels.cache.get(tid) : null;
      if (dest && MIRROR_ORDERABLE_CHANNEL_TYPES.has(dest.type)) mirrored.push(dest);
    }
    const mirroredIds = new Set(mirrored.map((c?) => String(c.id)));
    const extras = [...test.channels.cache.values()]
      .filter(
        (c?) =>
          MIRROR_ORDERABLE_CHANNEL_TYPES.has(c?.type) &&
          String(c.parentId || "") === testParentKey &&
          !mirroredIds.has(String(c.id)),
      )
      .sort(
        (a?, b?) =>
          Number(a.rawPosition) - Number(b.rawPosition) || Number(a.position) - Number(b.position),
      );
    let pos = 0;
    for (const dest of [...mirrored, ...extras]) {
      payload.push({ channel: dest.id, position: pos });
      pos += 1;
    }
  }

  appendChildrenOrder(null, null);
  for (const src of mainCats) {
    const tid = mainToTest.get(String(src.id));
    if (tid) appendChildrenOrder(src.id, tid);
  }

  if (!payload.length) return { ok: true, moved: 0 };

  let need = false;
  for (const row of payload) {
    const live = test.channels.cache.get(row.channel);
    if (!live || Number(live.rawPosition) !== Number(row.position)) {
      need = true;
      break;
    }
  }
  if (!need) return { ok: true, moved: 0, skipped: "already_ordered" };

  /* Body API: solo id+position (parent già allineato; un solo parent_id change per request). */
  const body = payload.map((row?) => ({
    id: String(row.channel),
    position: Number(row.position),
  }));

  const rest = resolveGuildRest(test, client);
  try {
    /* Preferisci REST: su alcuni client worker channels.setPositions non c'è. */
    if (rest) {
      await rest.patch(Routes.guildChannels(test.id), { body });
      return { ok: true, moved: payload.length, via: "rest" };
    }
    if (typeof test.channels?.setPositions === "function") {
      await test.channels.setPositions(payload);
      return { ok: true, moved: payload.length };
    }
    throw new Error("no_rest_client");
  } catch (e) {
  let moved = 0;
    for (const row of payload) {
    try {
        const dest = await resolveEditableChannel(test, test.channels.cache.get(row.channel));
        if (!dest || typeof dest.setPosition !== "function") continue;
        await dest.setPosition(row.position, { reason: "testGuildMirrorSync: position like main" });
      moved += 1;
        await sleep(80);
    } catch (_) {
      /* ignore single */
    }
  }
    if (moved > 0) return { ok: true, moved, fallback: true, error: String(e?.message || e) };
  return {
      ok: false,
      moved: 0,
    fallback: true,
      error: String(e?.message || e),
  };
  }
}

/**
 * Se sul test ci sono categorie doppie (stesso core label) dopo un renumber sul main,
 * tiene quella mappata dal mirror e sposta i figli sull'altra prima di cancellare i residui.
 */
async function pruneDuplicateMirroredCategories(main?, test?, channelMap?, stats?) {
  const mirroredCatIds = new Set();
  for (const [mainId, testId] of channelMap.entries()) {
    const src = main.channels.cache.get(String(mainId));
    if (src?.type === ChannelType.GuildCategory) mirroredCatIds.add(String(testId));
  }
  const byCore = new Map();
  for (const ch of test.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildCategory) continue;
    const core = categoryCoreLabel(ch.name);
    if (!core) continue;
    if (!byCore.has(core)) byCore.set(core, []);
    byCore.get(core).push(ch);
  }
  let deleted = 0;
  for (const [, list] of byCore.entries()) {
    if (list.length < 2) continue;
    const mirrored = list.filter((ch?) => mirroredCatIds.has(String(ch.id)));
    if (!mirrored.length) continue; // categorie test-only: non toccare
    const keep =
      mirrored.find((ch?) => {
        const mainPair = [...channelMap.entries()].find(([, tid]) => String(tid) === String(ch.id));
        if (!mainPair) return false;
        const src = main.channels.cache.get(String(mainPair[0]));
        return src && String(src.name || "") === String(ch.name || "");
      }) ||
      mirrored[0] ||
      list.slice().sort((a?, b?) => b.rawPosition - a.rawPosition)[0];
    if (!keep) continue;
    for (const dup of list) {
      if (String(dup.id) === String(keep.id)) continue;
      /* Cancella sia residui non mappati sia vecchie copie ancora in remap stale. */
      try {
        const children = [...test.channels.cache.values()].filter(
          (c?) => String(c.parentId || "") === String(dup.id),
        );
        for (const child of children) {
          try {
            await child.setParent(keep.id, {
              lockPermissions: false,
              reason: "testGuildMirrorSync: move under kept category",
            });
            await sleep(160);
          } catch (moveErr) {
            stats.errors.push(`catDupMove:${child.name}:${moveErr.message || moveErr}`);
          }
        }
        const stillChildren = [...test.channels.cache.values()].filter(
          (c?) => String(c.parentId || "") === String(dup.id),
        );
        if (stillChildren.length) {
          stats.errors.push(`catDupDel:${dup.name}:still_has_${stillChildren.length}_children`);
          continue;
        }
        await dup.delete("testGuildMirrorSync: duplicate category after main renumber");
        deleted += 1;
        stats.channelsDeleted = (stats.channelsDeleted || 0) + 1;
        await sleep(220);
      } catch (e) {
        stats.errors.push(`catDupDel:${dup.name}:${e.message || e}`);
      }
    }
  }
  return { deleted };
}

function buildRoleMapForSync(main?, test?) {
  const roleMap = new Map();
  const live = buildLiveMirrorMaps(main, test);
  for (const [k, v] of live.roleMap) roleMap.set(String(k), String(v));
  try {
    const persisted = loadMaps()?.roleRemap || {};
    for (const [k, v] of Object.entries(persisted)) {
      if (k && v) roleMap.set(String(k), String(v));
    }
  } catch (_) {
    /* optional */
  }
  roleMap.set(String(main.id), String(test.id));
  return roleMap;
}

function computeMirroredRoleIds({ main, test, srcMember, destMember, roleMap, me }) {
  const targetRoleIds = [];
  for (const role of srcMember.roles.cache.values()) {
    if (role.id === main.id || role.managed) continue;
    const mapped = roleMap.get(role.id) || roleMap.get(String(role.id));
    if (!mapped || mapped === test.id) continue;
    const destRole = test.roles.cache.get(mapped);
    if (!destRole || destRole.managed) continue;
    if (!botCanReorderRole(me?.roles?.highest, destRole)) continue;
    targetRoleIds.push(mapped);
  }
  /* keep test-only unmanaged roles already on the member */
  const mappedDestIds = new Set([...roleMap.values()].map(String));
  for (const role of destMember.roles.cache.values()) {
    if (role.id === test.id || role.managed) continue;
    if (!mappedDestIds.has(String(role.id))) targetRoleIds.push(role.id);
  }
  return [...new Set(targetRoleIds.map(String))];
}

async function applyMirroredRolesToTestMember({
  main,
  test,
  srcMember,
  destMember,
  roleMap,
  me,
  reason = "testGuildMirrorSync: member roles",
}) {
  const unique = computeMirroredRoleIds({ main, test, srcMember, destMember, roleMap, me });
  const current = new Set([...destMember.roles.cache.keys()].filter((id?) => id !== test.id).map(String));
  const same = unique.length === current.size && unique.every((id?) => current.has(id));
  if (same) return { ok: true, changed: false, roles: unique.length };
  await destMember.roles.set(unique, reason);
  return { ok: true, changed: true, roles: unique.length };
}

async function syncMemberRoles(main?, test?, roleMap?, me?) {
  let synced = 0;
  let failed = 0;
  const both = [...main.members.cache.values()].filter((m?) => test.members.cache.has(m.id));
  for (const srcMember of both) {
    const destMember = test.members.cache.get(srcMember.id);
    if (!destMember) continue;
    try {
      const out = await applyMirroredRolesToTestMember({
        main,
        test,
        srcMember,
        destMember,
        roleMap,
        me,
        reason: "testGuildMirrorSync: member roles",
      });
      if (out.changed) {
        synced += 1;
        await sleep(120);
      }
    } catch {
      failed += 1;
    }
  }
  return { synced, failed, both: both.length };
}

/**
 * On test-guild join: copy roles from main immediately (name/remap match).
 */
async function syncTestMemberRolesFromMain(member?) {
  try {
    if (!member?.guild || !member?.id || member.user?.bot) {
      return { ok: false, reason: "bad_input" };
    }
    if (!isTestMirrorGuild(member.guild.id)) return { ok: false, reason: "not_test" };
    const mainId = getMainGuildId();
    const testId = getTestGuildId();
    if (!mainId || !testId) return { ok: false, reason: "missing_guild_ids" };

    const key = String(member.id);
    if (joinRoleSyncInFlight.has(key)) return { ok: false, reason: "in_flight" };
    joinRoleSyncInFlight.add(key);
    try {
      const client = member.client;
      const main = await client.guilds.fetch(mainId).catch(() => null);
      const test = member.guild;
      if (!main) return { ok: false, reason: "no_main" };

      const srcMember = await main.members.fetch(member.id).catch(() => null);
      if (!srcMember) return { ok: false, reason: "not_on_main", roles: 0 };

      await Promise.all([
        main.roles.fetch().catch(() => null),
        test.roles.fetch().catch(() => null),
      ]);
      const me = await test.members.fetchMe().catch(() => null);
      if (!me?.permissions?.has(PermissionsBitField.Flags.ManageRoles)) {
        return { ok: false, reason: "missing_manage_roles" };
      }

      const destMember =
        (await test.members.fetch(member.id).catch(() => null)) || member;
      const roleMap = buildRoleMapForSync(main, test);
      const out = await applyMirroredRolesToTestMember({
        main,
        test,
        srcMember,
        destMember,
        roleMap,
        me,
        reason: "testGuildMirrorSync: join from main",
      });
      return {
        ok: true,
        changed: Boolean(out.changed),
        roles: out.roles,
        mainRoles: srcMember.roles.cache.filter((r?) => r.id !== main.id && !r.managed).size,
      };
    } finally {
      joinRoleSyncInFlight.delete(key);
    }
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) };
  }
}

async function seedTestPartnershipConfig(guildId?) {
  try {
    const { buildMainPartnershipMongoSeed } = require("../../Partner/core/partnershipConfigResolver") as typeof import("../../Partner/core/partnershipConfigResolver");
    const { savePartnershipConfig } = require("../../Partner/core/tenantPartnershipSettings") as typeof import("../../Partner/core/tenantPartnershipSettings");
    const seed = buildMainPartnershipMongoSeed(guildId);
    const remapped = remapDeepConfigForTestGuild(guildId, seed);
    await savePartnershipConfig(guildId, remapped);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

function canBotDeleteTestRole(me?, role?) {
  if (!me || !role) return false;
  if (role.id === role.guild?.id || role.managed) return false;
  try {
    /* editable = ManageRoles + !managed + highest sopra il target (fonte di verità d.js) */
    if (typeof role.editable === "boolean") return role.editable;
    if (!me.permissions.has(PermissionsBitField.Flags.ManageRoles)) return false;
    return botCanReorderRole(me.roles?.highest, role);
  } catch {
    return false;
  }
}

/** Colori ruolo: sul test spesso manca ENHANCED_ROLE_COLORS → niente secondary/tertiary. */
function mirrorRoleColorsPayload(src?, guild?) {
  const features = guild?.features;
  const enhanced =
    (features && typeof features.has === "function" && features.has("ENHANCED_ROLE_COLORS")) ||
    (Array.isArray(features) && features.includes("ENHANCED_ROLE_COLORS"));
  const c = src?.colors;
  if (c && typeof c === "object") {
    const out: Record<string, any> = {};
    const p = Number(c.primaryColor ?? c.primary ?? c.primary_color ?? NaN);
    const s = Number(c.secondaryColor ?? c.secondary ?? c.secondary_color ?? NaN);
    const t = Number(c.tertiaryColor ?? c.tertiary ?? c.tertiary_color ?? NaN);
    if (Number.isFinite(p)) out.primaryColor = p;
    if (enhanced) {
      if (Number.isFinite(s)) out.secondaryColor = s;
      if (Number.isFinite(t)) out.tertiaryColor = t;
    }
    if (Object.keys(out).length) return out;
  }
  const n = Number(src?.color);
  return Number.isFinite(n) ? { primaryColor: n } : undefined;
}

function rolePrimaryColorOf(role?) {
  const c = role?.colors;
  const fromObj = Number(c?.primaryColor ?? c?.primary ?? c?.primary_color ?? NaN);
  if (Number.isFinite(fromObj)) return fromObj;
  const n = Number(role?.color);
  return Number.isFinite(n) ? n : 0;
}

function roleIconHashOf(role?) {
  return String(role?.icon || "").trim();
}

function roleUnicodeEmojiOf(role?) {
  return String(role?.unicodeEmoji || role?.unicode_emoji || "").trim();
}

async function fetchRoleIconBuffer(srcRole?) {
  const hash = roleIconHashOf(srcRole);
  const id = String(srcRole?.id || "").trim();
  if (!hash || !id) return null;
  const url = `https://cdn.discordapp.com/role-icons/${id}/${hash}.png?size=256`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (!buf.length || buf.length > 256_000) return null;
    return buf;
  } catch {
    return null;
  }
}

function guildHasFeature(guild?, feature?) {
  const features = guild?.features;
  const want = String(feature || "");
  if (!want) return false;
  if (features && typeof features.has === "function") return Boolean(features.has(want));
  return Array.isArray(features) && features.includes(want);
}

function stripBoostLockedRoleFields(patch?) {
  const soft: Record<string, any> = { ...(patch || {}) };
  delete soft.icon;
  delete soft.unicodeEmoji;
  if (soft.colors && (soft.colors.secondaryColor != null || soft.colors.tertiaryColor != null)) {
    soft.colors = { primaryColor: soft.colors.primaryColor };
  }
  return soft;
}

function isBoostOrFeatureRoleEditError(err?) {
  const msg = String(err?.message || err || "");
  const code = Number(err?.code ?? err?.rawError?.code ?? NaN);
  return (
    /boost|icon|FEATURE|ENHANCED|ROLE_ICONS|50035|67000|30016/i.test(msg) ||
    code === 50035 ||
    code === 30016 ||
    code === 670006
  );
}

async function syncMirroredRoleAppearance(src?, dest?, testGuild?) {
  if (!src || !dest) return { changed: false };
  const canRoleIcons = guildHasFeature(testGuild, "ROLE_ICONS");
  const patch: Record<string, any> = {};
  if (String(dest.name || "") !== String(src.name || "")) patch.name = String(src.name);
  if (Boolean(dest.hoist) !== Boolean(src.hoist)) patch.hoist = Boolean(src.hoist);
  if (Boolean(dest.mentionable) !== Boolean(src.mentionable)) patch.mentionable = Boolean(src.mentionable);

  const wantColor = rolePrimaryColorOf(src);
  const haveColor = rolePrimaryColorOf(dest);
  const wantSec = Number(src?.colors?.secondaryColor ?? src?.colors?.secondary ?? NaN);
  const haveSec = Number(dest?.colors?.secondaryColor ?? dest?.colors?.secondary ?? NaN);
  const colorMismatch =
    wantColor !== haveColor ||
    ((Number.isFinite(wantSec) || Number.isFinite(haveSec)) && (wantSec || 0) !== (haveSec || 0));
  if (colorMismatch) {
    patch.colors = mirrorRoleColorsPayload(src, testGuild) || { primaryColor: wantColor };
  }

  if (canRoleIcons) {
    const wantEmoji = roleUnicodeEmojiOf(src);
    const haveEmoji = roleUnicodeEmojiOf(dest);
    if (wantEmoji !== haveEmoji) {
      patch.unicodeEmoji = wantEmoji || null;
    }

    const wantIcon = roleIconHashOf(src);
    const haveIcon = roleIconHashOf(dest);
    if (wantIcon && wantIcon !== haveIcon) {
      const buf = await fetchRoleIconBuffer(src);
      if (buf) patch.icon = buf;
    } else if (!wantIcon && haveIcon) {
      patch.icon = null;
    }
  }

  if (!Object.keys(patch).length) return { changed: false };
  /* mirrorRealChange1: si conta come modificato solo se il ruolo è davvero diverso dopo la modifica
     (sul server test senza boost Discord ignora sfumature/icone → prima risultava "~36" a ogni giro) */
  const looks = (r?: any) =>
    JSON.stringify([
      String(r?.name || ""),
      Boolean(r?.hoist),
      Boolean(r?.mentionable),
      rolePrimaryColorOf(r),
      Number(r?.colors?.secondaryColor ?? r?.colors?.secondary ?? 0) || 0,
      roleUnicodeEmojiOf(r) || "",
      roleIconHashOf(r) || "",
    ]);
  const before = looks(dest);
  const reallyChanged = (after?: any) => (after && typeof after === "object" ? looks(after) !== before : true);
  if (typeof dest.edit !== "function") {
    /* rename-only fallback */
    if (patch.name) {
      await mirrorRenameRole(dest, patch.name, "testGuildMirrorSync: rename role like main");
      return { changed: true };
    }
    return { changed: false, error: "no_edit" };
  }
  try {
    const after = await dest.edit(patch, "testGuildMirrorSync: appearance like main");
    return { changed: reallyChanged(after) };
  } catch (e) {
    /* Test senza boost / ROLE_ICONS / ENHANCED: colori e flag sì, icon/emoji/gradient no. */
    if (!isBoostOrFeatureRoleEditError(e)) throw e;
    const soft = stripBoostLockedRoleFields(patch);
    if (!Object.keys(soft).length) return { changed: false, softSkip: true };
    const after = await dest.edit(soft, "testGuildMirrorSync: appearance like main (soft)");
    return { changed: reallyChanged(after), soft: true };
  }
}

function canBotDeleteTestChannel(me?) {
  try {
    return Boolean(me?.permissions?.has(PermissionsBitField.Flags.ManageChannels));
  } catch {
    return false;
  }
}

/**
 * Prune test roles/channels that were mirrored from main but no longer exist on main.
 * Never touches test-only entities (not present as remap destinations from a missing main id).
 */
async function pruneDeletedMainMirrors(main?, test?, me?, stats?) {
  const out = { rolesDeleted: 0, channelsDeleted: 0, errors: [] };
  const maps = loadMaps();
  const roleRemap = maps?.roleRemap || {};
  const channelRemap = maps?.channelRemap || {};
  const dropRoleMainIds = [];
  const dropChannelMainIds = [];
  let botMember = me;

  for (const [mainRoleId, testRoleId] of Object.entries(roleRemap)) {
    if (String(mainRoleId) === String(main.id)) continue;
    if (main.roles.cache.has(String(mainRoleId))) continue;
    const dest = test.roles.cache.get(String(testRoleId));
    if (!dest) {
      dropRoleMainIds.push(mainRoleId);
      continue;
    }
    if (!canBotDeleteTestRole(botMember, dest)) {
      /* Cache posizioni a volte stantia: riprova dopo fetch, poi tenta delete e leggi errore reale. */
      try {
        await test.roles.fetch(dest.id).catch(() => null);
        const fresh = await test.members.fetchMe().catch(() => null);
        if (fresh) botMember = fresh;
      } catch (_) {
        /* ignore */
      }
      if (!canBotDeleteTestRole(botMember, dest)) {
        try {
          await dest.delete("testGuildMirrorSync: deleted on main (force after hierarchy miss)");
          out.rolesDeleted += 1;
          dropRoleMainIds.push(mainRoleId);
          await sleep(180);
          continue;
        } catch (e) {
          out.errors.push(`roleKeep:${dest.name}:${e?.code || e?.message || "hierarchy"}`);
          continue;
        }
      }
    }
    try {
      await dest.delete("testGuildMirrorSync: deleted on main");
      out.rolesDeleted += 1;
      dropRoleMainIds.push(mainRoleId);
      await sleep(180);
    } catch (e) {
      out.errors.push(`roleDel:${dest.name}:${e.message || e}`);
    }
  }

  /* channels: children first, then categories */
  const channelEntries = Object.entries(channelRemap).filter(([mainChId]) => {
    return !main.channels.cache.has(String(mainChId));
  });
  const toDelete = [];
  for (const [mainChId, testChId] of channelEntries) {
    const dest = test.channels.cache.get(String(testChId));
    if (!dest) {
      dropChannelMainIds.push(mainChId);
      continue;
    }
    toDelete.push({ mainChId, dest });
  }
  toDelete.sort((a?, b?) => {
    const ac = a.dest.type === ChannelType.GuildCategory ? 1 : 0;
    const bc = b.dest.type === ChannelType.GuildCategory ? 1 : 0;
    return ac - bc;
  });
  if (toDelete.length && !canBotDeleteTestChannel(me)) {
    out.errors.push("channelDel:missing_manage_channels");
  } else {
    for (const { mainChId, dest } of toDelete) {
      try {
        await dest.delete("testGuildMirrorSync: deleted on main");
        out.channelsDeleted += 1;
        dropChannelMainIds.push(mainChId);
        await sleep(220);
      } catch (e) {
        out.errors.push(`chDel:${dest.name}:${e.message || e}`);
      }
    }
  }

  if (dropRoleMainIds.length || dropChannelMainIds.length) {
    removeMirrorRemapEntries({
      roleMainIds: dropRoleMainIds,
      channelMainIds: dropChannelMainIds,
    });
  }
  if (stats) {
    stats.rolesDeleted = (stats.rolesDeleted || 0) + out.rolesDeleted;
    stats.channelsDeleted = (stats.channelsDeleted || 0) + out.channelsDeleted;
    for (const err of out.errors) stats.errors.push(err);
  }
  return out;
}

/** Immediate: main role deleted → delete mirrored test role (name/remap). */
async function mirrorMainRoleDeleteToTest(client?, deletedRole?) {
  try {
    const mainId = getMainGuildId();
    const testId = getTestGuildId();
    if (!mainId || !testId || !deletedRole?.id) return { ok: false, reason: "bad_input" };
    if (String(deletedRole.guildId || deletedRole.guild?.id) !== String(mainId)) {
      return { ok: false, reason: "not_main" };
    }
    const test = await client.guilds.fetch(testId).catch(() => null);
    if (!test) return { ok: false, reason: "no_test" };
    await test.roles.fetch().catch(() => null);
    const me = await test.members.fetchMe().catch(() => null);

    const maps = loadMaps();
    let testRoleId = maps?.roleRemap?.[String(deletedRole.id)] || "";
    let dest = testRoleId ? test.roles.cache.get(String(testRoleId)) : null;
    if (!dest && deletedRole.name) {
      dest = [...test.roles.cache.values()].find(
        (r?) => r.id !== test.id && !r.managed && r.name === deletedRole.name,
      );
      if (dest) testRoleId = dest.id;
    }
    if (!dest) {
      removeMirrorRemapEntries({ roleMainIds: [deletedRole.id] });
      return { ok: true, deleted: false, reason: "no_mirror" };
    }
    if (!canBotDeleteTestRole(me, dest)) {
      return { ok: false, reason: "hierarchy", testRoleId: dest.id };
    }
    await dest.delete("testGuildMirrorSync: role deleted on main");
    removeMirrorRemapEntries({ roleMainIds: [deletedRole.id] });
    return { ok: true, deleted: true, testRoleId: dest.id, name: dest.name };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) };
  }
}

/** Immediate: main channel deleted → delete mirrored test channel (key/remap). */
async function mirrorMainChannelDeleteToTest(client?, deletedChannel?) {
  try {
    const mainId = getMainGuildId();
    const testId = getTestGuildId();
    if (!mainId || !testId || !deletedChannel?.id) return { ok: false, reason: "bad_input" };
    if (String(deletedChannel.guildId || deletedChannel.guild?.id) !== String(mainId)) {
      return { ok: false, reason: "not_main" };
    }
    const test = await client.guilds.fetch(testId).catch(() => null);
    if (!test) return { ok: false, reason: "no_test" };
    await test.channels.fetch().catch(() => null);
    const me = await test.members.fetchMe().catch(() => null);
    if (!canBotDeleteTestChannel(me)) return { ok: false, reason: "missing_manage_channels" };

    const maps = loadMaps();
    let testChId = maps?.channelRemap?.[String(deletedChannel.id)] || "";
    let dest = testChId ? test.channels.cache.get(String(testChId)) : null;
    if (!dest) {
      const key = channelKey(deletedChannel);
      dest = [...test.channels.cache.values()].find((ch?) => channelKey(ch) === key) || null;
      if (dest) testChId = dest.id;
    }
    if (!dest) {
      removeMirrorRemapEntries({ channelMainIds: [deletedChannel.id] });
      return { ok: true, deleted: false, reason: "no_mirror" };
    }
    await dest.delete("testGuildMirrorSync: channel deleted on main");
    removeMirrorRemapEntries({ channelMainIds: [deletedChannel.id] });
    return { ok: true, deleted: true, testChannelId: dest.id, name: dest.name };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) };
  }
}

async function runTestGuildMirrorSync(client?, opts: Record<string, any> = {}) {
  const mainId = getMainGuildId();
  const testId = getTestGuildId();
  if (!mainId || !testId) return { ok: false, reason: "missing_guild_ids" };
  if (mirrorInFlight && !opts.force) return { ok: false, reason: "in_flight" };
  mirrorInFlight = true;
  const stats = {
    rolesCreated: 0,
    rolesMatched: 0,
    rolesUpdated: 0,
    rolesDeleted: 0,
    channelsCreated: 0,
    channelsMatched: 0,
    channelsUpdated: 0,
    channelsDeleted: 0,
    errors: [],
  };
  try {
    const main = await client.guilds.fetch(mainId);
    const test = await client.guilds.fetch(testId);
    await Promise.all([
      main.roles.fetch(),
      test.roles.fetch(),
      main.channels.fetch(),
      test.channels.fetch(),
    ]);
    await main.members.fetch().catch(() => null);
    await test.members.fetch().catch(() => null);
    const me = await test.members.fetchMe();
    if (!me.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
      return { ok: false, reason: "missing_manage_roles" };
    }
    if (!me.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
      return { ok: false, reason: "missing_manage_channels" };
    }

    /* first drop mirrors of things already gone on main (test-only kept) */
    await pruneDeletedMainMirrors(main, test, me, stats);
    await Promise.all([test.roles.fetch().catch(() => null), test.channels.fetch().catch(() => null)]);

    const roleMap = new Map();
    roleMap.set(main.id, test.id);
    const persistedRoleRemap = loadMaps()?.roleRemap || {};
    const usedTestRoleIds = new Set();
    /* Code per nome: i separatori ripetuti sul main devono avere N copie sul test. */
    const testRoleQueues = buildRoleNameQueues(test.roles.cache.values(), {
      skipId: test.id,
      includeManaged: true,
    });
    const mainRoles = [...main.roles.cache.values()]
      .filter((r?) => r.id !== main.id)
      .sort((a?, b?) => rolePositionOf(a) - rolePositionOf(b) || String(a.id).localeCompare(String(b.id)));
    const mainRoleNames = new Set(mainRoles.filter((r?) => !r.managed).map((r?) => String(r.name || "")));

    function claimExistingTestRole(src?, { allowManaged = false } = {}) {
      const remapId = String(persistedRoleRemap[String(src.id)] || "").trim();
      if (remapId && !usedTestRoleIds.has(remapId)) {
        const remapped = test.roles.cache.get(remapId);
        if (remapped && (allowManaged || !remapped.managed) && remapped.id !== test.id) {
          usedTestRoleIds.add(String(remapped.id));
          removeRoleFromNameQueues(testRoleQueues, remapped);
          return remapped;
        }
      }
      const byName = takeNextNamedRole(testRoleQueues, src.name);
      if (byName && !usedTestRoleIds.has(String(byName.id))) {
        if (!allowManaged && byName.managed) return null;
        usedTestRoleIds.add(String(byName.id));
        return byName;
      }
      return null;
    }

    for (const src of mainRoles) {
      if (src.managed) {
        const hit = claimExistingTestRole(src, { allowManaged: true });
        if (hit) roleMap.set(src.id, hit.id);
        continue;
      }
      let dest = claimExistingTestRole(src);
      if (dest) {
        roleMap.set(src.id, dest.id);
        stats.rolesMatched += 1;
        try {
          const upd = await syncMirroredRoleAppearance(src, dest, test);
          if (upd?.changed) {
            stats.rolesUpdated = (stats.rolesUpdated || 0) + 1;
            await sleep(140);
          }
        } catch (e) {
          stats.errors.push(`roleUpdate:${src.name}:${e.message || e}`);
        }
        continue;
      }
      try {
        const createOpts: Record<string, any> = {
          name: src.name,
          colors: mirrorRoleColorsPayload(src, test),
          hoist: src.hoist,
          mentionable: src.mentionable,
          permissions: src.permissions,
          reason: "testGuildMirrorSync: create role",
        };
        if (guildHasFeature(test, "ROLE_ICONS")) {
          const ue = roleUnicodeEmojiOf(src);
          if (ue) createOpts.unicodeEmoji = ue;
          const iconBuf = roleIconHashOf(src) ? await fetchRoleIconBuffer(src) : null;
          if (iconBuf) createOpts.icon = iconBuf;
        }
        try {
          dest = await test.roles.create(createOpts);
        } catch (e1) {
          /* Fallback: boost / ENHANCED / ROLE_ICONS mancanti sul test. */
          if (!isBoostOrFeatureRoleEditError(e1)) throw e1;
            const solid = mirrorRoleColorsPayload(
              { color: src.color, colors: { primaryColor: src.colors?.primaryColor ?? src.colors?.primary ?? src.color } },
              { features: [] },
            );
          const softCreate = stripBoostLockedRoleFields({ ...createOpts, colors: solid });
          dest = await test.roles.create(softCreate);
          }
        usedTestRoleIds.add(String(dest.id));
        roleMap.set(src.id, dest.id);
        stats.rolesCreated += 1;
        await sleep(220);
      } catch (e) {
        stats.errors.push(`role:${src.name}:${e.message || e}`);
      }
    }

    /* Tolgo tutto ciò che non esiste (più) sul main: rename orfani + commemorativi/test residui. */
    const mappedTestIds = new Set([...roleMap.values()].map(String));
    for (const role of [...test.roles.cache.values()]) {
      if (!role || role.id === test.id || role.managed) continue;
      if (mappedTestIds.has(String(role.id))) continue;
      if (mainRoleNames.has(String(role.name || ""))) continue;
      if (!canBotDeleteTestRole(me, role)) continue;
      try {
        await role.delete("testGuildMirrorSync: role not on main");
        stats.rolesDeleted = (stats.rolesDeleted || 0) + 1;
        await sleep(160);
      } catch (e) {
        stats.errors.push(`roleStaleDel:${role.name}:${e.message || e}`);
      }
    }

    const channelMap = new Map();
    const persistedChannelRemap = loadMaps()?.channelRemap || {};
    const testByKey = new Map();
    const usedTestChannelIds = new Set();
    for (const ch of test.channels.cache.values()) {
      const key = channelKey(ch);
      if (!testByKey.has(key)) testByKey.set(key, ch);
    }

    function claimTestChannel(candidate?) {
      if (!candidate) return null;
      const id = String(candidate.id || "");
      if (!id || usedTestChannelIds.has(id)) return null;
      usedTestChannelIds.add(id);
      return candidate;
    }

    function resolveExistingTestChannel(src?) {
      const srcType = Number(src?.type);
      const usable = (ch?) =>
        ch &&
        Number(ch.type) === srcType &&
        (typeof ch.setName === "function" || typeof ch.edit === "function" || Boolean(ch.id));
      const remapId = String(persistedChannelRemap[String(src.id)] || "").trim();
      if (remapId) {
        const remapped = test.channels.cache.get(remapId);
        /* Remap stale / DirectoryChannel senza setName: non riusare tipi diversi. */
        if (usable(remapped)) {
          const hit = claimTestChannel(remapped);
          if (hit) return hit;
        }
      }
      const key = channelKey(src);
      /* Preferisci nome uguale al main (dopo renumber), altrimenti prima key libera. */
      const candidates = [...test.channels.cache.values()].filter(
        (ch?) =>
          usable(ch) && channelKey(ch) === key && !usedTestChannelIds.has(String(ch.id)),
      );
      const exact = candidates.find((ch?) => String(ch.name || "") === String(src.name || ""));
      if (exact) return claimTestChannel(exact);
      if (candidates.length) return claimTestChannel(candidates[0]);
      const keyed = testByKey.get(key);
      return usable(keyed) ? claimTestChannel(keyed) : null;
    }

    const mainChannels = [...main.channels.cache.values()].sort((a?, b?) => {
      const ap = a.type === ChannelType.GuildCategory ? 0 : 1;
      const bp = b.type === ChannelType.GuildCategory ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return a.rawPosition - b.rawPosition;
    });

    for (const src of mainChannels.filter((c?) => c.type === ChannelType.GuildCategory)) {
      let dest = resolveExistingTestChannel(src);
      if (dest) {
        channelMap.set(src.id, dest.id);
        stats.channelsMatched += 1;
        await syncMirroredCategoryFields(src, dest, roleMap, test, stats);
        testByKey.set(channelKey(dest), dest);
        continue;
      }
      try {
        dest = await test.channels.create({
          name: src.name,
          type: ChannelType.GuildCategory,
          permissionOverwrites: mapOverwrites(src.permissionOverwrites, roleMap, test),
          reason: "testGuildMirrorSync: create category",
          position: src.rawPosition,
        });
        usedTestChannelIds.add(String(dest.id));
        testByKey.set(channelKey(dest), dest);
        channelMap.set(src.id, dest.id);
        stats.channelsCreated += 1;
        await sleep(320);
      } catch (e) {
        stats.errors.push(`cat:${src.name}:${e.message || e}`);
      }
    }

    const allowed = new Set([
      ChannelType.GuildText,
      ChannelType.GuildVoice,
      ChannelType.GuildAnnouncement,
      ChannelType.GuildStageVoice,
      ChannelType.GuildForum,
      ChannelType.GuildMedia,
    ]);
    for (const src of mainChannels.filter((c?) => allowed.has(c.type))) {
      let dest = resolveExistingTestChannel(src);
      if (dest) {
        channelMap.set(src.id, dest.id);
        stats.channelsMatched += 1;
        try {
          if (String(dest.name || "") !== String(src.name || "")) {
            await mirrorRenameChannel(test, dest, src.name, "testGuildMirrorSync: rename channel like main");
            stats.channelsUpdated = (stats.channelsUpdated || 0) + 1;
            await sleep(120);
          }
          const wantParent = src.parentId ? channelMap.get(src.parentId) || null : null;
          if (String(dest.parentId || "") !== String(wantParent || "")) {
            await mirrorSetParent(test, dest, wantParent, "testGuildMirrorSync: parent like main");
            await sleep(120);
          }
        } catch (e) {
          stats.errors.push(`chUpdate:${src.name}:${e.message || e}`);
        }
        continue;
      }
      try {
        const parentId = src.parentId ? channelMap.get(src.parentId) || null : null;
        const createOpts: Record<string, any> = {
          name: src.name,
          type: src.type,
          topic: src.topic || undefined,
          nsfw: Boolean(src.nsfw),
          rateLimitPerUser: src.rateLimitPerUser || 0,
          parent: parentId || undefined,
          permissionOverwrites: mapOverwrites(src.permissionOverwrites, roleMap, test),
          reason: "testGuildMirrorSync: create channel",
          position: src.rawPosition,
        };
        if (src.type === ChannelType.GuildVoice || src.type === ChannelType.GuildStageVoice) {
          createOpts.bitrate = src.bitrate || undefined;
          createOpts.rtcRegion = src.rtcRegion || undefined;
          if (src.type === ChannelType.GuildVoice) {
            const ul = Math.min(99, Math.max(0, Number(src.userLimit || 0) || 0));
            if (ul > 0) createOpts.userLimit = ul;
          }
        }
        dest = await test.channels.create(createOpts);
        usedTestChannelIds.add(String(dest.id));
        testByKey.set(channelKey(dest), dest);
        channelMap.set(src.id, dest.id);
        stats.channelsCreated += 1;
        await sleep(380);
      } catch (e) {
        stats.errors.push(`ch:${src.name}:${e.message || e}`);
      }
    }

    await test.roles.fetch();
    await test.channels.fetch();
    try {
      await pruneDuplicateMirroredCategories(main, test, channelMap, stats);
      await test.channels.fetch().catch(() => null);
    } catch (e) {
      stats.errors.push(`catPrune:${e.message || e}`);
    }
    const live = buildLiveMirrorMaps(main, test);
    for (const [k, v] of live.roleMap) roleMap.set(k, v);
    for (const [k, v] of live.channelMap) channelMap.set(k, v);

    let order: Record<string, any> = { moved: 0 };
    let channelOrder: Record<string, any> = { moved: 0 };
    try {
      order = await reorderTestRolesLikeMain(main, test, me, roleMap, client);
      if (order?.error) stats.errors.push(`order:${order.error}`);
    } catch (e) {
      stats.errors.push(`order:${e.message || e}`);
    }
    try {
      channelOrder = await reorderTestChannelsLikeMain(main, test, channelMap, client);
      if (channelOrder?.error) stats.errors.push(`chOrder:${channelOrder.error}`);
    } catch (e) {
      stats.errors.push(`chOrder:${e.message || e}`);
    }

    const members = await syncMemberRoles(main, test, roleMap, me);
    const persisted = persistTestMirrorMaps({
      roleMap,
      channelMap,
      meta: { source: "testGuildMirrorSync", stats },
    });
    const seed = await seedTestPartnershipConfig(testId);

    return {
      ok: true,
      stats,
      order,
      channelOrder,
      members,
      roleMapSize: roleMap.size,
      channelMapSize: channelMap.size,
      remapAt: persisted.at,
      partnershipSeed: seed,
    };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err), stats };
  } finally {
    mirrorInFlight = false;
  }
}

function startTestGuildMirrorSyncLoop(client?, intervalMs = DEFAULT_INTERVAL_MS) {
  if (!shouldStartExternalWorkerLoop("COMMUNITY_POLL")) return null;
  if (mirrorTimer) return mirrorTimer;
  const ms = Math.max(30 * 60 * 1000, Number(intervalMs) || DEFAULT_INTERVAL_MS);
  const tick = () => {
    void runTestGuildMirrorSync(client).then((out?) => {
      if (out?.ok) {
        const rC = Number(out.stats?.rolesCreated || 0);
        const rU = Number(out.stats?.rolesUpdated || 0);
        const rD = Number(out.stats?.rolesDeleted || 0);
        const cC = Number(out.stats?.channelsCreated || 0);
        const cU = Number(out.stats?.channelsUpdated || 0);
        const cD = Number(out.stats?.channelsDeleted || 0);
        const members = Number(out.members?.synced || 0);
        const errN = Array.isArray(out.stats?.errors) ? out.stats.errors.length : 0;
        const movedCh = Number(out.channelOrder?.moved || 0);
        const movedRoles = Number(out.order?.moved || 0);
        const matched = Number(out.stats?.channelsMatched || 0);
        const changed = Boolean(rC || rU || rD || cC || cU || cD || members || movedCh || movedRoles);
        if (changed || errN || String(process.env.BOOT_VERBOSE || "").trim() === "1") {
          const roleEdit = Number(out.order?.editable || 0);
          const botPos = out.order?.botPos != null ? ` botPos=${out.order.botPos}` : "";
          const mir = out.order?.mirrored != null ? ` mir=${out.order.mirrored}/${out.order.extras || 0}` : "";
          global.logger?.info?.(
            `[TEST MIRROR] sync +r${rC}/~${rU}/-${rD} +c${cC}/~${cU}/-${cD} match=${matched} map=${out.channelMapSize || 0} members=${members} rolePos=${movedRoles}/${roleEdit}${botPos}${mir} chPos=${movedCh} err=${errN}`,
          );
        }
        if (errN) {
          global.logger?.warn?.(
            `[TEST MIRROR] sync errors: ${(out.stats.errors || []).slice(0, 8).join(" | ")}`,
          );
        }
      } else if (out?.reason && out.reason !== "in_flight") {
        global.logger?.warn?.(`[TEST MIRROR] sync skip/fail: ${out.reason}`);
      }
    });
  };
  /* Community-poll worker: sync subito; altrimenti delay soft dopo ready. */
  const firstDelayMs = shouldStartExternalWorkerLoop("COMMUNITY_POLL") ? 8_000 : 90_000;
  setTimeout(tick, firstDelayMs);
  mirrorTimer = setInterval(tick, ms);
  if (typeof mirrorTimer.unref === "function") mirrorTimer.unref();
  return mirrorTimer;
}

export = {
  startTestGuildMirrorSyncLoop,
  runTestGuildMirrorSync,
  syncTestMemberRolesFromMain,
  mirrorMainRoleDeleteToTest,
  mirrorMainChannelDeleteToTest,
};
