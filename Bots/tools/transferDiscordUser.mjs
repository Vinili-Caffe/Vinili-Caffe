#!/usr/bin/env node
/**
 * Trasferisce TUTTI i dati Mongo (e log Hogwarts JSONL) da OLD → NEW.
 *
 * Uso sulla VPS:
 *   node tools/transferDiscordUser.mjs --from=OLD --to=NEW            # dry-run
 *   node tools/transferDiscordUser.mjs --from=OLD --to=NEW --apply    # scrive
 *
 * Env: MONGODB_URI (default mongodb://127.0.0.1:27017/test)
 */
import { MongoClient, ObjectId } from "mongodb";
import fs from "fs";
import path from "path";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = String(a).match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
  }),
);

const FROM = String(args.from || "").trim();
const TO = String(args.to || "").trim();
const APPLY = Boolean(args.apply);
const MONGO = String(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/test").trim();

if (!/^\d{16,22}$/.test(FROM) || !/^\d{16,22}$/.test(TO) || FROM === TO) {
  console.error("Serve --from=<snowflake> --to=<snowflake> diversi");
  process.exit(1);
}

const report = { mode: APPLY ? "APPLY" : "DRY_RUN", from: FROM, to: TO, steps: [], warnings: [] };

function logStep(name, detail) {
  report.steps.push({ name, ...detail });
  console.log(`[${APPLY ? "APPLY" : "DRY"}] ${name}:`, JSON.stringify(detail));
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function isPlainObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof ObjectId);
}

/** Somma numeri / unisci mappe / preferisci non-vuoto da source quando target è vuoto. */
function deepMergePreferSum(target, source) {
  if (source == null) return target;
  if (target == null) return structuredClone(source);
  if (typeof target === "number" && typeof source === "number") return target + source;
  if (Array.isArray(target) && Array.isArray(source)) {
    const out = [...target];
    for (const item of source) {
      const key = JSON.stringify(item);
      if (!out.some((x) => JSON.stringify(x) === key)) out.push(item);
    }
    return out;
  }
  if (isPlainObject(target) && isPlainObject(source)) {
    const out = { ...target };
    for (const [k, sv] of Object.entries(source)) {
      if (!(k in out) || out[k] == null || out[k] === "") out[k] = sv;
      else out[k] = deepMergePreferSum(out[k], sv);
    }
    return out;
  }
  if (target === "" || target == null) return source;
  return target;
}

function rewriteIdInString(v) {
  if (typeof v !== "string") return v;
  return v === FROM ? TO : v;
}

function rewriteDeepIds(value, pathHint = "") {
  if (value == null) return value;
  if (typeof value === "string") return rewriteIdInString(value);
  if (Array.isArray(value)) return value.map((x, i) => rewriteDeepIds(x, `${pathHint}[${i}]`));
  if (value instanceof Date || value instanceof ObjectId) return value;
  if (!isPlainObject(value)) return value;

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const newKey = k === FROM ? TO : k;
    // Se la chiave era l'userId (mappe nested), merge eventuali collisioni
    if (newKey !== k && newKey in out) {
      out[newKey] = deepMergePreferSum(out[newKey], rewriteDeepIds(v, `${pathHint}.${k}`));
    } else {
      out[newKey] = rewriteDeepIds(v, `${pathHint}.${k}`);
    }
  }
  return out;
}

async function renameMapKey(col, filter, mapPath, fromKey, toKey) {
  const docs = await col.find(filter).toArray();
  let moved = 0;
  let merged = 0;
  for (const doc of docs) {
    const parts = mapPath.split(".");
    let node = doc;
    for (const p of parts) {
      if (!node || typeof node !== "object") {
        node = null;
        break;
      }
      node = node[p];
    }
    if (!node || typeof node !== "object" || !(fromKey in node)) continue;
    const fromVal = node[fromKey];
    if (toKey in node) {
      node[toKey] = deepMergePreferSum(node[toKey], fromVal);
      delete node[fromKey];
      merged += 1;
    } else {
      node[toKey] = fromVal;
      delete node[fromKey];
      moved += 1;
    }
    if (APPLY) {
      await col.replaceOne({ _id: doc._id }, doc);
    }
  }
  return { scanned: docs.length, moved, merged };
}

async function updateManySafe(col, filter, update, label) {
  const matched = await col.countDocuments(filter);
  if (!matched) {
    logStep(label, { matched: 0 });
    return 0;
  }
  if (!APPLY) {
    logStep(label, { matched, wouldUpdate: matched });
    return matched;
  }
  const res = await col.updateMany(filter, update);
  logStep(label, { matched, modified: res.modifiedCount });
  return res.modifiedCount;
}

async function rewriteArrayMembership(col, arrayField, label) {
  const filter = { [arrayField]: FROM };
  const matched = await col.countDocuments(filter);
  if (!matched) {
    logStep(label, { matched: 0 });
    return 0;
  }
  if (!APPLY) {
    logStep(label, { matched, wouldRewrite: matched });
    return matched;
  }
  const docs = await col.find(filter).toArray();
  let modified = 0;
  for (const doc of docs) {
    const arr = Array.isArray(doc[arrayField]) ? doc[arrayField] : null;
    if (!arr) continue;
    const next = [...new Set(arr.map((x) => (String(x) === FROM ? TO : x)))];
    await col.updateOne({ _id: doc._id }, { $set: { [arrayField]: next } });
    modified += 1;
  }
  logStep(label, { matched, modified });
  return modified;
}

async function transferOwnedDocs(col, field, label, { uniqueKeys = null } = {}) {
  const filter = { [field]: FROM };
  const docs = await col.find(filter).toArray();
  if (!docs.length) {
    logStep(label, { found: 0 });
    return { found: 0, renamed: 0, merged: 0, deleted: 0 };
  }

  let renamed = 0;
  let merged = 0;
  let deleted = 0;

  for (const doc of docs) {
    if (!uniqueKeys) {
      if (APPLY) await col.updateOne({ _id: doc._id }, { $set: { [field]: TO } });
      renamed += 1;
      continue;
    }

    const conflictFilter = { [field]: TO };
    for (const k of uniqueKeys) {
      if (doc[k] !== undefined) conflictFilter[k] = doc[k];
    }
    const conflict = await col.findOne({ ...conflictFilter, _id: { $ne: doc._id } });
    if (!conflict) {
      if (APPLY) await col.updateOne({ _id: doc._id }, { $set: { [field]: TO } });
      renamed += 1;
      continue;
    }

    // Merge: unisci payload nel doc target, cancella source
    const mergedDoc = deepMergePreferSum(conflict, { ...doc, _id: conflict._id, [field]: TO });
    delete mergedDoc._id;
    if (APPLY) {
      await col.replaceOne({ _id: conflict._id }, { ...mergedDoc, _id: conflict._id });
      await col.deleteOne({ _id: doc._id });
    }
    merged += 1;
    deleted += 1;
  }

  logStep(label, { found: docs.length, renamed, merged, deleted });
  return { found: docs.length, renamed, merged, deleted };
}

async function mergeActivityProfiles(db) {
  const col = db.collection("activityuserprofiles");
  const fromDocs = await col.find({ userId: FROM }).toArray();
  let renamed = 0;
  let merged = 0;
  let deleted = 0;

  for (const src of fromDocs) {
    const dst = await col.findOne({ guildId: src.guildId, userId: TO });
    if (!dst) {
      if (APPLY) await col.updateOne({ _id: src._id }, { $set: { userId: TO } });
      renamed += 1;
      continue;
    }

    const mergedProfile = deepMergePreferSum(dst, { ...src, _id: dst._id, userId: TO, guildId: src.guildId });
    // Livello: tieni il max; EXP totale: somma (poi clamp al livello più alto se inconsistente)
    const srcExp = num(src?.profile?.totals?.exp?.totalExp);
    const dstExp = num(dst?.profile?.totals?.exp?.totalExp);
    const srcLv = num(src?.profile?.totals?.exp?.level);
    const dstLv = num(dst?.profile?.totals?.exp?.level);
    if (!mergedProfile.profile) mergedProfile.profile = {};
    if (!mergedProfile.profile.totals) mergedProfile.profile.totals = {};
    if (!mergedProfile.profile.totals.exp) mergedProfile.profile.totals.exp = {};
    mergedProfile.profile.totals.exp.totalExp = srcExp + dstExp;
    mergedProfile.profile.totals.exp.level = Math.max(srcLv, dstLv);
    mergedProfile.profile.totals.exp.weeklyExp =
      num(src?.profile?.totals?.exp?.weeklyExp) + num(dst?.profile?.totals?.exp?.weeklyExp);

    if (APPLY) {
      const { _id, ...rest } = mergedProfile;
      await col.replaceOne({ _id: dst._id }, { ...rest, _id: dst._id, userId: TO, guildId: src.guildId });
      await col.deleteOne({ _id: src._id });
    }
    merged += 1;
    deleted += 1;
  }

  logStep("activityuserprofiles", { found: fromDocs.length, renamed, merged, deleted });
}

async function rewriteSiteDocuments(db) {
  const col = db.collection("sitedocuments");

  // Tipi con unique stretta su userId (+ eventuali chiavi)
  const uniqueByType = {
    site_age_attestation: ["docType"],
    xmas_tree_ornament: ["docType", "guildId"],
    in_app_notification: ["docType", "userId"], // aggregate
    music_quiz_score: ["docType", "guildId", "dedupeKey"],
    board_review: ["docType", "listingId", "userId"],
    board_vote: ["docType", "listingId", "userId"],
    board_bump: ["docType", "listingId", "userId"],
    board_watch: ["docType", "listingId", "userId"],
    review: ["docType", "guildId", "reviewKind", "staffUserId"],
    role_request_cooldown: null, // requesterId path sotto
  };

  // Owner userId
  const owned = await col.find({ userId: FROM }).toArray();
  let renamed = 0;
  let merged = 0;
  let deleted = 0;

  for (const doc of owned) {
    const docType = String(doc.docType || "");
    const conflictFilter = { userId: TO, docType };
    if (doc.guildId != null && doc.guildId !== "") conflictFilter.guildId = doc.guildId;
    if (doc.dedupeKey) conflictFilter.dedupeKey = doc.dedupeKey;
    if (doc.listingId) conflictFilter.listingId = doc.listingId;
    if (doc.boardListingId) conflictFilter.boardListingId = doc.boardListingId;
    if (doc.reviewKind) conflictFilter.reviewKind = doc.reviewKind;
    if (doc.staffUserId) conflictFilter.staffUserId = doc.staffUserId;
    if (doc.boardSlug) conflictFilter.boardSlug = doc.boardSlug;
    if (doc.payload?.difficulty != null) conflictFilter["payload.difficulty"] = doc.payload.difficulty;
    if (doc.payload?.mode != null) conflictFilter["payload.mode"] = doc.payload.mode;

    // Tipi con unique index / chiavi naturali: controlla conflitto prima del rename
    const needsConflictCheck =
      Boolean(uniqueByType[docType]) ||
      Boolean(doc.dedupeKey) ||
      Boolean(doc.listingId) ||
      Boolean(doc.boardListingId) ||
      ["board_review", "board_vote", "board_bump", "board_watch", "board_report", "review", "xmas_tree_ornament", "site_age_attestation", "music_quiz_score", "in_app_notification"].includes(
        docType,
      );

    let conflict = null;
    if (needsConflictCheck) {
      conflict = await col.findOne({ ...conflictFilter, _id: { $ne: doc._id } });
    }

    const mergeIntoConflict = async (conflictDoc) => {
      if (docType === "music_quiz_score") {
        const a = num(doc?.payload?.score);
        const b = num(conflictDoc?.payload?.score);
        const keep = a >= b ? doc : conflictDoc;
        const drop = a >= b ? conflictDoc : doc;
        if (APPLY) {
          await col.updateOne({ _id: keep._id }, { $set: { userId: TO, payload: keep.payload } });
          if (String(drop._id) !== String(keep._id)) await col.deleteOne({ _id: drop._id });
        }
        return;
      }
      const mergedDoc = deepMergePreferSum(conflictDoc, { ...doc, _id: conflictDoc._id, userId: TO });
      if (APPLY) {
        const { _id, ...rest } = mergedDoc;
        await col.replaceOne({ _id: conflictDoc._id }, { ...rest, _id: conflictDoc._id, userId: TO });
        await col.deleteOne({ _id: doc._id });
      }
    };

    if (!conflict) {
      try {
        if (APPLY) await col.updateOne({ _id: doc._id }, { $set: { userId: TO } });
        renamed += 1;
      } catch (err) {
        if (err?.code !== 11000) throw err;
        // Unique index non previsto: trova il conflitto e merge
        const keyValue = err.keyValue || conflictFilter;
        const again = await col.findOne({ ...keyValue, _id: { $ne: doc._id } });
        if (!again) throw err;
        await mergeIntoConflict(again);
        merged += 1;
        deleted += 1;
      }
      continue;
    }

    await mergeIntoConflict(conflict);
    merged += 1;
    deleted += 1;
  }
  logStep("sitedocuments.userId", { found: owned.length, renamed, merged, deleted });

  await updateManySafe(col, { requesterId: FROM }, { $set: { requesterId: TO } }, "sitedocuments.requesterId");
  await updateManySafe(col, { ownerId: FROM }, { $set: { ownerId: TO } }, "sitedocuments.ownerId");
  await updateManySafe(col, { staffUserId: FROM }, { $set: { staffUserId: TO } }, "sitedocuments.staffUserId");
  await updateManySafe(
    col,
    { "rawOrder.lostLastUser": FROM },
    { $set: { "rawOrder.lostLastUser": TO } },
    "sitedocuments.counting.lostLastUser",
  );
  await updateManySafe(
    col,
    { "boardTransfer.fromUserId": FROM },
    { $set: { "boardTransfer.fromUserId": TO } },
    "sitedocuments.boardTransfer.from",
  );
  await updateManySafe(
    col,
    { "boardTransfer.toUserId": FROM },
    { $set: { "boardTransfer.toUserId": TO } },
    "sitedocuments.boardTransfer.to",
  );

  // Array memberships in comments / votes
  const arrayFields = ["upvoterUserIds", "downvoterUserIds", "likedUserIds"];
  for (const field of arrayFields) {
    const docs = await col.find({ [field]: FROM }).toArray();
    if (!docs.length) {
      logStep(`sitedocuments.${field}`, { matched: 0 });
      continue;
    }
    if (!APPLY) {
      logStep(`sitedocuments.${field}`, { matched: docs.length });
      continue;
    }
    let modified = 0;
    for (const doc of docs) {
      const arr = Array.isArray(doc[field]) ? doc[field] : [];
      const next = [...new Set(arr.map((x) => (String(x) === FROM ? TO : String(x))))];
      await col.updateOne({ _id: doc._id }, { $set: { [field]: next } });
      modified += 1;
    }
    logStep(`sitedocuments.${field}`, { matched: docs.length, modified });
  }

  // comments[].userId
  const withComments = await col.find({ "comments.userId": FROM }).toArray();
  if (!APPLY) {
    logStep("sitedocuments.comments.userId", { matched: withComments.length });
  } else {
    let modified = 0;
    for (const doc of withComments) {
      const comments = Array.isArray(doc.comments) ? doc.comments : [];
      let changed = false;
      for (const c of comments) {
        if (String(c?.userId || "") === FROM) {
          c.userId = TO;
          changed = true;
        }
      }
      if (changed) {
        await col.updateOne({ _id: doc._id }, { $set: { comments } });
        modified += 1;
      }
    }
    logStep("sitedocuments.comments.userId", { matched: withComments.length, modified });
  }
}

async function rewriteGuildFeatureBuckets(db) {
  const col = db.collection("guildfeaturebuckets");
  const buckets = await col.find({}).toArray();
  let touched = 0;
  for (const bucket of buckets) {
    let changed = false;
    const rewriteArr = (arr) => {
      if (!Array.isArray(arr)) return arr;
      return [...new Set(arr.map((x) => (String(x) === FROM ? TO : x)))];
    };

    for (const t of Array.isArray(bucket.tickets) ? bucket.tickets : []) {
      for (const f of ["userId", "claimedBy", "closedBy", "closeRequestedBy", "ratingBy", "ratedStafferId"]) {
        if (String(t?.[f] || "") === FROM) {
          t[f] = TO;
          changed = true;
        }
      }
      if (Array.isArray(t.addedUsers)) {
        for (const u of t.addedUsers) {
          if (String(u?.id || "") === FROM) {
            u.id = TO;
            changed = true;
          }
        }
      }
    }

    for (const g of Array.isArray(bucket.giveaways) ? bucket.giveaways : []) {
      if (String(g?.hostId || "") === FROM) {
        g.hostId = TO;
        changed = true;
      }
      const before = JSON.stringify(g.participants);
      g.participants = rewriteArr(g.participants);
      g.winnerIds = rewriteArr(g.winnerIds);
      if (JSON.stringify(g.participants) !== before || true) {
        if (Array.isArray(g.participants) && g.participants.includes(TO) && before.includes(FROM)) changed = true;
      }
    }

    for (const s of Array.isArray(bucket.suggestions) ? bucket.suggestions : []) {
      if (String(s?.AuthorID || s?.authorId || "") === FROM) {
        if (s.AuthorID != null) s.AuthorID = TO;
        if (s.authorId != null) s.authorId = TO;
        changed = true;
      }
      const upBefore = JSON.stringify(s.Upmembers);
      const downBefore = JSON.stringify(s.Downmembers);
      s.Upmembers = rewriteArr(s.Upmembers);
      s.Downmembers = rewriteArr(s.Downmembers);
      if (JSON.stringify(s.Upmembers) !== upBefore || JSON.stringify(s.Downmembers) !== downBefore) changed = true;
    }

    if (!changed) continue;
    touched += 1;
    if (APPLY) await col.replaceOne({ _id: bucket._id }, bucket);
  }
  logStep("guildfeaturebuckets", { buckets: buckets.length, touched });
}

async function rewriteCompactUserMaps(db) {
  for (const name of ["activitydailycompacts", "activityhourlycompacts"]) {
    const exists = await db.listCollections({ name }).hasNext();
    if (!exists) {
      logStep(name, { exists: false });
      continue;
    }
    const col = db.collection(name);
    const res = await renameMapKey(col, { [`users.${FROM}`]: { $exists: true } }, "users", FROM, TO);
    logStep(name, res);
  }

  const hourlyName = "activityguildhourlys";
  if (await db.listCollections({ name: hourlyName }).hasNext()) {
    const col = db.collection(hourlyName);
    const docs = await col.find({}).toArray();
    let touched = 0;
    for (const doc of docs) {
      if (!doc.hours || typeof doc.hours !== "object") continue;
      let changed = false;
      for (const hour of Object.values(doc.hours)) {
        if (!hour?.users || typeof hour.users !== "object") continue;
        if (!(FROM in hour.users)) continue;
        if (TO in hour.users) {
          hour.users[TO] = deepMergePreferSum(hour.users[TO], hour.users[FROM]);
          delete hour.users[FROM];
        } else {
          hour.users[TO] = hour.users[FROM];
          delete hour.users[FROM];
        }
        changed = true;
      }
      if (changed) {
        touched += 1;
        if (APPLY) await col.replaceOne({ _id: doc._id }, doc);
      }
    }
    logStep(hourlyName, { scanned: docs.length, touched });
  }
}

async function rewriteContests(db) {
  const name = "sitecontests";
  if (!(await db.listCollections({ name }).hasNext())) return;
  const col = db.collection(name);
  const docs = await col.find({}).toArray();
  let touched = 0;
  for (const doc of docs) {
    let changed = false;
    for (const sub of Array.isArray(doc.submissions) ? doc.submissions : []) {
      if (String(sub?.userId || "") === FROM) {
        sub.userId = TO;
        changed = true;
      }
    }
    if (doc.votes && typeof doc.votes === "object" && FROM in doc.votes) {
      if (TO in doc.votes) {
        // tieni entrambi? un voto per user — preferisci NEW se già votato, altrimenti sposta
        delete doc.votes[FROM];
      } else {
        doc.votes[TO] = doc.votes[FROM];
        delete doc.votes[FROM];
      }
      changed = true;
    }
    if (changed) {
      touched += 1;
      if (APPLY) await col.replaceOne({ _id: doc._id }, doc);
    }
  }
  logStep("sitecontests", { scanned: docs.length, touched });
}

async function rewriteTickets(db) {
  for (const [name, fields] of [
    ["sitewebtickets", ["userId", "claimedBy", "closedBy", "closeRequestedBy", "ratingBy", "ratedStafferId"]],
    ["sitewebticketmessages", ["authorId"]],
  ]) {
    if (!(await db.listCollections({ name }).hasNext())) continue;
    const col = db.collection(name);
    for (const f of fields) {
      await updateManySafe(col, { [f]: FROM }, { $set: { [f]: TO } }, `${name}.${f}`);
    }
  }

  if (await db.listCollections({ name: "sitewebtickets" }).hasNext()) {
    const col = db.collection("sitewebtickets");
    const docs = await col.find({ "addedUsers.id": FROM }).toArray();
    if (!APPLY) logStep("sitewebtickets.addedUsers", { matched: docs.length });
    else {
      let modified = 0;
      for (const doc of docs) {
        const added = Array.isArray(doc.addedUsers) ? doc.addedUsers : [];
        for (const u of added) if (String(u?.id || "") === FROM) u.id = TO;
        await col.updateOne({ _id: doc._id }, { $set: { addedUsers: added } });
        modified += 1;
      }
      logStep("sitewebtickets.addedUsers", { matched: docs.length, modified });
    }
  }

  if (await db.listCollections({ name: "sitewebticketmessages" }).hasNext()) {
    const col = db.collection("sitewebticketmessages");
    const docs = await col.find({
      $or: [{ "readBy.userId": FROM }, { "reactions.userIds": FROM }, { "reactions.users.id": FROM }],
    }).toArray();
    if (!APPLY) logStep("sitewebticketmessages.nested", { matched: docs.length });
    else {
      let modified = 0;
      for (const doc of docs) {
        const next = rewriteDeepIds(doc);
        await col.replaceOne({ _id: doc._id }, next);
        modified += 1;
      }
      logStep("sitewebticketmessages.nested", { matched: docs.length, modified });
    }
  }
}

async function rewriteBoardPosts(db) {
  for (const name of ["guildboardposts", "guildreposts"]) {
    if (!(await db.listCollections({ name }).hasNext())) continue;
    const col = db.collection(name);
    for (const f of [
      "creatorUserId",
      "quotedUserId",
      "reposterUserId",
      "sourceAuthorId",
      "firstReactorId",
    ]) {
      await updateManySafe(col, { [f]: FROM }, { $set: { [f]: TO } }, `${name}.${f}`);
    }
  }
  if (await db.listCollections({ name: "bachecareactions" }).hasNext()) {
    await transferOwnedDocs(db.collection("bachecareactions"), "userId", "bachecareactions.userId", {
      uniqueKeys: ["guildId", "itemId", "emoji"],
    });
  }
}

async function rewritePartner(db) {
  for (const name of ["sitepmshopredeems", "sitepmpointsremoved"]) {
    if (!(await db.listCollections({ name }).hasNext())) continue;
    const col = db.collection(name);
    for (const f of ["pmUserId", "actorUserId", "reporterUserId", "reviewerUserId"]) {
      await updateManySafe(col, { [f]: FROM }, { $set: { [f]: TO } }, `${name}.${f}`);
    }
  }
}

async function rewriteMisc(db) {
  const simple = [
    ["userleavebackups", "userId", ["guildId"]],
    ["userfulldiscordstatehistories", "userId", null],
    ["channelreminders", "userId", null],
    ["birthdayprofiles", "userId", ["guildId"]],
    ["mentionreactions", "userId", ["guildId"]],
    ["mentionresponses", "userId", ["guildId"]],
    ["activityusers", "userId", ["guildId"]],
    ["expusers", "userId", ["guildId"]],
    ["activitydailies", "userId", ["guildId", "dateKey"]],
    ["activityhourlies", "userId", ["guildId", "hourKey"]],
    ["levelhistories", "userId", null],
    ["levelhistoryusers", "userId", ["guildId"]],
  ];

  for (const [name, field, uniqueKeys] of simple) {
    if (!(await db.listCollections({ name }).hasNext())) continue;
    await transferOwnedDocs(db.collection(name), field, `${name}.${field}`, { uniqueKeys });
  }

  if (await db.listCollections({ name: "levelhistories" }).hasNext()) {
    await updateManySafe(
      db.collection("levelhistories"),
      { actorId: FROM },
      { $set: { actorId: TO } },
      "levelhistories.actorId",
    );
  }

  if (await db.listCollections({ name: "mod_cases" }).hasNext()) {
    await updateManySafe(db.collection("mod_cases"), { userId: FROM }, { $set: { userId: TO } }, "mod_cases.userId");
    await updateManySafe(db.collection("mod_cases"), { modId: FROM }, { $set: { modId: TO } }, "mod_cases.modId");
  }
  if (await db.listCollections({ name: "modcases" }).hasNext()) {
    await updateManySafe(db.collection("modcases"), { userId: FROM }, { $set: { userId: TO } }, "modcases.userId");
    await updateManySafe(db.collection("modcases"), { modId: FROM }, { $set: { modId: TO } }, "modcases.modId");
  }

  // Reverse refs: inviter
  if (await db.listCollections({ name: "activityuserprofiles" }).hasNext()) {
    await updateManySafe(
      db.collection("activityuserprofiles"),
      { "profile.inviteTrack.inviterId": FROM },
      { $set: { "profile.inviteTrack.inviterId": TO } },
      "activityuserprofiles.inviteTrack.inviterId",
    );
    await updateManySafe(
      db.collection("activityuserprofiles"),
      { "staff.managerId": FROM },
      { $set: { "staff.managerId": TO } },
      "activityuserprofiles.staff.managerId",
    );
  }

  if (await db.listCollections({ name: "globalsettings" }).hasNext()) {
    await updateManySafe(
      db.collection("globalsettings"),
      { "stafferDellaSettimanaState.userId": FROM },
      { $set: { "stafferDellaSettimanaState.userId": TO } },
      "globalsettings.stafferDellaSettimana",
    );
  }

  if (await db.listCollections({ name: "siteworkflowchatmessages" }).hasNext()) {
    const col = db.collection("siteworkflowchatmessages");
    await updateManySafe(col, { subjectUserId: FROM }, { $set: { subjectUserId: TO } }, "workflow.subjectUserId");
    await updateManySafe(col, { authorId: FROM }, { $set: { authorId: TO } }, "workflow.authorId");
  }

  if (await db.listCollections({ name: "siteduelrooms" }).hasNext()) {
    const col = db.collection("siteduelrooms");
    const docs = await col.find({ "room.players.userId": FROM }).toArray();
    if (!APPLY) logStep("siteduelrooms", { matched: docs.length });
    else {
      let modified = 0;
      for (const doc of docs) {
        const next = rewriteDeepIds(doc);
        await col.replaceOne({ _id: doc._id }, next);
        modified += 1;
      }
      logStep("siteduelrooms", { matched: docs.length, modified });
    }
  }
}

function rewriteHogwartsJsonl() {
  const roots = [
    "/opt/bot/bots-ts/src/Vinili/Data/Hogwarts",
    "/opt/bot/Bots/src/Vinili/Data/Hogwarts",
  ];
  const files = ["sorting-log.jsonl", "house-sorting-announce.jsonl", "shop-log.jsonl"];
  for (const root of roots) {
    for (const file of files) {
      const fp = path.join(root, file);
      if (!fs.existsSync(fp)) continue;
      const lines = fs.readFileSync(fp, "utf8").split("\n");
      let changed = 0;
      const out = lines.map((line) => {
        const t = line.trim();
        if (!t) return line;
        try {
          const row = JSON.parse(t);
          if (String(row?.userId || "") === FROM) {
            row.userId = TO;
            changed += 1;
            return JSON.stringify(row);
          }
        } catch {
          return line;
        }
        return line;
      });
      if (changed && APPLY) fs.writeFileSync(fp, out.join("\n"), "utf8");
      logStep(`hogwarts:${fp}`, { changed });
    }
  }
}

async function leftoverScan(db) {
  const cols = await db.listCollections().toArray();
  const leftovers = [];
  for (const { name } of cols) {
    const col = db.collection(name);
    // text search via $where is slow; use common fields + stringified sample
    const filters = [
      { userId: FROM },
      { requesterId: FROM },
      { ownerId: FROM },
      { staffUserId: FROM },
      { pmUserId: FROM },
      { actorId: FROM },
      { actorUserId: FROM },
      { modId: FROM },
      { authorId: FROM },
      { hostId: FROM },
      { claimedBy: FROM },
      { subjectUserId: FROM },
      { creatorUserId: FROM },
      { quotedUserId: FROM },
      { reposterUserId: FROM },
      { sourceAuthorId: FROM },
      { firstReactorId: FROM },
      { "profile.inviteTrack.inviterId": FROM },
      { [`users.${FROM}`]: { $exists: true } },
    ];
    let n = 0;
    for (const f of filters) {
      try {
        n += await col.countDocuments(f);
      } catch {
        /* field type mismatch */
      }
    }
    if (n > 0) leftovers.push({ name, hits: n });
  }
  logStep("leftoverScan", { leftovers });
  return leftovers;
}

async function main() {
  console.log(`Transfer ${FROM} → ${TO} (${APPLY ? "APPLY" : "DRY-RUN"})`);
  console.log(`Mongo: ${MONGO.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:***@")}`);
  const client = await MongoClient.connect(MONGO);
  const db = client.db();

  try {
    await mergeActivityProfiles(db);
    await rewriteCompactUserMaps(db);
    await rewriteSiteDocuments(db);
    await rewriteTickets(db);
    await rewriteBoardPosts(db);
    await rewritePartner(db);
    await rewriteGuildFeatureBuckets(db);
    await rewriteContests(db);
    await rewriteMisc(db);
    rewriteHogwartsJsonl();
    await leftoverScan(db);
  } finally {
    await client.close();
  }

  const outPath = path.resolve(
    process.cwd(),
    `transfer_${FROM}_to_${TO}_${APPLY ? "apply" : "dry"}_${Date.now()}.json`,
  );
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log("report:", outPath);
  if (!APPLY) console.log("\nDry-run ok. Rilancia con --apply per scrivere.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
