/**
 * sitePurgeUser1: pulizia dei dati di un utente bloccato dal sito.
 * 1) all'avvio conta (senza toccare niente) cosa c'è di suo in ogni raccolta → /tmp/vc_purge_<id>.json
 * 2) poi, per 3 ore, ogni 30 s guarda se esiste /tmp/vc_purge_go_<id>.json:
 *    un elenco [{ collection, docType? }] di cosa cancellare. Lo esegue una volta e scrive l'esito.
 * Le richieste di unban/unmute non vanno mai messe nell'elenco.
 */
const fs = require("fs") as typeof import("fs");
const mongoose = require("mongoose") as typeof import("mongoose");
const { isMongoReady } = require("../../shared/db/mongoConnect") as typeof import("../../shared/db/mongoConnect");

const UTENTI = ["1386046674308300810"];
const CAMPI = [
  "userId", "authorId", "ownerId", "authorUserId", "submittedBy", "createdBy", "creatorId",
  "discordId", "discordUserId", "memberId", "user", "author", "uid", "fromUserId", "senderId",
];
const VIETATE = /appeal|unban|unmute/i;

function filtroUtente(id: string) {
  return { $or: CAMPI.map((c) => ({ [c]: id })) };
}

async function conta(id: string) {
  const db = mongoose.connection.db;
  const out: any = { id, at: new Date().toISOString(), raccolte: {}, like: {} };
  const cols = await db.listCollections().toArray();
  for (const c of cols) {
    const name = c.name;
    if (name.startsWith("system.")) continue;
    const col = db.collection(name);
    try {
      const n = await col.countDocuments(filtroUtente(id));
      if (n > 0) {
        const tipi: Record<string, number> = {};
        const righe = await col.find(filtroUtente(id)).limit(500).toArray();
        for (const r of righe) {
          const t = String((r as any).docType || (r as any).kind || (r as any).type || "-");
          tipi[t] = (tipi[t] || 0) + 1;
        }
        const campi = [...new Set(righe.flatMap((r: any) => CAMPI.filter((k) => String(r?.[k] ?? "") === id)))];
        out.raccolte[name] = { n, tipi, campi, chiavi: Object.keys(righe[0] || {}).slice(0, 40) };
      }
      const l = await col.countDocuments({ likedUserIds: id }).catch(() => 0);
      if (l > 0) out.like[name] = l;
    } catch (_) {}
  }
  return out;
}

async function esegui(id: string, elenco: Array<{ collection: string; docType?: string; pullLikes?: boolean }>) {
  const db = mongoose.connection.db;
  const esito: any = { id, at: new Date().toISOString(), fatto: [] };
  for (const voce of Array.isArray(elenco) ? elenco : []) {
    const name = String(voce?.collection || "");
    if (!name) continue;
    const col = db.collection(name);
    if (voce.pullLikes) {
      const r = await col.updateMany({ likedUserIds: id }, { $pull: { likedUserIds: id } } as any).catch((e: any) => ({ err: String(e?.message || e) }));
      esito.fatto.push({ name, like: r });
      continue;
    }
    if (VIETATE.test(name) || VIETATE.test(String(voce.docType || ""))) {
      esito.fatto.push({ name, docType: voce.docType, saltato: "richieste unban/unmute" });
      continue;
    }
    const q: any = filtroUtente(id);
    if (voce.docType) {
      q.docType = voce.docType;
    } else {
      /* mai le richieste unban/unmute, anche se stanno nella stessa raccolta */
      q.$and = [{ $or: [{ docType: { $exists: false } }, { docType: { $not: VIETATE } }] }];
    }
    const r = await col.deleteMany(q).catch((e: any) => ({ err: String(e?.message || e) }));
    esito.fatto.push({ name, docType: voce.docType || null, r });
  }
  return esito;
}

async function runSitePurgeUser(_client?: any) {
  if (!isMongoReady()) return { ok: false, reason: "mongo" };
  for (const id of UTENTI) {
    try {
      fs.writeFileSync(`/tmp/vc_purge_${id}.json`, JSON.stringify(await conta(id), null, 2));
    } catch (e: any) {
      fs.writeFileSync(`/tmp/vc_purge_${id}.json`, JSON.stringify({ errore: String(e?.message || e) }));
    }
  }
  const fine = Date.now() + 3 * 60 * 60_000;
  const timer = setInterval(async () => {
    if (Date.now() > fine) return clearInterval(timer);
    for (const id of UTENTI) {
      const go = `/tmp/vc_purge_go_${id}.json`;
      if (!fs.existsSync(go)) continue;
      let elenco: any = [];
      try {
        elenco = JSON.parse(fs.readFileSync(go, "utf8"));
      } catch (_) {}
      try {
        fs.renameSync(go, `${go}.usato`);
      } catch (_) {}
      const esito = await esegui(id, elenco).catch((e: any) => ({ errore: String(e?.message || e) }));
      try {
        fs.writeFileSync(`/tmp/vc_purge_esito_${id}.json`, JSON.stringify(esito, null, 2));
        fs.writeFileSync(`/tmp/vc_purge_${id}_dopo.json`, JSON.stringify(await conta(id), null, 2));
      } catch (_) {}
    }
  }, 30_000);
  return { ok: true };
}

export = { runSitePurgeUser };
